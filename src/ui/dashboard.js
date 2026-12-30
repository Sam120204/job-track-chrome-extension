import { STATUSES, isFollowUpDue, localDay, safeUrl, toCsv } from '../lib/jobs.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
let jobs = [];
let openId = null;

async function send(msg) {
  const result = await chrome.runtime.sendMessage(msg);
  notify(result.error ? `Something went wrong: ${result.error}` : '');
  return result;
}

function notify(text) {
  $('message').textContent = text;
  $('message').hidden = !text;
}

const label = (s) => s[0].toUpperCase() + s.slice(1);
const showDay = (day) => (day ? new Date(`${day}T00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '');
const options = (values) => values.map((s) => new Option(label(s), s));

function td(content, cls = '') {
  const cell = document.createElement('td');
  cell.className = cls;
  cell.append(content);
  return cell;
}

function visibleJobs() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const status = $('filter').value;
  const matches = jobs.filter((j) => {
    if (status === 'due' ? !isFollowUpDue(j) : status && j.status !== status) return false;
    const text = [j.title, j.company, j.location, j.notes, j.contact, j.description].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const day = (j) => j.appliedAt || localDay(new Date(j.savedAt));
  const order = {
    recent: (a, b) => day(b).localeCompare(day(a)) || b.savedAt.localeCompare(a.savedAt),
    followUp: (a, b) => (a.followUpAt || '9999').localeCompare(b.followUpAt || '9999'),
    company: (a, b) => a.company.localeCompare(b.company),
  };
  return matches.sort(order[$('sort').value]);
}

function render() {
  const count = (s) => jobs.filter((j) => j.status === s).length;
  const weekAgo = localDay(new Date(), -6);
  $('stats').textContent = [
    `${jobs.filter((j) => j.appliedAt).length} applied`,
    `${jobs.filter((j) => j.appliedAt >= weekAgo).length} in the last 7 days`,
    `${count('interviewing')} interviewing`,
    `${count('offer')} offers`,
    `${jobs.filter((j) => isFollowUpDue(j)).length} to follow up`,
  ].join(' · ');

  const shown = visibleJobs();
  $('rows').replaceChildren(...shown.map((j) => {
    const open = Object.assign(document.createElement('button'), { className: 'open', textContent: j.title || 'Untitled' });
    open.onclick = () => openJob(j.id);
    const status = document.createElement('select');
    status.ariaLabel = `Status of ${j.title}`;
    status.append(...options(STATUSES));
    status.value = j.status;
    status.onchange = () => send({ type: 'update', id: j.id, patch: { status: status.value } });
    const row = document.createElement('tr');
    row.append(td(open), td(j.company), td(status), td(showDay(j.appliedAt), 'nowrap'),
      td(showDay(j.followUpAt), isFollowUpDue(j) ? 'nowrap due' : 'nowrap'), td(j.location), td(j.salary));
    return row;
  }));
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = jobs.length ? 'No jobs match.' : 'No jobs yet. Open a job posting and Job Track will offer to save it.';
}

function fill(job) {
  $('dialogTitle').textContent = [job.title, job.company].filter(Boolean).join(' · ');
  $('link').hidden = !safeUrl(job.url);
  $('link').href = safeUrl(job.url) || '#';
  for (const el of form.elements) if (el !== document.activeElement) el.value = job[el.name];
  $('history').textContent = job.history
    .map((h) => `${label(h.status)} ${new Date(h.at).toLocaleDateString()}`).join(' → ');
}

function openJob(id) {
  openId = id;
  fill(jobs.find((j) => j.id === id));
  $('dialog').showModal();
}

form.onsubmit = (e) => e.preventDefault();
async function saveField(id, field) {
  const { job } = await send({ type: 'update', id, patch: { [field.name]: field.value } });
  if (job && job.id === openId) fill(job);
}
form.onchange = (e) => saveField(openId, e.target);
// Also save long text while typing, so closing the tab mid-note loses nothing.
let typing;
form.oninput = (e) => {
  if (e.target.tagName !== 'TEXTAREA') return;
  const id = openId;
  clearTimeout(typing);
  typing = setTimeout(() => id === openId && saveField(id, e.target), 400);
};
$('close').onclick = () => $('dialog').close();
$('delete').onclick = async () => {
  if (!confirm('Delete this job from your tracker?')) return;
  await send({ type: 'remove', id: openId });
  $('dialog').close();
};

function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$('csv').onclick = () => download(`jobs-${localDay()}.csv`, 'text/csv', toCsv(visibleJobs()));
$('backup').onclick = () => download(`job-track-backup-${localDay()}.json`, 'application/json', JSON.stringify({ jobs }, null, 2));
$('restore').onclick = () => $('file').click();
$('file').onchange = async () => {
  const [file] = $('file').files;
  if (!file) return;
  const { error, count } = await send({ type: 'import', text: await file.text() });
  if (!error) notify(`Restored ${count} ${count === 1 ? 'job' : 'jobs'}.`);
  $('file').value = '';
};

$('autoPopup').onchange = () => chrome.storage.local.set({ settings: { autoPopup: $('autoPopup').checked } });
for (const id of ['search', 'filter', 'sort']) $(id).oninput = render;

async function load() {
  const data = await chrome.storage.local.get({ jobs: {}, settings: { autoPopup: true } });
  jobs = Object.values(data.jobs);
  $('autoPopup').checked = data.settings.autoPopup;
  render();
}

$('filter').append(new Option('All statuses', ''), ...options(STATUSES), new Option('Follow-up due', 'due'));
form.elements.status.append(...options(STATUSES));
chrome.storage.local.onChanged.addListener(load);
load();
