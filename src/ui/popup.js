import { isFollowUpDue } from '../lib/jobs.js';
import { el, showDay, stage } from './common.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const fields = $('form').elements;
let draft = null;

async function openTracker(id) {
  await send({ type: 'openDashboard', id });
  window.close();
}
$('dashboard').onclick = () => openTracker();

// Follow-ups that are due come first, because they are the ones to act on.
async function renderList() {
  const { jobs } = await chrome.storage.local.get({ jobs: {} });
  const all = Object.values(jobs).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const due = all.filter((j) => isFollowUpDue(j));
  $('recentTitle').hidden = !all.length;
  $('recentTitle').textContent = due.length ? `${due.length} to follow up` : 'Recent';
  $('recent').replaceChildren(...(due.length ? due : all).slice(0, 4).map((j) => {
    const row = el('button', 'job',
      el('strong', 'truncate', j.title), el('span', due.length ? 'dates due' : 'dates muted', showDay(due.length ? j.followUpAt : j.appliedAt)),
      el('span', 'truncate muted', j.company), stage(j.status));
    row.onclick = () => openTracker(j.id);
    return el('li', '', row);
  }));
}

function showTracked(job, message) {
  $('message').textContent = message;
  const view = el('button', '', 'View in tracker');
  view.onclick = () => openTracker(job.id);
  $('found').replaceChildren(el('h3', '', job.title), stage(job.status), view);
  $('found').hidden = false;
  $('form').hidden = true;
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
  const job = { ...draft, title: fields.title.value.trim(), company: fields.company.value.trim() };
  const result = await send({ type: 'track', job, status });
  $('error').hidden = !result.error;
  if (result.error) {
    $('error').textContent = `Could not save: ${result.error}`;
    return;
  }
  showTracked(result.job, result.job.status === 'saved' ? 'Saved for later' : `Tracked as ${result.job.status}`);
  renderList();
};

renderList();
try {
  draft = await readPage();
  if (!draft) throw new Error('nothing to read');
  const { job } = await send({ type: 'lookup', key: draft.key });
  if (job && job.status !== 'saved') {
    showTracked(job, job.appliedAt ? `You applied on ${showDay(job.appliedAt)}` : 'Already in your tracker');
  } else {
    $('message').textContent = job ? 'Saved. Did you apply?' : 'Track the job on this page';
    fields.title.value = job?.title || draft.title;
    fields.company.value = job?.company || draft.company;
    $('form').hidden = false;
  }
} catch {
  $('message').textContent = 'Open a job posting, then click the Job Track icon to track it.';
}
