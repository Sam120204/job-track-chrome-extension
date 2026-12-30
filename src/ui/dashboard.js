import { STATUSES, isFollowUpDue, localDay, safeUrl, toCsv } from '../lib/jobs.js';
import { el, label, showDay, stage } from './common.js';

const $ = (id) => document.getElementById(id);
const form = $('form');
let jobs = [];
let filter = '';
let openId = null; // mirrors the URL hash, so a job can be linked to and Back works

async function send(msg) {
  const result = await chrome.runtime.sendMessage(msg);
  notify(result.error ? `Could not save: ${result.error}` : '', true);
  return result;
}

function notify(text, isError = false) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : 'muted';
}

// --- List -------------------------------------------------------------------

const inFilter = (j, f) => (f === 'due' ? isFollowUpDue(j) : !f || j.status === f);

function visibleJobs() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const day = (j) => j.appliedAt || localDay(new Date(j.savedAt));
  const order = {
    recent: (a, b) => day(b).localeCompare(day(a)) || b.savedAt.localeCompare(a.savedAt),
    followUp: (a, b) => (a.followUpAt || '9999').localeCompare(b.followUpAt || '9999'),
    company: (a, b) => a.company.localeCompare(b.company),
  };
  return jobs.filter((j) => {
    const text = [j.title, j.company, j.location, j.notes, j.contact, j.description].join(' ').toLowerCase();
    return inFilter(j, filter) && words.every((w) => text.includes(w));
  }).sort(order[$('sort').value]);
}

function renderFilters() {
  const focused = $('filters').contains(document.activeElement);
  const choices = [['', 'All'], ['due', 'Follow up'], ...STATUSES.map((s) => [s, label(s)])];
  $('filters').replaceChildren(...choices
    .map(([value, text]) => [value, text, jobs.filter((j) => inFilter(j, value)).length])
    .filter(([value, , count]) => count || !value || value === filter)
    .map(([value, text, count]) => {
      const button = el('button', 'quiet', `${text} `, el('span', '', String(count)));
      button.ariaPressed = String(value === filter);
      button.onclick = () => {
        filter = value;
        renderList();
      };
      return button;
    }));
  if (focused) $('filters').querySelector('[aria-pressed="true"]').focus();
}

function row(j) {
  const due = isFollowUpDue(j);
  const date = due ? `Follow up ${showDay(j.followUpAt)}` : showDay(j.appliedAt || localDay(new Date(j.savedAt)));
  const button = el('button', 'job',
    el('strong', 'truncate', j.title || 'Untitled'), stage(j.status),
    el('span', 'truncate muted', [j.company, j.location].filter(Boolean).join(' · ')),
    el('span', due ? 'dates due' : 'dates muted', date));
  button.dataset.id = j.id;
  button.ariaCurrent = String(j.id === openId);
  button.onclick = () => { location.hash = j.id; };
  return el('li', '', button);
}

function renderEmpty() {
  if (!jobs.length) {
    const find = el('a', 'button', 'Browse jobs on LinkedIn');
    find.href = 'https://www.linkedin.com/jobs/';
    return [el('h3', '', 'No jobs yet'), el('p', 'muted', 'Open any job posting and Job Track will offer to save it.'), find];
  }
  const clear = el('button', '', 'Show all jobs');
  clear.onclick = () => {
    filter = '';
    $('search').value = '';
    renderList();
    $('search').focus();
  };
  return [el('p', 'muted', 'No jobs match.'), clear];
}

const rowFor = (id) => $('rows').querySelector(`[data-id="${CSS.escape(id)}"]`);

function renderList() {
  const focusedId = $('rows').contains(document.activeElement) && document.activeElement.dataset.id;
  renderFilters();
  const shown = visibleJobs();
  $('rows').replaceChildren(...shown.map(row));
  if (focusedId) rowFor(focusedId)?.focus();
  $('empty').hidden = shown.length > 0;
  $('empty').replaceChildren(...(shown.length ? [] : renderEmpty()));
}

// --- One job ----------------------------------------------------------------

function fill(job) {
  $('title').textContent = job.title || 'Untitled';
  $('summary').textContent = [job.company, job.location, job.salary].filter(Boolean).join(' · ');
  $('link').hidden = !safeUrl(job.url);
  $('link').href = safeUrl(job.url) || '#';
  for (const field of form.elements) if (field !== document.activeElement) field.value = job[field.name];
  $('history').replaceChildren(...job.history.map((h) => el('li', '', `${label(h.status)} ${showDay(localDay(new Date(h.at)))}`)));
}

function renderJob() {
  const job = jobs.find((j) => j.id === openId);
  document.body.classList.toggle('showing', Boolean(job));
  $('job').hidden = !job;
  $('placeholder').hidden = Boolean(job);
  if (job) fill(job);
}

function openFromHash() {
  const previous = openId;
  document.activeElement?.blur(); // saves a field that is still being edited
  openId = location.hash.slice(1) || null;
  renderList();
  renderJob();
  if (openId && openId !== previous) {
    document.querySelector('.detail').scrollTop = 0;
    $('title').focus();
  } else if (previous) {
    rowFor(previous)?.focus();
  }
}

async function saveField(id, field) {
  const { job } = await send({ type: 'update', id, patch: { [field.name]: field.value } });
  if (job && job.id === openId) fill(job);
}
form.onsubmit = (e) => e.preventDefault();
form.onchange = (e) => saveField(openId, e.target);
// Also save long text while typing, so closing the tab mid-note loses nothing.
let typing;
form.oninput = (e) => {
  if (e.target.tagName !== 'TEXTAREA') return;
  const id = openId;
  clearTimeout(typing);
  typing = setTimeout(() => id === openId && saveField(id, e.target), 400);
};

$('back').onclick = () => { location.hash = ''; };
$('delete').onclick = () => {
  const job = jobs.find((j) => j.id === openId);
  $('confirmText').textContent = `${[job.title, job.company].filter(Boolean).join(' at ')}, with its notes and description, will be removed. This cannot be undone.`;
  $('confirm').returnValue = '';
  $('confirm').showModal();
};
$('confirm').onclose = async () => {
  if ($('confirm').returnValue !== 'delete') return;
  const { error } = await send({ type: 'remove', id: openId });
  if (!error) location.hash = '';
};

// --- Settings ---------------------------------------------------------------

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
  $('file').value = '';
  $('settings').hidePopover();
  notify(error ? `Could not restore: ${error}` : `Restored ${count} ${count === 1 ? 'job' : 'jobs'}`, Boolean(error));
};
$('autoPopup').onchange = () => chrome.storage.local.set({ settings: { autoPopup: $('autoPopup').checked } });

// --- Start ------------------------------------------------------------------

async function load() {
  const data = await chrome.storage.local.get({ jobs: {}, settings: { autoPopup: true } });
  jobs = Object.values(data.jobs);
  $('autoPopup').checked = data.settings.autoPopup;
  renderList();
  renderJob();
}

form.elements.status.append(...STATUSES.map((s) => new Option(label(s), s)));
$('search').oninput = renderList;
$('sort').onchange = renderList;
window.onhashchange = openFromHash;
chrome.storage.local.onChanged.addListener(load);
openId = location.hash.slice(1) || null;
load();
