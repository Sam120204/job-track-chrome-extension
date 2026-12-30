// Classic script (not a module): content scripts cannot use static imports.
// Exposes globalThis.JobExtract. Must stay safe to inject twice into one page.
(() => {
  const MAX_DESCRIPTION = 30000;

  // --- Identity: which job is this URL about? ------------------------------

  const TRACKING_PARAM = /^(utm_|gh_src$|ref$|refid$|source$|src$|trk|lever-|gclid$|fbclid$)/i;

  function slug(s) {
    return decodeURIComponent(s || '').replace(/[-_+]+/g, ' ').trim();
  }

  // Returns { site, key, url, specific, company }.
  // `key` is the dedupe key, and must be the same on a job's listing, form and
  // confirmation pages. `specific` means the URL itself names one job.
  function identify(href) {
    const u = new URL(href);
    const host = u.hostname;
    const path = u.pathname;
    const q = u.searchParams;
    const found = (site, id, url, company = '') => ({
      site, key: `${site}:${id}`.toLowerCase(), url, specific: true, company,
    });
    let m;

    if (host.endsWith('linkedin.com')) {
      const id = path.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1] ||
        (path.startsWith('/jobs') && q.get('currentJobId'));
      if (id) return found('linkedin', id, `https://www.linkedin.com/jobs/view/${id}/`);
    } else if (host.endsWith('indeed.com')) {
      const id = q.get('vjk') || q.get('jk');
      if (id) {
        const base = host.startsWith('smartapply') ? 'https://www.indeed.com' : u.origin;
        return found('indeed', id, `${base}/viewjob?jk=${encodeURIComponent(id)}`);
      }
    } else if (host.endsWith('greenhouse.io')) {
      const id = path.match(/\/jobs\/(\d+)/)?.[1] || q.get('token') || q.get('gh_jid');
      const board = q.get('for') || (path.startsWith('/embed') ? '' : path.split('/')[1]);
      if (id) {
        const url = board ? `https://boards.greenhouse.io/${board}/jobs/${id}` : href;
        return found('greenhouse', id, url, slug(board));
      }
    } else if ((m = host.match(/^jobs\.(?:eu\.)?lever\.co$/) && path.match(/^\/([^/]+)\/([0-9a-f-]{36})/i))) {
      return found('lever', m[2], `${u.origin}/${m[1]}/${m[2]}`, slug(m[1]));
    } else if (host === 'jobs.ashbyhq.com' && (m = path.match(/^\/([^/]+)\/([0-9a-f-]{36})/i))) {
      return found('ashby', m[2], `${u.origin}/${m[1]}/${m[2]}`, slug(m[1]));
    } else if (/\.myworkday(jobs|site)\.com$/.test(host) && (m = path.match(/^(.*\/(?:job|details)\/.+?)(?:\/apply(?:\/.*)?)?\/?$/))) {
      // The same posting is reachable with and without a locale or location segment.
      const last = m[1].split('/').pop();
      const tenant = host.endsWith('myworkdayjobs.com') ? host.split('.')[0]
        : path.match(/\/recruiting\/([^/]+)/)?.[1] || '';
      return found('workday', `${tenant}/${last}`, u.origin + m[1], slug(tenant));
    } else if (host === 'jobs.smartrecruiters.com' && (m = path.match(/^\/(?:oneclick-ui\/company\/)?([^/]+)\/(?:publication\/)?(\d+|[0-9a-f-]{36})/i))) {
      return found('smartrecruiters', m[2], u.origin + path, slug(m[1]));
    } else if (host === 'apply.workable.com' && (m = path.match(/^\/([^/]+)\/j\/([^/]+)/))) {
      return found('workable', m[2], `${u.origin}/${m[1]}/j/${m[2]}/`, slug(m[1]));
    }

    for (const p of [...q.keys()]) if (TRACKING_PARAM.test(p)) q.delete(p);
    u.hash = '';
    const url = u.href.replace(/\/$/, '');
    return { site: host.replace(/^www\./, ''), key: `url:${url}`, url, specific: false, company: '' };
  }

  // --- Content --------------------------------------------------------------

  function clean(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  }

  function cleanBlock(s) {
    return (s || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_DESCRIPTION);
  }

  function htmlToText(html) {
    let text = String(html || '');
    // Some sites entity-escape the HTML inside JSON-LD, so a second pass may be needed.
    for (let i = 0; i < 2 && /<[a-z][^>]*>|&[a-z#0-9]+;/i.test(text); i++) {
      const spaced = text.replace(/<li[^>]*>/gi, '\n• ')
        .replace(/<br[^>]*>|<\/(p|div|ul|ol|h\d)>/gi, '\n');
      text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent;
    }
    return cleanBlock(text);
  }

  function list(x) {
    return x == null ? [] : Array.isArray(x) ? x : [x];
  }

  function formatSalary(base) {
    if (!base) return '';
    const v = typeof base === 'object' ? base.value ?? base : base;
    const range = typeof v === 'object' ? [v.minValue, v.maxValue ?? v.value] : [v];
    const nums = [...new Set(range.map(Number).filter((n) => n > 0))].map((n) => n.toLocaleString('en-US'));
    if (!nums.length) return '';
    const unit = v.unitText ? ` / ${String(v.unitText).toLowerCase()}` : '';
    return clean(`${base.currency || v.currency || ''} ${nums.join(' – ')}${unit}`);
  }

  function salaryFromText(text) {
    const amount = '[$£€]\\s?\\d[\\d,.]*\\s?[kK]?';
    const m = (text || '').match(new RegExp(
      `${amount}\\s*(?:-|–|—|to)\\s*[$£€]?\\s?\\d[\\d,.]*\\s?[kK]?(?:\\s*(?:/|per|an?)\\s*(?:year|yr|hour|hr|month))?`));
    return m ? clean(m[0]).replace(/[.,]$/, '') : '';
  }

  function fromJsonLd(doc) {
    const postings = [];
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      if (list(node['@type']).includes('JobPosting')) postings.push(node);
      visit(node['@graph']);
    };
    for (const el of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(el.textContent)); } catch { /* malformed on the site's side */ }
    }
    // Several postings means a search-results page, not a job.
    if (postings.length !== 1) return null;
    const p = postings[0];
    const org = p.hiringOrganization;
    const places = list(p.jobLocation).map((l) => {
      const a = l?.address;
      if (!a || typeof a === 'string') return clean(a || l?.name);
      const country = typeof a.addressCountry === 'object' ? a.addressCountry?.name : a.addressCountry;
      return [a.addressLocality, a.addressRegion, country].map(clean).filter(Boolean).join(', ');
    });
    if (p.jobLocationType === 'TELECOMMUTE') places.unshift('Remote');
    return {
      title: htmlToText(p.title || p.name),
      company: clean(typeof org === 'string' ? org : org?.name),
      location: [...new Set(places.filter(Boolean))].slice(0, 4).join('; '),
      salary: formatSalary(p.baseSalary),
      employmentType: list(p.employmentType).join(', ').replace(/_/g, ' ').toLowerCase(),
      description: htmlToText(p.description),
    };
  }

  // CSS fallbacks, first match wins. These break when a site is redesigned.
  const SELECTORS = {
    linkedin: {
      title: '.job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title, .top-card-layout__title',
      company: '.job-details-jobs-unified-top-card__company-name, .jobs-unified-top-card__company-name, .topcard__org-name-link',
      location: '.job-details-jobs-unified-top-card__primary-description-container, .jobs-unified-top-card__bullet, .topcard__flavor--bullet',
      description: '#job-details, .jobs-description__content, .show-more-less-html__markup',
    },
    indeed: {
      title: '[data-testid="jobsearch-JobInfoHeader-title"], .jobsearch-JobInfoHeader-title',
      company: '[data-testid="inlineHeader-companyName"], [data-company-name="true"]',
      location: '[data-testid="inlineHeader-companyLocation"], [data-testid="job-location"]',
      salary: '#salaryInfoAndJobType',
      description: '#jobDescriptionText',
    },
    greenhouse: {
      title: '.job__title h1, .app-title',
      company: '.company-name',
      location: '.job__location, #header .location',
      description: '.job__description, #content',
    },
    lever: {
      title: '.posting-headline h2',
      location: '.posting-categories .location',
      employmentType: '.posting-categories .commitment',
      description: '[data-qa="job-description"]',
    },
    ashby: { title: 'h1.ashby-job-posting-heading, h1', description: '[role="tabpanel"]' },
    workday: {
      title: '[data-automation-id="jobPostingHeader"]',
      location: '[data-automation-id="locations"] dd',
      employmentType: '[data-automation-id="time"] dd',
      description: '[data-automation-id="jobPostingDescription"]',
    },
    smartrecruiters: { title: 'h1.job-title', location: '.job-details [itemprop="address"], spl-job-location', description: '.job-sections' },
    workable: { title: '[data-ui="job-title"]', location: '[data-ui="job-location"]', description: '[data-ui="job-description"]' },
  };

  function fromSelectors(doc, site) {
    const out = {};
    for (const [field, selector] of Object.entries(SELECTORS[site] || {})) {
      const text = doc.querySelector(selector)?.innerText;
      out[field] = field === 'description' ? cleanBlock(text) : clean(text);
    }
    if (site === 'indeed') out.title = out.title?.replace(/\s*- job post$/i, '');
    if (site === 'linkedin') {
      // "Berlin, Germany · 2 weeks ago · 80 applicants"
      out.location = out.location?.split('·')[0].trim();
      // LinkedIn often ships generated class names, so fall back to stable text.
      const parts = doc.title.replace(/^\(\d+\+?\)\s*/, '').split(' | ');
      if (location.pathname.startsWith('/jobs/view/') && parts.length >= 3 && parts.at(-1) === 'LinkedIn') {
        out.title ||= clean(parts[0]);
        out.company ||= clean(parts[1]);
      }
      if (!out.description) {
        const heading = [...doc.querySelectorAll('h2')].find((h) => /^about the job$/i.test(clean(h.innerText)));
        let box = heading?.parentElement;
        for (let i = 0; box && i < 4 && box.innerText.length < 200; i++) box = box.parentElement;
        out.description = cleanBlock(box?.innerText).replace(/^about the job\s*/i, '');
      }
    }
    return out;
  }

  // Last resort for pages the user explicitly asks to track from the popup.
  function fromMeta(doc) {
    const meta = (n) => clean(doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content);
    return {
      title: clean(doc.querySelector('h1')?.innerText) || meta('og:title') || clean(doc.title),
      company: meta('og:site_name'),
      description: cleanBlock((doc.querySelector('main, article') || doc.body).innerText),
    };
  }

  // Returns a job draft, or null when the page is not clearly about one job.
  // `lenient` accepts any page, guessing from its headings.
  function extract({ lenient = false } = {}) {
    const id = identify(location.href);
    const ld = fromJsonLd(document);
    const dom = id.specific ? fromSelectors(document, id.site) : {};
    // LinkedIn and Indeed swap jobs in place, leaving any JSON-LD stale.
    const sources = ['linkedin', 'indeed'].includes(id.site) ? [dom, ld] : [ld, dom];
    if (lenient) sources.push(fromMeta(document));
    const pick = (field) => sources.map((s) => s?.[field]).find(Boolean) || '';

    const title = pick('title');
    if (!title) return null;
    const description = pick('description');
    return {
      key: id.key,
      site: id.site,
      url: id.url,
      title: title.slice(0, 300),
      company: (sources.slice(0, 2).map((s) => s?.company).find(Boolean) || id.company || pick('company')).slice(0, 200),
      location: pick('location').slice(0, 300),
      salary: (pick('salary') || salaryFromText(description)).slice(0, 200),
      employmentType: pick('employmentType').slice(0, 100),
      description,
    };
  }

  // --- Submission signals ---------------------------------------------------

  const CONFIRMATION_TEXT = new RegExp([
    'application (?:has been |was |is )?(?:successfully )?(?:submitted|sent|received)',
    'thank(?:s| you)(?: so much| very much)? for (?:applying|your application|submitting your application)',
    '(?:submitted|received) your application',
  ].join('|'), 'gi');

  function countConfirmations(text) {
    return (text.match(CONFIRMATION_TEXT) || []).length;
  }

  function isConfirmationUrl(href) {
    const { hostname, pathname } = new URL(href);
    return (hostname.endsWith('greenhouse.io') && /\/confirmation\/?$/.test(pathname)) ||
      (hostname.endsWith('lever.co') && /\/thanks\/?$/.test(pathname)) ||
      (hostname.endsWith('indeed.com') && /\/post-apply\/?$/.test(pathname));
  }

  function isSubmitLabel(label) {
    return /^(?:submit|send)(?: (?:my|your|the|this))?(?: job)?(?: application)?$/i.test(clean(label));
  }

  globalThis.JobExtract = {
    identify, extract, formatSalary, salaryFromText, countConfirmations, isConfirmationUrl, isSubmitLabel,
  };
})();
