const TRACK = ['saved', 'applied', 'interviewing', 'offer'];

export const label = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function showDay(day) {
  if (!day) return '';
  const date = new Date(`${day}T00:00`);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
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
