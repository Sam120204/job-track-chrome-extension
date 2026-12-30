// Pure job-record logic, shared by the service worker, the UI pages and the tests.

export const STATUSES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn'];
const FOLLOW_UP_DAYS = 7;

const PAGE_FIELDS = ['title', 'company', 'location', 'salary', 'employmentType', 'description'];
const EDITABLE = [...PAGE_FIELDS, 'status', 'appliedAt', 'followUpAt', 'notes', 'contact', 'resume'];

// appliedAt and followUpAt are calendar days in the user's time zone ("YYYY-MM-DD").
// savedAt, updatedAt and history[].at are ISO timestamps.
export function localDay(date = new Date(), addDays = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + addDays);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

// Combine two reads of the same posting: `a` wins, except that the longer
// description is kept (application forms often show only a stub).
export function mergeDrafts(a, b) {
  if (!a || !b) return a || b || null;
  const out = { ...a };
  for (const f of PAGE_FIELDS) out[f] = a[f] || b[f] || '';
  if ((b.description || '').length > out.description.length) out.description = b.description;
  return out;
}

function withStatus(job, status, now) {
  if (job.status === status) return job;
  const next = { ...job, status, history: [...job.history, { status, at: now.toISOString() }] };
  if (status === 'applied') {
    next.appliedAt ||= localDay(now);
    next.followUpAt ||= localDay(now, FOLLOW_UP_DAYS);
  }
  return next;
}

// Track a page. For a job already tracked this only fills blanks and moves
// saved -> applied, so it never undoes the user's edits or later progress.
export function record(existing, draft, status, now = new Date()) {
  const at = now.toISOString();
  if (!existing) {
    const job = {
      id: crypto.randomUUID(), key: draft.key, site: draft.site, url: draft.url,
      ...Object.fromEntries(PAGE_FIELDS.map((f) => [f, draft[f] || ''])),
      status: '', appliedAt: '', followUpAt: '', notes: '', contact: '', resume: '',
      savedAt: at, updatedAt: at, history: [],
    };
    return withStatus(job, status, now);
  }
  let job = { ...existing };
  for (const f of PAGE_FIELDS) job[f] ||= draft[f] || '';
  if (status === 'applied' && job.status === 'saved') job = withStatus(job, 'applied', now);
  return { ...job, updatedAt: at };
}

export function edit(job, patch, now = new Date()) {
  let next = { ...job, updatedAt: now.toISOString() };
  for (const f of EDITABLE) {
    if (f !== 'status' && typeof patch[f] === 'string') next[f] = patch[f];
  }
  if (STATUSES.includes(patch.status)) next = withStatus(next, patch.status, now);
  return next;
}

export function isFollowUpDue(job, today = localDay()) {
  return Boolean(job.followUpAt) && job.followUpAt <= today && ['applied', 'interviewing'].includes(job.status);
}

// Does the job contain every word of the search?
export function matches(job, query) {
  const text = [job.title, job.company, job.location, job.notes, job.contact, job.description].join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export function sameCompany(a, b) {
  const norm = (s) => (s || '').toLowerCase().replace(/\b(inc|llc|ltd|gmbh|corp|co)\b\.?/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  return norm(a) !== '' && norm(a) === norm(b);
}

export function safeUrl(url) {
  return /^https?:\/\//i.test(url || '') ? url : '';
}

const CSV_COLUMNS = ['title', 'company', 'status', 'appliedAt', 'savedAt', 'followUpAt', 'location', 'salary',
  'employmentType', 'site', 'url', 'contact', 'resume', 'notes', 'description'];

export function toCsv(jobs) {
  const cell = (v) => {
    let s = String(v ?? '');
    // Page text is untrusted: stop spreadsheets from running it as a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  // The BOM makes Excel read the file as UTF-8.
  return '\ufeff' + [CSV_COLUMNS, ...jobs.map((j) => CSV_COLUMNS.map((c) => j[c]))]
    .map((row) => row.map(cell).join(',')).join('\r\n');
}

// Validate a JSON backup. Throws when it is not one of ours.
export function parseBackup(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.jobs)) throw new Error('Not a Job Track backup');
  const str = (v) => (typeof v === 'string' ? v : '');
  return data.jobs.filter((j) => j && str(j.key) && str(j.title)).map((j) => ({
    id: str(j.id) || crypto.randomUUID(),
    key: j.key,
    site: str(j.site),
    url: safeUrl(str(j.url)),
    ...Object.fromEntries(EDITABLE.map((f) => [f, str(j[f])])),
    status: STATUSES.includes(j.status) ? j.status : 'saved',
    savedAt: str(j.savedAt) || new Date().toISOString(),
    updatedAt: str(j.updatedAt) || new Date().toISOString(),
    history: Array.isArray(j.history) ? j.history.filter((h) => STATUSES.includes(h?.status) && str(h.at)) : [],
  }));
}
