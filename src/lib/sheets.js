// Talks to Google Sheets. The sheet is a copy that follows the jobs in Chrome;
// it is read back only when it is connected. background.js decides when to sync.

const SHEET_ID = 1; // of the tab, fixed when the file is created, so renaming the tab is harmless
const MAX_CELL = 49000; // Google's limit is 50,000 characters
const MAX_BATCH = 1_500_000; // characters per request; Google advises about 2 MB
const TIMEOUT = 25000;

// [heading, field, width]. A width of 0 hides the column.
// Order matters: sync reads Updated, ID and Key as one block.
const COLUMNS = [
  ['Title', 'title', 220], ['Company', 'company', 150], ['Status', 'status', 100],
  ['Applied on', 'appliedAt', 100], ['Follow up on', 'followUpAt', 100], ['Location', 'location', 150],
  ['Salary', 'salary', 150], ['Employment type', 'employmentType', 120], ['Link', 'url', 200],
  ['Contact', 'contact', 150], ['Resume version', 'resume', 120], ['Notes', 'notes', 250],
  ['Description', 'description', 250], ['Site', 'site', 100], ['Saved', 'savedAt', 160],
  ['Updated', 'updatedAt', 160], ['ID', 'id', 0], ['Key', 'key', 0], ['History', 'history', 0],
];
const HEADINGS = COLUMNS.map(([heading]) => heading);
const UPDATED = HEADINGS.indexOf('Updated');

function cells(job) {
  return COLUMNS.map(([, field]) => (field === 'history' ? JSON.stringify(job.history) : String(job[field] ?? '')).slice(0, MAX_CELL));
}

// As plain strings, so Sheets neither runs page text as a formula nor reformats dates.
const rowData = (values, format) => ({
  values: values.map((v) => ({ userEnteredValue: { stringValue: v }, ...(format && { userEnteredFormat: format }) })),
});

// One row of the sheet, as an entry of a backup. parseBackup() validates it.
function fromCells(values) {
  const job = Object.fromEntries(COLUMNS.map(([, field], i) => [field, String(values[i] ?? '')]));
  try { job.history = JSON.parse(job.history); } catch { job.history = []; }
  return job;
}

// What must change for the sheet to match. `rows` are [updatedAt, id, key] in sheet
// order below the headings. Rows of unknown jobs stay, unless the job was deleted here.
export function plan(rows, jobs, deleted = []) {
  const byId = new Map(rows.map(([, id], i) => [id, i]));
  const byKey = new Map(rows.map(([, , key], i) => [key, i]));
  const taken = new Set();
  const requests = [];
  const added = [];
  for (const job of jobs) {
    const i = byId.get(job.id) ?? byKey.get(job.key);
    if (i === undefined || taken.has(i)) {
      added.push(job);
      continue;
    }
    taken.add(i);
    if (rows[i][0] === job.updatedAt && rows[i][1] === job.id) continue;
    requests.push({ updateCells: {
      start: { sheetId: SHEET_ID, rowIndex: i + 1, columnIndex: 0 }, rows: [rowData(cells(job))], fields: 'userEnteredValue',
    } });
  }
  for (const job of added) {
    requests.push({ appendCells: {
      sheetId: SHEET_ID, rows: [rowData(cells(job), { wrapStrategy: 'CLIP' })], fields: 'userEnteredValue,userEnteredFormat.wrapStrategy',
    } });
  }
  // Last and from the bottom up, so that no row moves before it is written to.
  const gone = [...new Set(deleted.map((id) => byId.get(id)))].filter((i) => i !== undefined && !taken.has(i));
  for (const i of gone.sort((a, b) => b - a)) {
    requests.push({ deleteDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: i + 1, endIndex: i + 2 } } });
  }
  return requests;
}

export function batches(requests) {
  const out = [];
  let size = Infinity;
  for (const request of requests) {
    const length = JSON.stringify(request).length;
    if (size + length > MAX_BATCH) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(request);
    size += length;
  }
  return out;
}

// --- Google -----------------------------------------------------------------

async function getToken() {
  try {
    return (await chrome.identity.getAuthToken({ interactive: false })).token;
  } catch {
    throw Object.assign(new Error('Sync is paused.'), { signIn: true });
  }
}

async function call(url, body, retry = true) {
  const token = await getToken();
  let response;
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch {
    throw new Error('Google could not be reached. Job Track will try again.');
  }
  if (response.status === 401 && retry) {
    await chrome.identity.removeCachedAuthToken({ token });
    return call(url, body, false);
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  if (response.status === 404) throw new Error('The sheet is gone from Google Drive. In Settings, turn sync off and on to make a new one.');
  throw new Error(`Google said: ${data.error?.message || response.status}`);
}

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

// Finds this user's sheet, or creates one. The extension can only see files it made.
export async function openSheet() {
  const query = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and 'me' in owners",
    orderBy: 'createdTime desc', pageSize: '1', fields: 'files(id,webViewLink)',
  });
  const { files } = await call(`https://www.googleapis.com/drive/v3/files?${query}`);
  if (files?.length) return { id: files[0].id, url: files[0].webViewLink };
  const made = await call(`${API}?fields=spreadsheetId,spreadsheetUrl`, {
    properties: { title: 'Job Track' },
    sheets: [{
      properties: { sheetId: SHEET_ID, title: 'Jobs', gridProperties: { rowCount: 1000, columnCount: COLUMNS.length, frozenRowCount: 1 } },
      data: [{
        rowData: [rowData(HEADINGS, { textFormat: { bold: true } })],
        rowMetadata: Array.from({ length: 1000 }, () => ({ pixelSize: 21 })), // long descriptions would stretch them
        columnMetadata: COLUMNS.map(([, , width]) => (width ? { pixelSize: width } : { hiddenByUser: true })),
      }],
    }],
  });
  return { id: made.spreadsheetId, url: made.spreadsheetUrl };
}

// Reads columns `from` to `to` of every row, after checking that nobody moved them.
async function read(id, from, to) {
  const range = (extra) => ({ gridRange: { sheetId: SHEET_ID, startRowIndex: 0, ...extra } });
  const { valueRanges = [] } = await call(`${API}/${id}/values:batchGetByDataFilter`, {
    majorDimension: 'ROWS',
    dataFilters: [range({ endRowIndex: 1, startColumnIndex: 0, endColumnIndex: COLUMNS.length }), range({ startColumnIndex: from, endColumnIndex: to })],
  });
  const isHeading = (r) => r.dataFilters?.some((f) => f.gridRange?.endRowIndex === 1);
  const headings = valueRanges.find(isHeading)?.valueRange?.values?.[0] || [];
  if (HEADINGS.some((h, i) => headings[i] !== h)) {
    throw new Error('The columns in the sheet were moved or renamed. Undo that in Google Sheets, or move the file to the trash, then turn sync off and on in Settings.');
  }
  const rows = valueRanges.find((r) => !isHeading(r))?.valueRange?.values || [];
  return rows.slice(1).map((row) => Array.from({ length: to - from }, (_, i) => String(row[i] ?? '')));
}

export async function readSheet(id) {
  return (await read(id, 0, COLUMNS.length)).map(fromCells);
}

export async function writeSheet(id, jobs, deleted) {
  const requests = plan(await read(id, UPDATED, UPDATED + 3), jobs, deleted);
  for (const batch of batches(requests)) await call(`${API}/${id}:batchUpdate?fields=spreadsheetId`, { requests: batch });
}
