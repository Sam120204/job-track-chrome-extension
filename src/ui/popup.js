import { isFollowUpDue, matches } from '../lib/jobs.js';
import { el, jobRow, monogram, showDay, stage } from './common.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const fields = $('form').elements;
let draft = null;
let jobs = [];

async function openTracker(id) {
  await send({ type: 'openDashboard', id });
  window.close();
}
$('dashboard').onclick = () => openTracker();

// Every job is here. Follow-ups that are due come first, as the ones to act on.
function renderList() {
  const due = jobs.filter((j) => isFollowUpDue(j)).length;
  $('all').hidden = !jobs.length;
  $('count').textContent = `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} tracked`;
  $('due').textContent = due ? `${due} to follow up` : '';
  const shown = jobs.filter((j) => matches(j, $('search').value))
    .sort((a, b) => isFollowUpDue(b) - isFollowUpDue(a) || b.savedAt.localeCompare(a.savedAt));
  $('rows').replaceChildren(...shown.map((j) => jobRow(j, () => openTracker(j.id))));
  $('none').textContent = shown.length ? '' : 'No jobs match. Try another word.';
}

async function load() {
  jobs = Object.values((await chrome.storage.local.get({ jobs: {} })).jobs);
  renderList();
}

function showTracked(job, message) {
  $('message').textContent = message;
  const view = el('button', '', 'View in tracker');
  view.onclick = () => openTracker(job.id);
  $('found').replaceChildren(monogram(job), el('div', '', el('h3', '', job.title), stage(job.status)), view);
  $('found').hidden = false;
  $('form').hidden = true;
}

function showForm(values, message) {
  $('message').textContent = message;
  $('anyway').hidden = true;
  fields.title.value = values.title;
  fields.company.value = values.company;
  $('form').hidden = false;
}

// `sure` is false when the page does not read like a job, so its fields are guesses.
async function readPage() {
  // activeTab lets this work on any site, not only those in the manifest.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const target = { tabId: tab.id };
  await chrome.scripting.executeScript({ target, files: ['src/lib/extract.js'] });
  const [{ result }] = await chrome.scripting.executeScript({
    target,
    func: () => {
      const { extract } = globalThis.JobExtract;
      const job = extract();
      return { job: job || extract({ lenient: true }), sure: Boolean(job) };
    },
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
};

$('search').oninput = renderList;
chrome.storage.local.onChanged.addListener(load);
load();

async function showPage() {
  const page = await readPage();
  draft = page.job;
  if (!draft) throw new Error('nothing to read');
  const { job } = await send({ type: 'lookup', key: draft.key });
  if (job && job.status !== 'saved') {
    showTracked(job, job.appliedAt ? `You applied on ${showDay(job.appliedAt)}` : 'Already in your tracker');
  } else if (job) {
    showForm(job, 'Saved. Did you apply?');
  } else if (page.sure) {
    showForm(draft, 'Track the job on this page');
  } else {
    $('message').textContent = 'This page does not look like a job posting.';
    $('anyway').hidden = false;
    $('anyway').onclick = () => {
      showForm(draft, 'Track the job on this page');
      fields.title.focus();
    };
  }
}

if ((await chrome.storage.local.get('consent')).consent) {
  try {
    await showPage();
  } catch {
    $('message').textContent = 'Open a job posting, then click the Job Track icon to track it.';
  }
} else {
  $('message').textContent = 'Job Track is off until you agree to how it reads pages.';
  $('anyway').textContent = 'Turn on Job Track';
  $('anyway').hidden = false;
  $('anyway').onclick = async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/welcome.html') });
    window.close();
  };
}
