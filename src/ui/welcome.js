// First run. No page is read until `consent` is in storage: see content.js.
import { askGoogle } from './common.js';

const $ = (id) => document.getElementById(id);

function finish(text) {
  $('ask').hidden = true;
  $('done').hidden = false;
  $('doneText').textContent = text;
  $('doneTitle').focus();
}
const SHEET = 'Open any job posting to begin. Your jobs go to your Google Sheet by themselves.';
const LOCAL = 'Open any job posting to begin. Your jobs are kept in this browser. You can turn on Google Sheets later in Settings.';

const agree = () => chrome.storage.local.set({ consent: new Date().toISOString() });

$('agree').onclick = async () => {
  $('error').textContent = '';
  $('agree').disabled = true;
  $('agree').textContent = 'Connecting…';
  try {
    await agree();
    await askGoogle('sheetsConnect');
    finish(SHEET);
  } catch (e) {
    $('error').textContent = `Google Sheets did not connect: ${e.message}`;
  }
  $('agree').disabled = false;
  $('agree').textContent = 'Agree and connect Google Sheets';
};
$('skip').onclick = async () => {
  await agree();
  finish(LOCAL);
};
$('tracker').onclick = () => chrome.runtime.sendMessage({ type: 'openDashboard' });

const { consent, sheets } = await chrome.storage.local.get(['consent', 'sheets']);
if (consent) finish(sheets ? SHEET : LOCAL);
