// Loads the real extension in Chromium. Job sites are served from the fixtures below.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));

const ld = (job) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', ...job })}</script>`;
const linkedinJobs = {
  1: ['Frontend Engineer', 'Acme', 'Build the frontend.'],
  2: ['Backend Engineer', 'Globex', 'Build the backend.'],
};
const LINKEDIN = `<title>Jobs | LinkedIn</title>
  <h1 class="job-details-jobs-unified-top-card__job-title"></h1>
  <div class="job-details-jobs-unified-top-card__company-name"></div>
  <div class="job-details-jobs-unified-top-card__primary-description-container">Berlin · 2 days ago</div>
  <div id="job-details"></div><button id="submit">Submit application</button><div id="modal"></div>
  <script>
    const all = ${JSON.stringify(linkedinJobs)};
    function show(id) {
      const [t, c, d] = all[id];
      document.querySelector('h1').textContent = t;
      document.querySelector('[class*=company-name]').textContent = c;
      setTimeout(() => { document.querySelector('#job-details').textContent = d; }, 2500);
    }
    function go(id) { history.pushState({}, '', '?currentJobId=' + id); show(id); }
    show(1);
    submit.onclick = () => setTimeout(() => { modal.textContent = window.fail ? 'Phone is required' : 'Your application was sent to Acme'; }, 500);
  </script>`;

const pages = {
  'https://www.linkedin.com/jobs/search/': LINKEDIN,
  'https://boards.greenhouse.io/acme/jobs/7': ld({
    title: 'Data Engineer', hiringOrganization: { name: 'Acme' }, employmentType: 'FULL_TIME',
    description: '&lt;p&gt;Own the pipelines.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;/ul&gt;',
    jobLocation: { address: { addressLocality: 'Paris', addressCountry: 'FR' } },
  }) + '<h1 class="app-title">Data Engineer</h1><form action="/acme/jobs/7/confirmation"><button>Submit Application</button></form>',
  'https://boards.greenhouse.io/acme/jobs/7/confirmation': '<h1>Thank you for applying.</h1>',
  'https://www.indeed.com/viewjob': `<h1 data-testid="jobsearch-JobInfoHeader-title">Analyst - job post</h1>
    <div data-testid="inlineHeader-companyName">Initech</div><div id="jobDescriptionText">Analyse things for $50 - $60 an hour</div>
    <a href="https://smartapply.indeed.com/beta/indeedapply/form/post-apply" target="_blank">Apply now</a>`,
  'https://smartapply.indeed.com/beta/indeedapply/form/post-apply': '<h1>Your application has been submitted!</h1>',
  'https://careers.example.com/dev': '<meta property="og:site_name" content="Example Co"><main><h1>Staff Developer</h1><p>Do things.</p></main>',
};

let context, worker;

before(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
  });
  await context.route(/^https?:/, (route) => {
    const u = new URL(route.request().url());
    const body = pages[u.origin + u.pathname];
    const headers = { 'content-type': 'text/html; charset=utf-8' };
    // One strict site, to prove the card and extraction work under Trusted Types.
    if (u.hostname.endsWith('greenhouse.io')) headers['content-security-policy'] = "require-trusted-types-for 'script'; script-src 'none'; style-src 'none'";
    return route.fulfill({ status: body ? 200 : 404, headers, body: body || '' });
  });
  worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
});
after(() => context?.close());
beforeEach(() => worker.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); }));

const stored = () => worker.evaluate(async () => Object.values((await chrome.storage.local.get({ jobs: {} })).jobs));
const cardText = (page, text) => page.locator('#job-track-card').getByText(text).waitFor({ timeout: 10000 });

async function open(t, url) {
  const page = await context.newPage();
  t.after(() => page.close());
  await page.goto(url);
  return page;
}

test('card pops up; Save stores the job, Undo removes it', async (t) => {
  const page = await open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(page, 'Track this job?');
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/card.png` });
  await page.getByRole('button', { name: 'Save' }).click();
  await cardText(page, 'Saved for later');
  const [job] = await stored();
  assert.equal(job.title, 'Data Engineer');
  assert.equal(job.location, 'Paris, FR');
  assert.equal(job.employmentType, 'full time');
  assert.equal(job.description, 'Own the pipelines.\n\n• SQL');
  assert.equal(job.status, 'saved');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('#job-track-card').waitFor({ state: 'detached' });
  assert.deepEqual(await stored(), []);
});

test('confirmation URL tracks the application with its description', async (t) => {
  const page = await open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(page, 'Track this job?');
  await page.getByRole('button', { name: 'Submit Application' }).click();
  await cardText(page, 'Application tracked');
  const [job] = await stored();
  assert.equal(job.status, 'applied');
  assert.ok(job.appliedAt);
  assert.match(job.description, /pipelines/);
});

test('confirmation in a new tab without a job ID uses the opening tab', async (t) => {
  const page = await open(t, 'https://www.indeed.com/viewjob?jk=abc');
  await cardText(page, 'Track this job?');
  const popup = context.waitForEvent('page');
  await page.getByText('Apply now').click();
  const next = await popup;
  t.after(() => next.close());
  await cardText(next, 'Application tracked');
  const [job] = await stored();
  assert.deepEqual([job.key, job.title, job.company, job.salary], ['indeed:abc', 'Analyst', 'Initech', '$50 - $60 an hour']);
});

test('LinkedIn: switching jobs in place never mixes two jobs', async (t) => {
  const page = await open(t, 'https://www.linkedin.com/jobs/search/?currentJobId=1');
  await cardText(page, 'Frontend Engineer');
  await page.evaluate(() => go(2));
  await cardText(page, 'Backend Engineer');
  await page.getByRole('button', { name: 'Mark applied' }).click();
  await cardText(page, 'Marked as applied');
  const [job] = await stored();
  assert.deepEqual([job.key, job.title, job.company, job.description, job.location],
    ['linkedin:2', 'Backend Engineer', 'Globex', 'Build the backend.', 'Berlin']);
});

test('LinkedIn: only a confirmed submission is tracked', async (t) => {
  const page = await open(t, 'https://www.linkedin.com/jobs/search/?currentJobId=1');
  await cardText(page, 'Frontend Engineer');
  await page.evaluate(() => { window.fail = true; });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await page.waitForTimeout(2500);
  assert.deepEqual(await stored(), []);
  await page.evaluate(() => { window.fail = false; });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await cardText(page, 'Application tracked');
  assert.equal((await stored())[0].key, 'linkedin:1');
});

test('dashboard lists, edits and deletes jobs', async (t) => {
  const site = await open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(site, 'Track this job?');
  await site.getByRole('button', { name: 'Mark applied' }).click();
  await cardText(site, 'Marked as applied');

  const page = await open(t, new URL('ui/dashboard.html', worker.url()).href);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.getByRole('button', { name: 'Data Engineer' }).click();
  await page.getByLabel('Notes', { exact: true }).fill('Call Sam');
  await page.waitForTimeout(800); // saved while still focused
  await page.locator('select[name=status]').selectOption('interviewing');
  await page.locator('#history').getByText('Interviewing').waitFor();
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/detail.png` });
  const [job] = await stored();
  assert.deepEqual([job.notes, job.status], ['Call Sam', 'interviewing']);
  await page.getByRole('button', { name: 'Delete job' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await stored()).length, 1);
  await page.getByRole('button', { name: 'Delete job' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByText('No jobs yet').waitFor();
  assert.deepEqual(await stored(), []);
  assert.deepEqual(errors, []);
});

test('popup tracks a page on an unsupported site', async (t) => {
  const site = await open(t, 'https://careers.example.com/dev?utm_source=x');
  await site.addScriptTag({ path: `${root}/src/lib/extract.js` });
  const draft = await site.evaluate(() => globalThis.JobExtract.extract({ lenient: true }));
  assert.equal(draft.key, 'url:https://careers.example.com/dev');

  // Playwright cannot click the toolbar icon, which is what grants activeTab,
  // so open the popup as a page and stub the injection.
  const page = await context.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.addInitScript((result) => { chrome.scripting.executeScript = async () => [{ result }]; }, draft);
  await page.goto(new URL('ui/popup.html', worker.url()).href);
  await page.getByText('Track the job on this page').waitFor();
  assert.equal(await page.getByLabel('Company').inputValue(), 'Example Co');
  await page.getByLabel('Job title').fill('Staff Dev');
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/popup.png` });
  await page.getByRole('button', { name: 'Mark applied' }).click();
  await page.getByText('Tracked as applied').waitFor();
  assert.deepEqual((await stored()).map((j) => [j.title, j.status]), [['Staff Dev', 'applied']]);
  assert.deepEqual(errors, []);
});

test('dashboard: linked job opens, and unsaved text survives switching jobs', async (t) => {
  const make = (id, title, status) => ({
    id, key: `k:${id}`, site: 's', url: 'https://x.test/', title, company: 'Acme', location: '', salary: '', employmentType: '',
    description: '', status, appliedAt: '', followUpAt: '', notes: '', contact: '', resume: '',
    savedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', history: [],
  });
  await worker.evaluate((jobs) => chrome.storage.local.set({ jobs }), { a: make('a', 'First', 'saved'), b: make('b', 'Second', 'applied') });
  const page = await open(t, new URL('ui/dashboard.html#b', worker.url()).href);
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  await page.getByLabel('Contact').fill('Sam');
  await page.getByRole('button', { name: 'First' }).click();
  await page.getByRole('heading', { name: 'First' }).waitFor();
  assert.equal(await page.getByLabel('Contact').inputValue(), '');
  await page.goBack();
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  assert.equal(await page.getByLabel('Contact').inputValue(), 'Sam');
  await page.getByRole('button', { name: /^Saved/ }).click();
  assert.equal(await page.locator('#rows li').count(), 1);
});
