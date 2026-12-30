// Runs on every https page, once the user has agreed to it on welcome.html: finds the job, shows the card, notices submissions.
(() => {
  const { identify, extract, countConfirmations, isConfirmationUrl, isSubmitButton, isJobUrl } = globalThis.JobExtract;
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
  let timer = null; // set once running

  // --- Card -----------------------------------------------------------------

  let host = null;

  function closeCard() {
    host?.remove();
    host = null;
  }

  const CARD_CSS = `
    :host { all: initial; position: fixed !important; z-index: 2147483647 !important; right: 16px !important;
      ${window === top ? 'bottom' : 'top'}: 16px !important; color-scheme: light dark;
      --text: light-dark(#18181b, #f4f4f5); --muted: light-dark(#52525b, #a1a1aa); --panel: light-dark(#fff, #18181b);
      --hover: light-dark(#f4f4f5, #27272a); --line: light-dark(#e4e4e7, #3f3f46); --field: light-dark(#d4d4d8, #3f3f46);
      --track: light-dark(#d4d4d8, #3f3f46); --accent: light-dark(#047857, #34d399); }
    * { box-sizing: border-box; margin: 0; }
    .card { width: min(320px, calc(100vw - 32px)); border-radius: 12px; font: 14px/20px system-ui, sans-serif; text-align: left;
      color: var(--text); background: var(--panel); border: 1px solid var(--line);
      box-shadow: 0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1); }
    header { display: flex; justify-content: space-between; align-items: center; padding: 6px 6px 6px 16px; font-weight: 500; }
    .body { padding: 4px 16px 16px; }
    .job { display: flex; gap: 12px; align-items: center; }
    .job > div { min-width: 0; }
    .monogram { flex: none; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 6px;
      font-weight: 600; color: var(--muted); background: var(--hover); border: 1px solid var(--line); }
    .title { font-weight: 600; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
    .detail { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .note { margin-top: 8px; text-wrap: pretty; }
    .steps { display: flex; gap: 3px; margin-top: 10px; }
    .steps i { flex: 1; height: 4px; border-radius: 1px; background: var(--track); }
    .steps i.on { background: var(--accent); }
    .row { display: flex; gap: 8px; margin-top: 16px; }
    button { font: inherit; font-weight: 500; cursor: pointer; min-height: 36px; padding: 7px 14px; border-radius: 8px;
      color: var(--text); background: var(--panel); border: 1px solid var(--field); }
    button:hover { background: var(--hover); }
    button.primary { background: #047857; border-color: #047857; color: #fff; }
    button.primary:hover { background: #065f46; }
    button.close { width: 32px; min-height: 32px; padding: 0; border: 0; display: grid; place-items: center; color: var(--muted); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`;

  const TRACK = ['saved', 'applied', 'interviewing', 'offer'];

  // buttons: [label, onClick][]; the first is the main action.
  function showCard({ heading, title, company, detail, note, status, buttons, key, autoClose }) {
    closeCard();
    host = document.createElement('div');
    host.id = 'job-track-card';
    host.dataset.key = key || '';
    const root = host.attachShadow({ mode: 'open' });
    const el = (tag, cls, ...children) => {
      const node = document.createElement(tag);
      node.className = cls;
      node.append(...children);
      return node;
    };

    const dismiss = () => {
      closeCard();
      if (key) send({ type: 'dismiss', key });
    };
    const close = el('button', 'close');
    // Built node by node: sites that enforce Trusted Types can reject innerHTML.
    const svg = (tag, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      return node;
    };
    const icon = svg('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.append(svg('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round' }));
    close.append(icon);
    close.setAttribute('aria-label', 'Dismiss');
    close.onclick = dismiss;

    const error = el('p', 'note');
    error.setAttribute('role', 'alert');
    const row = el('div', 'row', ...buttons.map(([label, onClick], i) => {
      const b = el('button', i === 0 ? 'primary' : '', label);
      b.onclick = async () => {
        try {
          await onClick();
        } catch (e) {
          error.textContent = `Not saved: ${e.message}. Reload the page and try again.`;
        }
      };
      return b;
    }));

    const tile = el('span', 'monogram', [...(company || title).trim()][0]?.toUpperCase() || '?');
    tile.setAttribute('aria-hidden', 'true');
    const text = el('div', '', el('div', 'job', tile, el('div', '', el('p', 'title', title), el('p', 'detail', detail))));
    if (note) text.append(el('p', 'note', note));
    text.setAttribute('role', 'status');
    const body = el('div', 'body', text);
    if (status) {
      const steps = el('div', 'steps', ...TRACK.map((_, i) => el('i', i <= TRACK.indexOf(status) ? 'on' : '')));
      steps.setAttribute('aria-hidden', 'true'); // the heading says it in words
      body.append(steps);
    }
    body.append(error, row);

    const card = el('section', 'card', el('header', '', el('span', '', heading), close), body);
    card.setAttribute('aria-label', 'Job Track');
    card.onkeydown = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      dismiss();
    };
    root.append(el('style', '', CARD_CSS), card);
    document.documentElement.append(host);
    if (autoClose) {
      const mine = host;
      setTimeout(() => host === mine && closeCard(), autoClose);
    }
  }

  const openTracker = (id) => ['Open tracker', () => send({ type: 'openDashboard', id })];

  function describe(j) {
    return [j.company, j.location, j.salary].filter(Boolean).join(' · ');
  }

  function showResult({ job: saved, previous }, heading) {
    showCard({
      heading,
      title: saved.title,
      company: saved.company,
      detail: describe(saved),
      status: saved.status,
      autoClose: 12000,
      buttons: [openTracker(saved.id), ['Undo', async () => {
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
    const applied = ['Mark applied', () => trackNow('applied', 'Marked as applied')];
    if (tracked) {
      const when = tracked.appliedAt ? ` on ${new Date(`${tracked.appliedAt}T00:00`).toLocaleDateString()}` : '';
      showCard({
        heading: tracked.status === 'saved' ? 'Saved, not applied yet'
          : tracked.status === 'applied' ? `You applied${when}` : `Status: ${tracked.status}`,
        title: tracked.title, company: tracked.company, detail: describe(tracked), status: tracked.status, key: job.key,
        buttons: tracked.status === 'saved' ? [applied, openTracker(tracked.id)] : [openTracker(tracked.id)],
      });
      return;
    }
    const others = sameCompany.length
      ? `You already applied here: ${sameCompany.slice(0, 2).map((j) => j.title).join(', ')}` +
        (sameCompany.length > 2 ? ` and ${sameCompany.length - 2} more` : '')
      : '';
    showCard({
      heading: 'Track this job?', title: job.title, company: job.company, detail: describe(job), note: others, key: job.key,
      buttons: [['Save', () => trackNow('saved', 'Saved for later')], applied],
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
    // Still the previous job's text, on a URL that names no job: a leftover, not a posting.
    if (!settled && staleDescription && !page.specific) return;
    job = draft;
    const info = await send({ type: 'seen', job });
    if (info.show && job === draft && !host) showJobCard(info);
  }

  async function reportSubmission(draft, key) {
    intent = null;
    const result = await send({ type: 'submitted', job: draft, key });
    if (result.error) return;
    if (!result.job) {
      if (!isJobUrl(href)) return; // some other kind of application
      showCard({
        heading: 'Application sent',
        title: 'Which job was this?',
        detail: 'Job Track could not tell. Open the job posting and choose “Mark applied”.',
        buttons: [openTracker()],
      });
    } else if (result.previous && result.previous.status !== 'saved') {
      // Reloaded confirmation page: nothing new to announce.
    } else {
      showResult(result, 'Application tracked');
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
    if (!timer || !e.isTrusted || !chrome.runtime?.id) return;
    const button = e.composedPath().find((n) => n instanceof Element && n.matches('button, input[type=submit], [role=button], a'));
    if (!button || !isSubmitButton(button)) return;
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

  async function start() {
    if (timer) return;
    timer = setInterval(tick, TICK);
    busy = true;
    try {
      await resume();
    } catch (e) {
      console.debug('[Job Track]', e);
    }
    busy = false;
    tick();
  }

  // Pick up a submission that began on the previous page.
  async function resume() {
    if (isConfirmationUrl(href)) {
      await reportSubmission(null, page.specific ? page.key : null);
      return;
    }
    const { intent: carried } = await send({ type: 'hello', since: performance.timeOrigin });
    if (carried && !intent) {
      const sameJob = !page.specific || !carried.job || carried.job.key === page.key;
      if (sameJob) intent = { at: carried.at, job: carried.job, key: carried.job?.key || null, baseline: 0 };
    }
  }

  // Read nothing until the user has agreed. Tabs already open start as soon as they do.
  const onConsent = ({ consent }) => {
    if (!consent?.newValue) return;
    chrome.storage.local.onChanged.removeListener(onConsent);
    start();
  };
  chrome.storage.local.onChanged.addListener(onConsent);
  (async () => {
    if ((await chrome.storage.local.get('consent')).consent) {
      chrome.storage.local.onChanged.removeListener(onConsent);
      start();
    }
  })();
})();
