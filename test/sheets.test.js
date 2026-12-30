import test from 'node:test';
import assert from 'node:assert/strict';
import * as jobs from '../src/lib/jobs.js';
import { batches, openSheet, plan, readSheet, writeSheet } from '../src/lib/sheets.js';
import { fakeGoogle } from './google.js';

globalThis.chrome = { identity: {} };
const make = (n, extra) => ({ ...jobs.record(null, { key: `k:${n}`, site: 's', url: `https://x.test/${n}`, title: `Job ${n}`, description: '=1+1' }, 'applied'), ...extra });
const titles = (google) => google.grid.slice(1).map((row) => row[0]);

test('jobs survive a trip through the sheet unchanged', async () => {
  const google = fakeGoogle();
  const { id } = await openSheet();
  const all = [make(1, { notes: 'a\nb' }), make(2, { followUpAt: '' })];
  await writeSheet(id, all, []);
  assert.deepEqual(jobs.parseBackup({ jobs: await readSheet(id) }).sort((a, b) => a.key.localeCompare(b.key)), all);
  assert.deepEqual(await openSheet(), { id, url: 'https://docs.google.com/spreadsheets/d/sheet' }); // found, not made again
  const { length } = google.calls;
  await writeSheet(id, all, []);
  assert.equal(google.calls.length, length + 1, 'nothing changed, so it only reads');
});

test('changes and deletions reach the right rows after the user sorts the sheet', async () => {
  const google = fakeGoogle();
  const { id } = await openSheet();
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => make(n));
  await writeSheet(id, [a, b, c, d], []);
  google.grid.push(google.grid.splice(1, 1)[0]); // b, c, d, a
  google.grid[1].push('my own column');
  await writeSheet(id, [{ ...a, title: 'Renamed', updatedAt: 'later' }, make(5)], [b.id, d.id]);
  assert.deepEqual(titles(google), ['Job 3', 'Renamed', 'Job 5']); // c is unknown here but was not deleted here
});

test('a job tracked again under a new ID keeps its row', () => {
  const job = make(1);
  const [request, ...rest] = plan([['old', 'old-id', 'k:1']], [job], ['old-id']);
  assert.equal(request.updateCells.start.rowIndex, 1);
  assert.deepEqual(rest, []);
});

test('moved columns stop the sync instead of scrambling the sheet', async () => {
  const google = fakeGoogle();
  const { id } = await openSheet();
  google.grid[0].reverse();
  await assert.rejects(writeSheet(id, [make(1)], []), /columns in the sheet were moved/);
  assert.equal(google.grid.length, 1);
});

test('large syncs are split', () => {
  const requests = Array.from({ length: 100 }, () => ({ x: 'a'.repeat(30000) }));
  const split = batches(requests);
  assert.equal(split.length, 3);
  assert.equal(split.flat().length, 100);
  assert.deepEqual(batches([]), []);
});
