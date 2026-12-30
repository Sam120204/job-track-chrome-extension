// Redraws the README's screenshots from made-up jobs: npm run screenshots
import { fileURLToPath } from 'node:url';
import { edit, localDay, record } from '../src/lib/jobs.js';
import { cardText, launch, ld } from './harness.js';

const out = process.argv[2] || fileURLToPath(new URL('../docs/screenshots', import.meta.url));
const DESCRIPTION = `About the role
You will own the design system that every Northwind product is built on, from tokens to documentation.

What you'll do
• Build accessible components with designers and product engineers
• Set the standards for performance and testing
• Review contributions from eight product teams

Qualifications
• 5+ years of experience building for the web
• Deep knowledge of HTML, CSS and accessibility`;

const day = (ago) => new Date(Date.now() - ago * 86400000);
const jobs = [
  ['Senior Frontend Engineer', 'Northwind', 'Berlin, Germany', 'EUR 85,000 – 105,000 / year', ['applied', 9], ['interviewing', 2]],
  ['Product Engineer', 'Lumen Labs', 'Remote', '', ['saved', 1]],
  ['Full Stack Developer', 'Harbor Health', 'New York, NY', '', ['applied', 3]],
  ['Design Engineer', 'Paperplane', 'Remote', '', ['applied', 8]],
  ['Software Engineer, Platform', 'Contoso', 'Seattle, WA', '', ['saved', 12], ['applied', 11], ['interviewing', 6], ['offer', 1]],
  ['Web Developer', 'Fabrikam', 'London, UK', '', ['applied', 5]],
  ['UI Engineer', 'Tailspin Media', 'Austin, TX', '', ['applied', 16], ['rejected', 4]],
  ['Frontend Developer', 'Wide World Importers', 'Toronto, Canada', '', ['saved', 6]],
].map(([title, company, location, salary, [status, ago], ...later], i) => {
  const draft = { key: `demo:${i}`, site: 'demo', url: 'https://jobs.example.com/', title, company, location, salary, employmentType: 'full time', description: DESCRIPTION };
  return later.reduce((job, [s, at]) => edit(job, { status: s }, day(at)), record(null, draft, status, day(ago)));
});
Object.assign(jobs[0], { notes: 'Technical interview with Priya on Thursday. Prepare the accessibility audit story.', contact: 'Priya, engineering manager', resume: 'Frontend v3', followUpAt: localDay(new Date(), 5) });

const posting = `${ld({ title: 'Staff Web Engineer', hiringOrganization: 'Northwind', jobLocation: { address: { addressLocality: 'Berlin', addressCountry: 'Germany' } }, description: DESCRIPTION })}
  <style>body{margin:0;font:16px/26px system-ui;color:#27272a}header{padding:16px 64px;border-bottom:1px solid #e4e4e7;font-weight:600}
  main{max-width:640px;padding:40px 64px;white-space:pre-line}h1{margin:0;font-size:30px;line-height:36px}</style>
  <header>Northwind careers</header><main><h1>Staff Web Engineer</h1>Berlin, Germany\n\n${DESCRIPTION}</main>`;

const { context, worker, ui } = await launch({ 'https://careers.example.com/staff-web-engineer': posting },
  { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light' });
await worker.evaluate((all) => chrome.storage.local.set({ jobs: all }), Object.fromEntries(jobs.map((j) => [j.id, j])));

async function shoot(name, url, ready, { width = 1280, height = 800, colorScheme = 'light' } = {}) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme });
  await page.goto(url);
  await ready(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
}
const rows = (page) => page.locator('#rows li').first().waitFor();

try {
  await shoot('card', 'https://careers.example.com/staff-web-engineer', (p) => cardText(p, 'Track this job?'), { width: 1080, height: 640 });
  await shoot('tracker', ui('dashboard.html'), rows, { height: 640 });
  await shoot('tracker-dark', ui('dashboard.html'), rows, { height: 640, colorScheme: 'dark' });
  await shoot('job', ui(`dashboard.html#${jobs[0].id}`), rows);
  // Playwright cannot open the real popup, so load it at its size as if a posting were in the active tab.
  await context.addInitScript((draft) => { if (chrome.scripting) chrome.scripting.executeScript = async () => [{ result: { job: draft, sure: true } }]; },
    { key: 'demo:new', site: 'demo', url: 'https://careers.example.com/staff-web-engineer', title: 'Staff Web Engineer', company: 'Northwind' });
  await shoot('popup', ui('popup.html'), async (p) => { await rows(p); await p.getByLabel('Job title').waitFor(); }, { width: 400, height: 600 });
} finally {
  await context.close();
}
