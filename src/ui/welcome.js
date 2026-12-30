// First run. No page is read until `consent` is in storage: see content.js.
const $ = (id) => document.getElementById(id);

function finish(title, text) {
  $('ask').hidden = true;
  $('done').hidden = false;
  $('doneTitle').textContent = title;
  $('doneText').textContent = text;
  $('doneTitle').focus();
}
const on = () => finish('Job Track is on', 'Open any job posting, and a card will offer to save it. Your list is always behind the Job Track icon in the toolbar.');

$('agree').onclick = async () => {
  try {
    await chrome.storage.local.set({ consent: new Date().toISOString() });
    on();
  } catch (e) {
    $('error').textContent = `Could not turn on: ${e.message}`;
  }
};
$('decline').onclick = () => finish('Job Track is off', 'It will not read any page. To turn it on later, click the Job Track icon in the toolbar.');
$('tracker').onclick = () => chrome.runtime.sendMessage({ type: 'openDashboard' });

if ((await chrome.storage.local.get('consent')).consent) on();
