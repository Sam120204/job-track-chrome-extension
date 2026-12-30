// The popup and the tracker, and that what they show survives a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeGoogle } from './google.js';
import { cardText, launch, ld, readJobs, root, useExtension } from './harness.js';

const pages = {
  'https://boards.greenhouse.io/acme/jobs/7': ld({
    title: 'Data Engineer', hiringOrganization: { name: 'Acme' }, employmentType: 'FULL_TIME',
    description: '&lt;p&gt;Own the pipelines.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;/ul&gt;',
    jobLocation: { address: { addressLocality: 'Paris', addressCountry: 'FR' } },
  }) + '<h1 class="app-title">Data Engineer</h1><form action="/acme/jobs/7/confirmation"><button>Submit Application</button></form>',
  'https://careers.example.com/dev': '<meta property="og:site_name" content="Example Co"><main><h1>Staff Developer</h1><p>Do things.</p></main>',
};
const ext = useExtension(pages);

const make = (id, title, status) => ({
  id, key: `k:${id}`, site: 's', url: 'https://x.test/', title, company: 'Acme', location: '', salary: '', employmentType: '',
  description: '', status, appliedAt: '', followUpAt: '', notes: '', contact: '', resume: '',
  savedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', history: [],
});

test('dashboard lists, edits and deletes jobs', async (t) => {
  const site = await ext.open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(site, 'Track this job?');
  await site.getByRole('button', { name: 'Mark applied' }).click();
  await cardText(site, 'Marked as applied');

  const page = await ext.open(t, ext.ui('dashboard.html'));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.getByRole('button', { name: 'Data Engineer' }).click();
  await page.getByLabel('Notes', { exact: true }).fill('Call Sam');
  await page.waitForTimeout(800); // saved while still focused
  await page.getByRole('group', { name: 'Status', exact: true }).getByRole('button', { name: 'Interviewing' }).click();
  await page.locator('#history').getByText('Interviewing').waitFor();
  const [job] = await ext.stored();
  assert.deepEqual([job.notes, job.status], ['Call Sam', 'interviewing']);
  await page.getByRole('button', { name: 'Delete job' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await ext.stored()).length, 1);
  await page.getByRole('button', { name: 'Delete job' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByText('No jobs yet').waitFor();
  assert.deepEqual(await ext.stored(), []);
  assert.deepEqual(errors, []);
});

test('popup tracks a page on an unsupported site', async (t) => {
  const site = await ext.open(t, 'https://careers.example.com/dev?utm_source=x');
  await site.addScriptTag({ path: `${root}src/lib/extract.js` });
  const draft = await site.evaluate(() => globalThis.JobExtract.extract({ lenient: true }));
  assert.equal(draft.key, 'url:https://careers.example.com/dev');

  // Playwright cannot click the toolbar icon, which is what grants activeTab,
  // so open the popup as a page and stub the injection.
  const page = await ext.context.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.addInitScript((result) => { chrome.scripting.executeScript = async () => [{ result }]; }, { job: draft, sure: true });
  await page.goto(ext.ui('popup.html'));
  await page.getByText('Track the job on this page').waitFor();
  assert.equal(await page.getByLabel('Company').inputValue(), 'Example Co');
  await page.getByLabel('Job title').fill('Staff Dev');
  await page.getByRole('button', { name: 'Mark applied' }).click();
  await page.getByText('Tracked as applied').waitFor();
  assert.deepEqual((await ext.stored()).map((j) => [j.title, j.status]), [['Staff Dev', 'applied']]);
  assert.deepEqual(errors, []);
});

test('dashboard: linked job opens, and unsaved text survives switching jobs', async (t) => {
  await ext.worker.evaluate((jobs) => chrome.storage.local.set({ jobs }), { a: make('a', 'First', 'saved'), b: make('b', 'Second', 'applied') });
  const page = await ext.open(t, ext.ui('dashboard.html#b'));
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  await page.getByLabel('Contact').fill('Sam');
  await page.getByRole('button', { name: 'First' }).click();
  await page.getByRole('heading', { name: 'First' }).waitFor();
  assert.equal(await page.getByLabel('Contact').inputValue(), '');
  await page.goBack();
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  assert.equal(await page.getByLabel('Contact').inputValue(), 'Sam');
  await page.locator('#filters').getByRole('button', { name: /^Saved/ }).click();
  assert.equal(await page.locator('#rows li').count(), 1);
});

test('jobs are still there after Chrome is closed and reopened', async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'job-track-'));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const first = await launch(pages, { profile });
  const site = await first.context.newPage();
  await site.goto('https://boards.greenhouse.io/acme/jobs/7');
  await cardText(site, 'Track this job?');
  await site.getByRole('button', { name: 'Mark applied' }).click();
  await cardText(site, 'Marked as applied');
  const saved = await readJobs(first.worker);
  await first.context.close();

  const second = await launch(pages, { profile });
  t.after(() => second.context.close());
  assert.equal(saved.length, 1);
  assert.deepEqual(await readJobs(second.worker), saved);
  for (const path of ['popup.html', 'dashboard.html']) {
    const page = await second.context.newPage();
    await page.goto(second.ui(path));
    await page.locator('#rows').getByText('Data Engineer').waitFor();
  }
});

test('popup lists every job and searches them', async (t) => {
  await ext.worker.evaluate((jobs) => chrome.storage.local.set({ jobs }),
    Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`j${i}`, make(`j${i}`, `Role ${i}`, 'applied')])));
  const page = await ext.open(t, ext.ui('popup.html'));
  await page.getByText('30 jobs tracked').waitFor();
  assert.equal(await page.locator('#rows li').count(), 30);
  await page.getByLabel('Search your jobs').fill('role 17');
  assert.equal(await page.locator('#rows li').count(), 1);
});

test('Google Sheets: connect, sync, survive a failure, and restore', async (t) => {
  await ext.worker.evaluate(fakeGoogle);
  await ext.worker.evaluate((jobs) => chrome.storage.local.set({ jobs }), { a: make('a', 'First', 'applied'), b: make('b', 'Second', 'saved') });
  const titles = () => ext.worker.evaluate(() => google.grid.slice(1).map((row) => row[0]));
  const page = await ext.context.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    chrome.runtime.getManifest = () => ({ oauth2: { client_id: 'test' } });
    chrome.identity.getAuthToken = async () => ({ token: 'token' });
  });
  await page.goto(ext.ui('dashboard.html'));
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Sync to Google Sheets').check();
  await page.getByText(/^Synced /).waitFor();
  assert.deepEqual(await titles(), ['First', 'Second']);

  // Changes sync by themselves, and a deletion is remembered while Google is failing.
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'update', id: 'b', patch: { title: 'Renamed' } }));
  await assert.doesNotReject(async () => { while (!(await titles()).includes('Renamed')) await page.waitForTimeout(200); });
  await ext.worker.evaluate(() => { google.fail = 500; });
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'remove', id: 'a' }));
  await page.getByText('Google said: Something broke').waitFor();
  assert.ok(await page.evaluate(() => chrome.alarms.get('sheets')), 'it will try again');
  await ext.worker.evaluate(() => { google.fail = null; });
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'update', id: 'b', patch: { notes: 'x' } }));
  await page.getByText(/^Synced /).waitFor();
  assert.deepEqual(await titles(), ['Renamed']);
  assert.equal(await page.evaluate(() => chrome.alarms.get('sheets')), undefined);

  // A lapsed sign-in is the one thing that needs a click.
  await ext.worker.evaluate(() => { chrome.identity.getAuthToken = async () => { throw new Error('revoked'); }; });
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'update', id: 'b', patch: { notes: 'y' } }));
  const signIn = page.getByRole('button', { name: 'Sign in again' });
  await signIn.waitFor();
  await ext.worker.evaluate(() => { chrome.identity.getAuthToken = async () => ({ token: 'token' }); });
  await page.keyboard.press('Escape'); // Settings covers it
  await signIn.click();
  await page.getByText(/^Synced /).waitFor();

  // As after a reinstall: an empty tracker gets its jobs back.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Sync to Google Sheets').uncheck();
  await page.locator('#synced').waitFor({ state: 'hidden' });
  await ext.worker.evaluate(() => chrome.storage.local.clear());
  await page.getByLabel('Sync to Google Sheets').check();
  await page.getByText('Added 1 job from the sheet').waitFor();
  assert.deepEqual((await ext.stored()).map((j) => j.title), ['Renamed']);
});

test('nothing is read until the user agrees on the welcome page', async (t) => {
  const { context, worker, ui } = await launch(pages, { consent: false });
  t.after(() => context.close());
  const welcome = context.pages().find((p) => p.url() === ui('welcome.html')) || await context.waitForEvent('page', (p) => p.url() === ui('welcome.html'));
  const site = await context.newPage();
  await site.goto('https://boards.greenhouse.io/acme/jobs/7');
  const popup = await context.newPage();
  await popup.goto(ui('popup.html'));
  await popup.getByRole('button', { name: 'Turn on Job Track' }).waitFor();
  await site.waitForTimeout(3000);
  assert.equal(await site.locator('#job-track-card').count(), 0);
  assert.deepEqual(await worker.evaluate(() => chrome.storage.session.get()), {});

  // Connecting Google is part of agreeing. If it fails, the reason is shown and jobs are still tracked.
  await worker.evaluate(fakeGoogle);
  await welcome.evaluate(() => { chrome.identity.getAuthToken = async () => { throw new Error('Closed'); }; chrome.runtime.getManifest = () => ({ oauth2: { client_id: 'test' } }); });
  await welcome.getByRole('button', { name: 'Agree and connect Google Sheets' }).click();
  await welcome.getByText('did not connect: Closed').waitFor();
  await welcome.evaluate(() => { chrome.identity.getAuthToken = async () => ({ token: 'token' }); });
  await welcome.getByRole('button', { name: 'Agree and connect Google Sheets' }).click();
  await welcome.getByText('Job Track is on').waitFor();
  await cardText(site, 'Track this job?'); // without a reload
});
