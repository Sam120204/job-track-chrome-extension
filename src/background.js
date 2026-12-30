// The only writer of job data. Every page talks to it through messages.
import { edit, isFollowUpDue, mergeDrafts, parseBackup, record, sameCompany } from './lib/jobs.js';

const INTENT_TTL = 5 * 60 * 1000;

// Handlers run one at a time, so read-modify-write on storage cannot interleave.
let queue = Promise.resolve();
function serialize(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

const getJobs = async () => (await chrome.storage.local.get({ jobs: {} })).jobs; // keyed by job.id
const setJobs = (jobs) => chrome.storage.local.set({ jobs });
const byKey = (jobs, key) => Object.values(jobs).find((j) => j.key === key);

// Per-tab memory: { job, intent: { at, job } }. It carries a job from its posting
// to a form or confirmation page that no longer says which job it was for.
const tabKey = (id) => `tab:${id}`;
const getTab = async (id) => (await chrome.storage.session.get(tabKey(id)))[tabKey(id)] || {};
const setTab = (id, value) => chrome.storage.session.set({ [tabKey(id)]: value });

async function track(draft, status) {
  const jobs = await getJobs();
  const previous = byKey(jobs, draft.key) || null;
  const job = record(previous, draft, status);
  await setJobs({ ...jobs, [job.id]: job });
  return { job, previous };
}

const handlers = {
  // A document loaded: is it the result of a submit click on the previous one?
  async hello(_msg, tab) {
    const { intent } = await getTab(tab.id);
    return { intent: intent && Date.now() - intent.at < INTENT_TTL ? intent : null };
  },

  async seen({ job }, tab) {
    const ctx = await getTab(tab.id);
    const merged = ctx.job?.key === job.key ? mergeDrafts(job, ctx.job) : job;
    await setTab(tab.id, { ...ctx, job: merged });
    const jobs = await getJobs();
    const { settings } = await chrome.storage.local.get({ settings: { autoPopup: true } });
    const { dismissed } = await chrome.storage.session.get({ dismissed: [] });
    return {
      tracked: byKey(jobs, job.key) || null,
      sameCompany: Object.values(jobs)
        .filter((j) => j.key !== job.key && j.status !== 'saved' && sameCompany(j.company, job.company))
        .map((j) => ({ title: j.title, appliedAt: j.appliedAt })),
      show: settings.autoPopup && !dismissed.includes(job.key),
    };
  },

  async dismiss({ key }) {
    const { dismissed } = await chrome.storage.session.get({ dismissed: [] });
    await chrome.storage.session.set({ dismissed: [...dismissed, key].slice(-500) });
  },

  async intent({ job }, tab) {
    const ctx = await getTab(tab.id);
    await setTab(tab.id, { ...ctx, intent: { at: Date.now(), job: job || ctx.job || null } });
  },

  async clearIntent(_msg, tab) {
    const { intent, ...ctx } = await getTab(tab.id);
    await setTab(tab.id, ctx);
  },

  // `key` is set only when the page's URL names a job.
  async submitted({ job, key }, tab) {
    const { intent, ...ctx } = await getTab(tab.id);
    await setTab(tab.id, ctx);
    const wanted = job?.key || key;
    const remembered = [intent?.job, ctx.job].filter((j) => j && (!wanted || j.key === wanted));
    const draft = [job, ...remembered].reduce(mergeDrafts, null) || (key && byKey(await getJobs(), key));
    return draft ? track(draft, 'applied') : { job: null };
  },

  async track({ job, status }, tab) {
    const ctx = tab ? await getTab(tab.id) : {};
    return track(ctx.job?.key === job.key ? mergeDrafts(job, ctx.job) : job, status);
  },

  async lookup({ key }) {
    return { job: byKey(await getJobs(), key) || null };
  },

  // Put a job back to how it was before `track` or `submitted`.
  async undo({ id, previous }) {
    const { [id]: _, ...jobs } = await getJobs();
    await setJobs(previous ? { ...jobs, [id]: previous } : jobs);
  },

  async update({ id, patch }) {
    const jobs = await getJobs();
    if (!jobs[id]) return { job: null };
    const job = edit(jobs[id], patch);
    await setJobs({ ...jobs, [id]: job });
    return { job };
  },

  async remove({ id }) {
    const { [id]: _, ...jobs } = await getJobs();
    await setJobs(jobs);
  },

  // Merge by key: whichever copy was updated last wins.
  async import({ text }) {
    const jobs = await getJobs();
    let count = 0;
    for (const job of parseBackup(text)) {
      const existing = byKey(jobs, job.key);
      if (existing && existing.updatedAt >= job.updatedAt) continue;
      if (existing) job.id = existing.id;
      else if (jobs[job.id]) job.id = crypto.randomUUID();
      jobs[job.id] = job;
      count++;
    }
    await setJobs(jobs);
    return { count };
  },

  async openDashboard({ id }) {
    if (id) await chrome.tabs.create({ url: chrome.runtime.getURL(`src/ui/dashboard.html#${id}`) });
    else await chrome.runtime.openOptionsPage();
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!Object.hasOwn(handlers, msg?.type)) return;
  (async () => {
    try {
      reply(await serialize(() => handlers[msg.type](msg, sender.tab)) || {});
    } catch (e) {
      reply({ error: e.message });
    }
  })();
  return true; // reply asynchronously
});

// "Apply" often opens a new tab, which should remember the job it came from.
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.openerTabId == null) return;
  serialize(async () => {
    const { job } = await getTab(tab.openerTabId);
    if (job) await setTab(tab.id, { job });
  });
});
chrome.tabs.onRemoved.addListener((id) => serialize(() => chrome.storage.session.remove(tabKey(id))));

async function refreshBadge() {
  const due = Object.values(await getJobs()).filter((j) => isFollowUpDue(j)).length;
  await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' });
  await chrome.action.setBadgeText({ text: due ? String(due) : '' });
}
chrome.storage.local.onChanged.addListener(refreshBadge);
chrome.alarms.onAlarm.addListener(refreshBadge);
chrome.alarms.create('badge', { periodInMinutes: 60 });
refreshBadge();
