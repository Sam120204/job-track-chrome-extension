import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/lib/extract.js';
import * as jobs from '../src/lib/jobs.js';

const { identify, isConfirmationUrl, isSubmitLabel, countConfirmations, formatSalary, salaryFromText } = globalThis.JobExtract;
const UUID = '1b2c3d4e-1111-2222-3333-444455556666';

test('one job has one key across its listing, form and confirmation URLs', () => {
  const groups = {
    'linkedin:42': ['https://www.linkedin.com/jobs/view/42/', 'https://www.linkedin.com/jobs/view/dev-at-acme-42?trk=x',
      'https://www.linkedin.com/jobs/search/?currentJobId=42&keywords=dev'],
    'indeed:abc': ['https://www.indeed.com/viewjob?jk=abc&from=x', 'https://uk.indeed.com/jobs?q=dev&vjk=abc'],
    'greenhouse:7': ['https://boards.greenhouse.io/acme/jobs/7?gh_src=1', 'https://job-boards.greenhouse.io/acme/jobs/7/confirmation',
      'https://boards.greenhouse.io/embed/job_app?for=acme&token=7'],
    [`lever:${UUID}`]: [`https://jobs.lever.co/acme/${UUID}`, `https://jobs.lever.co/acme/${UUID}/apply`, `https://jobs.lever.co/acme/${UUID}/thanks`],
    [`ashby:${UUID}`]: [`https://jobs.ashbyhq.com/acme/${UUID}`, `https://jobs.ashbyhq.com/acme/${UUID}/application`],
    'workday:acme/dev_r1': ['https://acme.wd1.myworkdayjobs.com/en-US/Careers/job/NYC/Dev_R1',
      'https://acme.wd1.myworkdayjobs.com/Careers/job/Dev_R1/apply/applyManually'],
    'greenhouse:55': ['https://www.acme.com/careers/role?gh_jid=55', 'https://boards.greenhouse.io/embed/job_app?for=acme&token=55'],
    'icims:careers-acme/12': ['https://careers-acme.icims.com/jobs/12/dev/job?mode=view', 'https://careers-acme.icims.com/jobs/12/dev/login'],
    'teamtailor:acme/12': ['https://acme.teamtailor.com/jobs/12-dev', 'https://acme.teamtailor.com/jobs/12-dev/applications/new'],
    'breezy:acme/ab12': ['https://acme.breezy.hr/p/ab12-dev', 'https://acme.breezy.hr/p/ab12-dev/apply'],
    'jobvite:oabc': ['https://jobs.jobvite.com/acme/job/oABC', 'https://jobs.jobvite.com/acme/job/oABC/apply'],
    'oracle:12': ['https://x.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/12', 'https://x.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/12/apply/email'],
    'url:https://acme.com/jobs/dev': ['https://acme.com/jobs/dev/', 'https://acme.com/jobs/dev/apply', 'https://acme.com/jobs/dev/thank-you?utm_source=x'],
  };
  for (const [key, urls] of Object.entries(groups)) {
    for (const url of urls) assert.equal(identify(url).key, key, url);
  }
});

test('unknown sites are keyed by URL without tracking parameters', () => {
  const id = identify('https://careers.acme.com/dev/?id=3&utm_source=x#top');
  assert.equal(id.key, 'url:https://careers.acme.com/dev/?id=3');
  assert.equal(id.specific, false);
  assert.equal(identify('https://www.linkedin.com/feed/').specific, false);
});

test('only a route survives in the hash, and only a posting loses its form step', () => {
  assert.equal(identify('https://acme.com/careers#/job/3').key, 'url:https://acme.com/careers#/job/3');
  assert.equal(identify('https://acme.com/jobs/apply?id=3').key, 'url:https://acme.com/jobs/apply?id=3');
});

test('submission signals', () => {
  for (const l of ['Submit application', 'Submit', 'Submit your application', 'Send application', 'Complete application']) assert.ok(isSubmitLabel(l), l);
  for (const l of ['Apply', 'Easy Apply', 'Submit feedback', 'Next', '']) assert.ok(!isSubmitLabel(l), l);
  for (const t of ['Your application was sent to Acme', 'Thank you for applying!', 'Application submitted', 'We have received your application']) {
    assert.equal(countConfirmations(t), 1, t);
  }
  assert.equal(countConfirmations('Submit your application by Friday'), 0);
  assert.ok(isConfirmationUrl(`https://jobs.lever.co/acme/${UUID}/thanks`));
  assert.ok(!isConfirmationUrl(`https://jobs.lever.co/acme/${UUID}`));
});

test('salary', () => {
  assert.equal(formatSalary({ currency: 'USD', value: { minValue: 100000, maxValue: 120000, unitText: 'YEAR' } }), 'USD 100,000 – 120,000 / year');
  assert.equal(formatSalary(undefined), '');
  assert.equal(salaryFromText('Pay: $120,000 - $150,000 per year, plus equity'), '$120,000 - $150,000 per year');
  assert.equal(salaryFromText('We raised $40M'), '');
});

const draft = { key: 'k:1', site: 's', url: 'https://x.test/1', title: 'Dev', company: 'Acme', description: 'Text' };
const now = new Date(2026, 0, 30, 23, 30);

test('applying stamps the local date and a follow-up a week later', () => {
  const job = jobs.record(null, draft, 'applied', now);
  assert.equal(job.appliedAt, '2026-01-30');
  assert.equal(job.followUpAt, '2026-02-06');
  assert.ok(!jobs.isFollowUpDue(job, '2026-02-05'));
  assert.ok(jobs.isFollowUpDue(job, '2026-02-06'));
  assert.ok(!jobs.isFollowUpDue({ ...job, status: 'rejected' }, '2026-02-06'));
});

test('tracking again keeps edits and later progress', () => {
  let job = jobs.record(null, draft, 'saved', now);
  job = jobs.edit(job, { title: 'My title', status: 'interviewing', id: 'hacked' }, now);
  const again = jobs.record(job, { ...draft, location: 'Berlin' }, 'applied', now);
  assert.equal(again.title, 'My title');
  assert.equal(again.location, 'Berlin');
  assert.equal(again.status, 'interviewing');
  assert.equal(again.id, job.id);
});

test('mergeDrafts keeps the fuller description', () => {
  const m = jobs.mergeDrafts({ ...draft, description: 'stub' }, { ...draft, title: 'Old', location: 'NYC', description: 'long text' });
  assert.deepEqual([m.title, m.location, m.description], ['Dev', 'NYC', 'long text']);
});

test('CSV escapes quotes and defuses formulas', () => {
  const csv = jobs.toCsv([{ title: '=HYPERLINK("x")', company: 'A, "B"' }]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")","A, ""B"""`));
});

test('backups are validated', () => {
  assert.throws(() => jobs.parseBackup('{}'));
  const [job] = jobs.parseBackup(JSON.stringify({ jobs: [{ key: 'k', title: 'T', url: 'javascript:alert(1)', status: 'nope' }, null] }));
  assert.equal(job.url, '');
  assert.equal(job.status, 'saved');
});

test('company comparison ignores legal suffixes', () => {
  assert.ok(jobs.sameCompany('Acme, Inc.', 'acme'));
  assert.ok(!jobs.sameCompany('', ''));
});
