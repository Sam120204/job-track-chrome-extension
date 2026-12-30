// Loads the real extension in Chromium, with job sites served from fixtures.
import { after, before, beforeEach } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
export const root = fileURLToPath(new URL('..', import.meta.url));

const giveConsent = () => chrome.storage.local.set({ consent: '2026-01-01T00:00:00Z' });

export async function launch(pages, { profile = '', consent = true, ...options } = {}) {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`], ...options,
  });
  await context.route(/^https?:/, (route) => {
    const u = new URL(route.request().url());
    const body = pages[u.origin + u.pathname];
    const headers = { 'content-type': 'text/html; charset=utf-8' };
    // One strict site, to prove the card and extraction work under Trusted Types.
    if (u.hostname.endsWith('greenhouse.io')) headers['content-security-policy'] = "require-trusted-types-for 'script'; script-src 'none'; style-src 'none'";
    return route.fulfill({ status: body ? 200 : 404, headers, body: body || '' });
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  if (consent) await worker.evaluate(giveConsent);
  return { context, worker, ui: (path) => new URL(`ui/${path}`, worker.url()).href };
}

export const readJobs = (worker) => worker.evaluate(async () => Object.values((await chrome.storage.local.get({ jobs: {} })).jobs));
export const cardText = (page, text) => page.locator('#job-track-card').getByText(text).waitFor({ timeout: 10000 });
export const ld = (job) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', ...job })}</script>`;

// One browser for a test file, with empty storage before each test.
export function useExtension(pages) {
  const env = {
    stored: () => readJobs(env.worker),
    async open(t, url) {
      const page = await env.context.newPage();
      t.after(() => page.close());
      await page.goto(url);
      return page;
    },
  };
  before(async () => { Object.assign(env, await launch(pages)); });
  after(() => env.context?.close());
  beforeEach(async () => {
    await env.worker.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
    await env.worker.evaluate(giveConsent);
  });
  return env;
}
