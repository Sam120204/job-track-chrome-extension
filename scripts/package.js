// Zips the committed extension for the Chrome Web Store: npm run package
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const files = ['manifest.json', 'icons', 'src', 'LICENSE'];
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

if (git('status', '--porcelain', '--', ...files)) {
  console.error('Commit your changes first: the ZIP is made from the last commit.');
  process.exit(1);
}
const { version, oauth2 } = JSON.parse(readFileSync(`${cwd}/manifest.json`, 'utf8'));
const name = `job-track-${version}.zip`;
git('archive', '--format=zip', '-o', name, 'HEAD', ...files);
console.log(`Made ${name}`);
if (oauth2.client_id.startsWith('YOUR_')) {
  console.warn('It has no Google client ID, so Google Sheets will not connect. Use it only as a draft, to get the store\'s item ID. See docs/google-sheets.md.');
}
