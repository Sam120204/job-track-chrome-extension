// Redraws the README's and the Chrome Web Store's images from made-up jobs: npm run screenshots
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { edit, localDay, record } from '../src/lib/jobs.js';
import { cardText, launch, ld } from './harness.js';

const out = process.argv[2] || fileURLToPath(new URL('../docs/screenshots', import.meta.url)); // the store's go in ../store beside it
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

async function shoot(name, url, ready, { width = 1280, height = 800, colorScheme = 'light', scale = 'device', omitBackground = false } = {}) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme });
  await page.goto(url);
  await ready(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({ path: `${out}/${name}.png`, scale, omitBackground });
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

  // The store wants exact pixel sizes: 1280 by 800, 440 by 280 for the tile, 128 for the icon.
  const store = { scale: 'css' };
  const image = (path) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;
  const icon = image(fileURLToPath(new URL('../icons/128.png', import.meta.url)));
  const draw = (html) => async (p) => { await p.setContent(html); await p.waitForFunction(() => [...document.images].every((i) => i.complete)); };
  const url = 'https://careers.example.com/staff-web-engineer';
  await shoot('../store/1-card', url, (p) => cardText(p, 'Track this job?'), store);
  await shoot('../store/2-popup', url, async (p) => {
    await cardText(p, 'Track this job?');
    await p.evaluate((src) => {
      document.querySelector('#job-track-card').remove();
      const popup = Object.assign(new Image(), { src });
      popup.style = 'position:fixed;top:8px;right:16px;width:400px;border:1px solid #d4d4d8;border-radius:8px;box-shadow:0 10px 15px -3px rgb(0 0 0 / .2)';
      document.body.append(popup);
      return popup.decode();
    }, image(`${out}/popup.png`));
  }, store);
  await shoot('../store/3-tracker', ui('dashboard.html'), rows, store);
  await shoot('../store/4-job', ui(`dashboard.html#${jobs[0].id}`), rows, store);
  await worker.evaluate(() => chrome.storage.local.set({ sheets: { id: 'x', url: 'https://docs.google.com/', syncedAt: new Date().toISOString(), error: '', deleted: [] } }));
  await shoot('../store/5-google-sheets', ui('dashboard.html'), async (p) => { await rows(p); await p.getByRole('button', { name: 'Settings' }).click(); }, store);
  await shoot('../store/promo-440x280', 'about:blank', draw(`<body style="margin:0;height:280px;display:grid;place-content:center;justify-items:center;background:#fafafa;color:#18181b;font:600 32px/40px system-ui">
    <img src="${icon}" width="96" height="96" alt=""><div style="margin-top:16px">Job Track</div><div style="font:400 18px/28px system-ui;color:#52525b">Every job you applied to, in one list</div>`),
  { ...store, width: 440, height: 280 });
  await shoot('../store/icon-128', 'about:blank', draw(`<body style="margin:16px;background:transparent"><img src="${icon}" width="96" height="96" style="display:block" alt="">`),
    { ...store, width: 128, height: 128, omitBackground: true });
} finally {
  await context.close();
}
