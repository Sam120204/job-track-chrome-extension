// Detection and tracking on job pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardText, ld, useExtension } from './harness.js';

// A careers site with no structured data at all.
const ROLE = `<meta property="og:site_name" content="Initrode Careers"><title>Careers</title>
  <header><h1>Careers</h1></header><main><h1>Platform Engineer</h1><p>About the role: keep things running.</p>
  <h2>Responsibilities</h2><p>On call.</p><h2>Qualifications</h2><p>5 years of experience.</p>`;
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
  'https://careers.initrode.com/openings/platform-engineer': `${ROLE}<a href="/openings/platform-engineer/apply">Apply now</a></main>`,
  'https://careers.initrode.com/openings/platform-engineer/apply': `<h1>Platform Engineer</h1><p>Upload your resume. We are an equal opportunity employer.</p>
    <form action="/done"><input type="email" name="email"><input type="file"><button>Apply</button></form>`,
  'https://careers.initrode.com/done': '<h1>Thank you for applying!</h1>',
  // Pages that must stay quiet.
  'https://careers.initrode.com/openings': `<main><h1>Work on hard problems</h1><p>Responsibilities, qualifications, full-time.</p>
    ${'<div>Some role <a href="#">Apply</a></div>'.repeat(6)}</main>`,
  'https://bank.example.com/cards/gold': '<main><h1>Gold Card</h1><p>Requirements: a salary. What you will do: earn points.</p><a href="#">Apply now</a></main>',
  'https://bank.example.com/apply': '<h1>Gold Card</h1><form action="/received"><button>Submit application</button></form>',
  'https://bank.example.com/received': '<h1>Your application has been received</h1>',
  // A company page that embeds its Greenhouse form.
  'https://www.umbrella.com/careers/role': `${ld({ title: 'Chemist', hiringOrganization: 'Umbrella', description: 'Mix things.' })}
    <h1>Chemist</h1><iframe src="https://boards.greenhouse.io/embed/job_app?for=umbrella&token=55" width="900" height="600"></iframe>`,
  'https://boards.greenhouse.io/embed/job_app': '<h1 class="app-title">Chemist</h1><div id="content">Mix things.</div>',
};

const ext = useExtension(pages);

test('card pops up; Save stores the job, Undo removes it', async (t) => {
  const page = await ext.open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(page, 'Track this job?');
  await page.getByRole('button', { name: 'Save' }).click();
  await cardText(page, 'Saved for later');
  const [job] = await ext.stored();
  assert.equal(job.title, 'Data Engineer');
  assert.equal(job.location, 'Paris, FR');
  assert.equal(job.employmentType, 'full time');
  assert.equal(job.description, 'Own the pipelines.\n\n• SQL');
  assert.equal(job.status, 'saved');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('#job-track-card').waitFor({ state: 'detached' });
  assert.deepEqual(await ext.stored(), []);
});

test('confirmation URL tracks the application with its description', async (t) => {
  const page = await ext.open(t, 'https://boards.greenhouse.io/acme/jobs/7');
  await cardText(page, 'Track this job?');
  await page.getByRole('button', { name: 'Submit Application' }).click();
  await cardText(page, 'Application tracked');
  const [job] = await ext.stored();
  assert.equal(job.status, 'applied');
  assert.ok(job.appliedAt);
  assert.match(job.description, /pipelines/);
});

test('confirmation in a new tab without a job ID uses the opening tab', async (t) => {
  const page = await ext.open(t, 'https://www.indeed.com/viewjob?jk=abc');
  await cardText(page, 'Track this job?');
  const popup = ext.context.waitForEvent('page');
  await page.getByText('Apply now').click();
  const next = await popup;
  t.after(() => next.close());
  await cardText(next, 'Application tracked');
  const [job] = await ext.stored();
  assert.deepEqual([job.key, job.title, job.company, job.salary], ['indeed:abc', 'Analyst', 'Initech', '$50 - $60 an hour']);
});

test('LinkedIn: switching jobs in place never mixes two jobs', async (t) => {
  const page = await ext.open(t, 'https://www.linkedin.com/jobs/search/?currentJobId=1');
  await cardText(page, 'Frontend Engineer');
  await page.evaluate(() => go(2));
  await cardText(page, 'Backend Engineer');
  await page.getByRole('button', { name: 'Mark applied' }).click();
  await cardText(page, 'Marked as applied');
  const [job] = await ext.stored();
  assert.deepEqual([job.key, job.title, job.company, job.description, job.location],
    ['linkedin:2', 'Backend Engineer', 'Globex', 'Build the backend.', 'Berlin']);
});

test('LinkedIn: only a confirmed submission is tracked', async (t) => {
  const page = await ext.open(t, 'https://www.linkedin.com/jobs/search/?currentJobId=1');
  await cardText(page, 'Frontend Engineer');
  await page.evaluate(() => { window.fail = true; });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await page.waitForTimeout(2500);
  assert.deepEqual(await ext.stored(), []);
  await page.evaluate(() => { window.fail = false; });
  await page.getByRole('button', { name: 'Submit application' }).click();
  await cardText(page, 'Application tracked');
  assert.equal((await ext.stored())[0].key, 'linkedin:1');
});

test('unfamiliar careers site: detected without structured data, tracked through its form', async (t) => {
  const page = await ext.open(t, 'https://careers.initrode.com/openings/platform-engineer');
  await cardText(page, 'Platform Engineer');
  await page.getByRole('link', { name: 'Apply now' }).click();
  await page.waitForURL(/apply$/);
  await cardText(page, 'Track this job?');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await cardText(page, 'Application tracked');
  const jobs = await ext.stored();
  assert.equal(jobs.length, 1);
  assert.deepEqual([jobs[0].title, jobs[0].company, jobs[0].status, jobs[0].url],
    ['Platform Engineer', 'Initrode', 'applied', 'https://careers.initrode.com/openings/platform-engineer']);
  assert.match(jobs[0].description, /Responsibilities/);
});

test('job lists and other kinds of application stay quiet', async (t) => {
  const pages = await Promise.all(['https://careers.initrode.com/openings', 'https://bank.example.com/cards/gold', 'https://bank.example.com/apply']
    .map((url) => ext.open(t, url)));
  await pages[2].getByRole('button', { name: 'Submit application' }).click();
  await pages[2].waitForURL(/received/);
  await pages[0].waitForTimeout(4000);
  for (const page of pages) assert.equal(await page.locator('#job-track-card').count(), 0, page.url());
  assert.deepEqual(await ext.stored(), []);
});

test('a job shown by both a careers page and its embedded form gets one card', async (t) => {
  const page = await ext.open(t, 'https://www.umbrella.com/careers/role?gh_jid=55');
  await page.waitForTimeout(4000);
  const counts = await Promise.all(page.frames().map((f) => f.locator('#job-track-card').count()));
  assert.equal(counts.length, 2);
  assert.equal(counts[0] + counts[1], 1);
});
