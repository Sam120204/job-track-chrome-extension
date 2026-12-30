// The only writer of job data. Every page talks to it through messages.
import './lib/extract.js';
import { edit, isFollowUpDue, mergeDrafts, parseBackup, record, sameCompany } from './lib/jobs.js';
import { openSheet, readSheet, writeSheet } from './lib/sheets.js';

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

// Per-tab memory: { job, intent: { at, job }, cards: { [job key]: { frame, at } } }. It carries a job from its posting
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

// Jobs tracked before a site had its own branch in identify() are keyed by plain URL.
// Give them today's key, so the site still recognises them.
function rekey(job) {
  if (!job.key.startsWith('url:') || !job.url) return job;
  return { ...job, key: globalThis.JobExtract.identify(job.url).key };
}

// Merge by key: whichever copy was updated last wins.
async function merge(incoming) {
  const jobs = await getJobs();
  let count = 0;
  for (const job of incoming.map(rekey)) {
    const existing = byKey(jobs, job.key);
    if (existing && existing.updatedAt >= job.updatedAt) continue;
    if (existing) job.id = existing.id;
    else if (jobs[job.id]) job.id = crypto.randomUUID();
    jobs[job.id] = job;
    count++;
  }
  if (count) await setJobs(jobs);
  return { count };
}

// The sheet keeps rows it does not know, so it has to be told what was deleted.
async function drop(id) {
  const { [id]: _, ...jobs } = await getJobs();
  const sheets = await getSheets();
  await chrome.storage.local.set({ jobs, ...(sheets && { sheets: { ...sheets, deleted: [...sheets.deleted, id] } }) });
}

const handlers = {
  // A document loaded: is it the result of a submit click on the previous one?
  async hello({ since }, tab, frameId) {
    const ctx = await getTab(tab.id);
    const { intent } = ctx;
    // A new page: forget the cards of the last one. Its frames may have reported in first.
    if (frameId === 0 && ctx.cards) {
      const cards = Object.fromEntries(Object.entries(ctx.cards).filter(([, card]) => card.at >= since));
      await setTab(tab.id, { ...ctx, cards });
    }
    return { intent: intent && Date.now() - intent.at < INTENT_TTL ? intent : null };
  },

  async seen({ job }, tab, frameId) {
    const ctx = await getTab(tab.id);
    const merged = ctx.job?.key === job.key ? mergeDrafts(job, ctx.job) : job;
    // A careers page and the form it embeds can both recognise the job: show one card.
    const elsewhere = (ctx.cards?.[job.key]?.frame ?? frameId) !== frameId;
    await setTab(tab.id, { ...ctx, job: merged, cards: { [job.key]: { frame: frameId, at: Date.now() }, ...ctx.cards } });
    const jobs = await getJobs();
    const { settings } = await chrome.storage.local.get({ settings: { autoPopup: true } });
    const { dismissed } = await chrome.storage.session.get({ dismissed: [] });
    return {
      tracked: byKey(jobs, job.key) || null,
      sameCompany: Object.values(jobs)
        .filter((j) => j.key !== job.key && j.status !== 'saved' && sameCompany(j.company, job.company))
        .map((j) => ({ title: j.title, appliedAt: j.appliedAt })),
      show: settings.autoPopup && !elsewhere && !dismissed.includes(job.key),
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
    if (previous) await setJobs({ ...await getJobs(), [id]: previous });
    else await drop(id);
  },

  async update({ id, patch }) {
    const jobs = await getJobs();
    if (!jobs[id]) return { job: null };
    const job = edit(jobs[id], patch);
    await setJobs({ ...jobs, [id]: job });
    return { job };
  },

  async remove({ id }) {
    await drop(id);
  },

  async import({ text }) {
    return merge(parseBackup(JSON.parse(text)));
  },

  async openDashboard({ id }) {
    if (id) await chrome.tabs.create({ url: chrome.runtime.getURL(`src/ui/dashboard.html#${id}`) });
    else await chrome.runtime.openOptionsPage();
  },
};

// --- Google Sheets ----------------------------------------------------------

// While connected, `sheets` in storage is { id, url, syncedAt, error, signIn, deleted: [job id] }.
const getSheets = async () => (await chrome.storage.local.get('sheets')).sheets;
const patchSheets = (id, change) => serialize(async () => {
  const sheets = await getSheets();
  if (sheets?.id === id) await chrome.storage.local.set({ sheets: { ...sheets, ...change(sheets) } });
});

// A few seconds after the last change. The alarm covers a worker that is stopped before
// then, and repeats hourly until a sync succeeds.
let soon;
function syncSoon() {
  clearTimeout(soon);
  soon = setTimeout(() => sync().catch(() => {}), 3000);
  return chrome.alarms.create('sheets', { delayInMinutes: 0.5, periodInMinutes: 60 });
}
let changes = 0; // compared only within one sync, which keeps the worker alive

let syncing = null;
function sync() {
  syncing ||= syncOnce().finally(() => { syncing = null; });
  return syncing;
}
async function syncOnce() {
  const before = changes;
  const sheets = await getSheets();
  if (!sheets) return chrome.alarms.clear('sheets');
  try {
    await writeSheet(sheets.id, Object.values(await getJobs()), sheets.deleted);
    await patchSheets(sheets.id, (now) => ({
      syncedAt: new Date().toISOString(), error: '', signIn: false, deleted: now.deleted.filter((id) => !sheets.deleted.includes(id)),
    }));
    if (changes === before) await chrome.alarms.clear('sheets');
  } catch (e) {
    await patchSheets(sheets.id, () => ({ error: e.message, signIn: Boolean(e.signIn) }));
    throw e;
  }
}

// Google can take a while, so these stay out of the queue: tracking a job never waits
// for them. The tracker page has already asked the user to sign in.
const sheetHandlers = {
  async sheetsConnect() {
    const file = await openSheet();
    // A sheet from before a reinstall, or from another computer, brings its jobs back.
    const jobs = parseBackup({ jobs: await readSheet(file.id) });
    const { count } = await serialize(async () => {
      await chrome.storage.local.set({ sheets: { ...file, syncedAt: '', error: '', signIn: false, deleted: [] } });
      return merge(jobs);
    });
    await sync();
    return { count };
  },
  async sheetsSync() {
    await sync();
  },
  async sheetsDisconnect() {
    await serialize(() => chrome.storage.local.remove('sheets'));
    await chrome.alarms.clear('sheets');
    await chrome.identity.clearAllCachedAuthTokens();
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (Object.hasOwn(sheetHandlers, msg?.type) && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    (async () => {
      try {
        reply(await sheetHandlers[msg.type]() || {});
      } catch (e) {
        reply({ error: e.message });
      }
    })();
    return true;
  }
  if (!Object.hasOwn(handlers, msg?.type)) return;
  (async () => {
    try {
      reply(await serialize(() => handlers[msg.type](msg, sender.tab, sender.frameId)) || {});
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
chrome.storage.local.onChanged.addListener(async ({ jobs }) => {
  if (!jobs) return;
  changes++;
  refreshBadge();
  if (await getSheets()) await syncSoon();
});
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === 'sheets') sync().catch(() => {}); // the tracker shows the stored error
  else refreshBadge();
});
chrome.alarms.create('badge', { periodInMinutes: 60 });
// Reopening Chrome must wake the worker, or the badge stays blank until a job page loads.
chrome.runtime.onStartup.addListener(async () => {
  refreshBadge();
  if (await getSheets()) await syncSoon(); // Chrome may have closed before the last sync
});
chrome.runtime.onInstalled.addListener(async () => {
  const { consent } = await chrome.storage.local.get('consent');
  if (!consent) await chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/welcome.html') });
});
chrome.runtime.onInstalled.addListener(() => serialize(async () => {
  const jobs = await getJobs();
  const changed = Object.values(jobs).map(rekey).filter((job) => job.key !== jobs[job.id].key);
  if (changed.length) await setJobs({ ...jobs, ...Object.fromEntries(changed.map((job) => [job.id, job])) });
}));
refreshBadge();
