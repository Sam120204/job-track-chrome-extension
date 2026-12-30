// Runs on supported job sites: finds the job, shows the card, notices submissions.
(() => {
  const { identify, extract, countConfirmations, isConfirmationUrl, isSubmitLabel } = globalThis.JobExtract;
  const TICK = 1000;
  const MAX_TRIES = 25;
  const INTENT_TTL = 5 * 60 * 1000;

  const send = (msg) => chrome.runtime.sendMessage(msg);

  let href = location.href;
  let page = identify(href);
  let job = null; // the job on screen, once its content has settled
  let tries = 0;
  let lastRead = '';
  let staleDescription = ''; // the job shown before an in-page navigation
  let intent = null; // { at, job, key, baseline }: a submit click awaiting confirmation
  let busy = false;

  // --- Card -----------------------------------------------------------------

  let host = null;

  function closeCard() {
    host?.remove();
    host = null;
  }

  function showCard({ heading, title, detail, buttons, key, autoClose }) {
    closeCard();
    host = document.createElement('div');
    host.id = 'job-track-card';
    host.dataset.key = key || '';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; position: fixed !important; z-index: 2147483647 !important; right: 16px !important;
        ${window === top ? 'bottom' : 'top'}: 16px !important; color-scheme: light dark; }
      .card { box-sizing: border-box; width: 300px; padding: 14px; border-radius: 12px;
        font: 14px/1.4 system-ui, sans-serif; color: light-dark(#1c2430, #e8ebf0);
        background: light-dark(#fff, #1d232d); border: 1px solid light-dark(#d9dee6, #394353);
        box-shadow: 0 8px 28px rgb(0 0 0 / .22); }
      header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;
        font-size: 12px; font-weight: 600; color: light-dark(#0b6b52, #5fd3b0); }
      .title { font-weight: 600; overflow-wrap: anywhere; }
      .detail { font-size: 13px; color: light-dark(#5a6575, #a5afbf); white-space: pre-line; overflow-wrap: anywhere; }
      .row { display: flex; gap: 8px; margin-top: 12px; }
      button { font: inherit; cursor: pointer; border-radius: 8px; padding: 6px 12px; color: inherit;
        background: transparent; border: 1px solid light-dark(#c3cad5, #4a5568); }
      button.primary { background: #0b6b52; border-color: #0b6b52; color: #fff; }
      button.close { border: 0; padding: 0 4px; font-size: 18px; line-height: 1; }
      button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }`;
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text || '' });
    const card = el('div', 'card');
    card.setAttribute('role', 'status');
    const header = el('header', '');
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Dismiss');
    close.onclick = () => {
      closeCard();
      if (key) send({ type: 'dismiss', key });
    };
    header.append(el('span', '', heading), close);
    const row = el('div', 'row');
    for (const [i, [label, onClick]] of buttons.entries()) {
      const b = el('button', i === 0 ? 'primary' : '', label);
      b.onclick = async () => {
        try {
          await onClick();
        } catch (e) {
          row.replaceChildren(el('span', 'detail', `Job Track: ${e.message}. Reload the page and try again.`));
        }
      };
      row.append(b);
    }
    card.append(header, el('div', 'title', title), el('div', 'detail', detail), row);
    root.append(style, card);
    document.documentElement.append(host);
    if (autoClose) {
      const mine = host;
      setTimeout(() => host === mine && closeCard(), autoClose);
    }
  }

  const openTracker = ['Open tracker', () => send({ type: 'openDashboard' })];

  function describe(j) {
    return [j.company, j.location, j.salary].filter(Boolean).join(' · ');
  }

  function showResult({ job: saved, previous }, heading) {
    showCard({
      heading,
      title: saved.title,
      detail: describe(saved),
      autoClose: 12000,
      buttons: [openTracker, ['Undo', async () => {
        await send({ type: 'undo', id: saved.id, previous });
        closeCard();
      }]],
    });
  }

  async function trackNow(status, heading) {
    const fresh = extract();
    const draft = fresh?.key === job?.key ? fresh : job;
    const result = await send({ type: 'track', job: draft, status });
    if (result.error) throw new Error(result.error);
    showResult(result, heading);
  }

  function showJobCard({ tracked, sameCompany }) {
    const applied = ['Mark applied', () => trackNow('applied', '✓ Marked as applied')];
    if (tracked) {
      const when = tracked.appliedAt ? ` on ${new Date(`${tracked.appliedAt}T00:00`).toLocaleDateString()}` : '';
      showCard({
        heading: tracked.status === 'saved' ? 'Saved, not applied yet'
          : tracked.status === 'applied' ? `✓ You applied${when}` : `Status: ${tracked.status}`,
        title: tracked.title, detail: describe(tracked), key: job.key,
        buttons: tracked.status === 'saved' ? [applied, openTracker] : [openTracker],
      });
      return;
    }
    const others = sameCompany.length
      ? `\nYou already applied here: ${sameCompany.slice(0, 2).map((j) => j.title).join(', ')}` +
        (sameCompany.length > 2 ? ` and ${sameCompany.length - 2} more` : '')
      : '';
    showCard({
      heading: 'Track this job?', title: job.title, detail: describe(job) + others, key: job.key,
      buttons: [['Save', () => trackNow('saved', '✓ Saved for later')], applied],
    });
  }

  // --- Detection ------------------------------------------------------------

  async function detect() {
    if (job || tries >= MAX_TRIES || isConfirmationUrl(href)) return;
    tries++;
    const draft = extract();
    if (!draft) return;
    // Single-page sites change the URL before the content, so wait until two reads
    // agree and the description is not the previous job's.
    const read = JSON.stringify(draft);
    const settled = read === lastRead && (!staleDescription || draft.description !== staleDescription);
    lastRead = read;
    if (!settled && tries < MAX_TRIES) return;
    job = draft;
    const info = await send({ type: 'seen', job });
    if (info.show && job === draft && !host) showJobCard(info);
  }

  async function reportSubmission(draft, key) {
    intent = null;
    const result = await send({ type: 'submitted', job: draft, key });
    if (result.error) return;
    if (!result.job) {
      showCard({
        heading: 'Application sent',
        title: 'Which job was this?',
        detail: 'Job Track could not tell. Open the job posting and choose “Mark applied”.',
        buttons: [openTracker],
      });
    } else if (result.previous && result.previous.status !== 'saved') {
      // Reloaded confirmation page: nothing new to announce.
    } else {
      showResult(result, '✓ Application tracked');
    }
  }

  async function checkSubmission() {
    if (!intent) return;
    if (Date.now() - intent.at > INTENT_TTL) {
      intent = null;
      return;
    }
    const count = countConfirmations(document.body?.innerText || '');
    if (count > intent.baseline) {
      await reportSubmission(intent.job, intent.key);
    } else {
      intent.baseline = count;
    }
  }

  async function onNavigate() {
    href = location.href;
    const next = identify(href);
    if (next.key !== page.key) {
      staleDescription = job?.description || '';
      job = null;
      lastRead = '';
      tries = 0;
      if (host?.dataset.key) closeCard();
      // Moved on to another job without finishing the last application.
      if (intent && next.specific && intent.key && next.key !== intent.key) {
        intent = null;
        await send({ type: 'clearIntent' });
      }
    }
    page = next;
    if (isConfirmationUrl(href)) await reportSubmission(null, page.specific ? page.key : null);
  }

  // Capture phase, because sites may stop propagation. Record only that a submit
  // was tried: validation can still fail, so the page has to confirm it.
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !chrome.runtime?.id) return;
    const button = e.composedPath().find((n) => n instanceof Element && n.matches('button, input[type=submit], [role=button], a'));
    if (!button || !isSubmitLabel(button.innerText || button.value || button.getAttribute('aria-label'))) return;
    intent = {
      at: Date.now(), job, key: page.specific ? page.key : null,
      baseline: countConfirmations(document.body.innerText),
    };
    send({ type: 'intent', job }).catch(() => {});
  }, true);

  async function tick() {
    if (!chrome.runtime?.id) return clearInterval(timer); // extension was reloaded or removed
    if (busy) return;
    busy = true;
    try {
      if (location.href !== href) await onNavigate();
      await checkSubmission();
      await detect();
    } catch (e) {
      console.debug('[Job Track]', e);
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(tick, TICK);
  busy = true;
  (async () => {
    if (isConfirmationUrl(href)) {
      await reportSubmission(null, page.specific ? page.key : null);
      return;
    }
    const { intent: carried } = await send({ type: 'hello' });
    if (carried && !intent) {
      const sameJob = !page.specific || !carried.job || carried.job.key === page.key;
      if (sameJob) intent = { at: carried.at, job: carried.job, key: carried.job?.key || null, baseline: 0 };
    }
  })().catch((e) => console.debug('[Job Track]', e)).finally(() => {
    busy = false;
    tick();
  });
})();
