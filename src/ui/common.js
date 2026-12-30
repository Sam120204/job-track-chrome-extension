import { isFollowUpDue, localDay } from '../lib/jobs.js';

const TRACK = ['saved', 'applied', 'interviewing', 'offer'];

export const label = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function showDay(day) {
  if (!day) return '';
  const date = new Date(`${day}T00:00`);
  const near = Math.abs(date - Date.now()) < 180 * 86400000; // the year is obvious
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: near ? undefined : 'numeric' });
}

export function el(tag, className = '', ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

// Four steps from saved to offer, filled up to where the job is now.
// content.js draws the same thing on the card.
export function stage(status) {
  const steps = el('span', 'steps', ...TRACK.map((_, i) => el('i', i <= TRACK.indexOf(status) ? 'on' : '')));
  steps.ariaHidden = 'true';
  return el('span', 'stage', steps, label(status));
}

export function monogram(job) {
  const tile = el('span', 'monogram', [...(job.company || job.title || '?').trim()][0]?.toUpperCase() || '?');
  tile.ariaHidden = 'true';
  return tile;
}

// One job in the popup's or the tracker's list. ui.css drops the less urgent
// date where there is only room for one.
export function jobRow(job, onOpen) {
  const due = isFollowUpDue(job);
  const active = ['applied', 'interviewing'].includes(job.status);
  const button = el('button', due ? 'job is-due' : 'job',
    monogram(job),
    el('span', 'who',
      el('strong', 'truncate', job.title || 'Untitled'),
      el('span', 'truncate muted', [job.company, job.location].filter(Boolean).join(' · '))),
    stage(job.status),
    el('span', 'when dates muted', job.appliedAt ? `Applied ${showDay(job.appliedAt)}` : `Saved ${showDay(localDay(new Date(job.savedAt)))}`),
    el('span', due ? 'next dates due' : 'next dates muted', active && job.followUpAt ? `Follow up ${showDay(job.followUpAt)}` : ''));
  button.dataset.id = job.id;
  button.onclick = onOpen;
  return el('li', '', button);
}
