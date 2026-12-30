import { isFollowUpDue } from '../lib/jobs.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
let draft = null;

$('dashboard').onclick = async () => {
  await send({ type: 'openDashboard' });
  window.close();
};

async function renderRecent() {
  const { jobs } = await chrome.storage.local.get({ jobs: {} });
  const all = Object.values(jobs).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const applied = all.filter((j) => j.appliedAt).length;
  const due = all.filter((j) => isFollowUpDue(j)).length;
  $('stats').textContent = `${applied} applied · ${all.length} tracked${due ? ` · ${due} to follow up` : ''}`;
  $('recent').replaceChildren(...all.slice(0, 4).map((j) => {
    const li = document.createElement('li');
    li.textContent = [j.title, j.company, j.status].filter(Boolean).join(' · ');
    return li;
  }));
}

async function readPage() {
  // activeTab lets this work on any site, not only those in the manifest.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const target = { tabId: tab.id };
  await chrome.scripting.executeScript({ target, files: ['src/lib/extract.js'] });
  const [{ result }] = await chrome.scripting.executeScript({
    target, func: () => globalThis.JobExtract.extract({ lenient: true }),
  });
  return result;
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  const status = e.submitter?.value || 'applied';
  const job = { ...draft, title: $('form').elements.title.value.trim(), company: $('form').elements.company.value.trim() };
  const result = await send({ type: 'track', job, status });
  $('message').textContent = result.error ? `Could not save: ${result.error}`
    : result.job.status === 'saved' ? '✓ Saved for later' : `✓ Tracked as ${result.job.status}`;
  if (!result.error) $('form').hidden = true;
  renderRecent();
};

renderRecent();
try {
  draft = await readPage();
  if (!draft) throw new Error('nothing to read');
  const { job } = await send({ type: 'lookup', key: draft.key });
  $('message').textContent = !job ? 'Track the job on this page:'
    : `Already tracked: ${job.status}${job.appliedAt ? `, applied ${job.appliedAt}` : ''}`;
  $('form').elements.title.value = job?.title || draft.title;
  $('form').elements.company.value = job?.company || draft.company;
  $('form').hidden = Boolean(job && job.status !== 'saved');
} catch {
  $('message').textContent = 'Open a job posting, then click here to track it.';
}
