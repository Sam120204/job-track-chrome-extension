# Chrome Web Store listing: Job Track

> Last updated: 2026-12-30, for version 0.6.0

Copy each section into the matching field of the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). Items marked **YOU** need something only the publisher has.

## Steps to publish

1. **YOU:** Merge this work into `main`, so that the privacy policy link works.
2. **YOU:** Register as a Chrome Web Store developer (a one-time fee, $5 when last checked) and turn on 2-Step Verification for that Google account.
3. Run `npm run package` and upload the ZIP as a draft. Copy the item ID it gets.
4. **YOU:** Create the Google client for that ID and put it in `manifest.json`: see [docs/google-sheets.md](docs/google-sheets.md). Raise `version`, commit, package and upload again.
5. Install that build, apply to a real job on a few sites, and connect Google Sheets once. The tests cannot cover either.
6. Fill in the fields below and submit.

## Store listing

**Name:** Job Track

**Short description** (from `manifest.json`, limit 132 characters)

> Spots job postings on any site and keeps track of what you applied for, when, and the job description.

**Category:** Workflow & Planning, or the nearest productivity category offered

**Language:** English

**Detailed description**

```
Job Track recognises job postings as you browse and keeps a list of every job you save or apply to.

FEATURES
• Works on job boards and company career sites. A small card appears on a job posting, with Save and Mark applied.
• Records applications for you. When a site confirms that your application was sent, the job is added to your list, with an Undo button.
• Keeps the whole posting. Title, company, location, salary and full description are saved, so you can still read them after the posting is taken down.
• Warns you about repeats. The card tells you if you already applied to that job or that company.
• Follows each job through. Set a status from saved to offer, add notes, a contact and the resume you sent, and get a reminder on the toolbar icon when a follow-up is due.
• Finds anything. Search all your jobs from the toolbar icon or in the full tracker.
• Fills in a Google Sheet for you. Connect once, and every job and change is copied to a spreadsheet in your own Google Drive.
• Your data is yours. Export to CSV or back up to a file at any time.

HOW TO USE
1. After installing, read what Job Track does with the pages you open, then agree and connect Google Sheets. You can also keep your jobs only in your browser.
2. Open any job posting. Choose Save or Mark applied on the card, or just apply.
3. Click the Job Track icon to see your jobs, or Open tracker for the full list.
If a page is not recognised, click the icon and add it yourself.

PRIVACY
Your jobs are stored in your browser. There is no account, no advertising and no analytics, and the developer cannot see your data. If you connect Google Sheets, your saved jobs and notes are also copied to a spreadsheet in your own Google Drive.

WHY IT ASKS TO READ ALL WEBSITES
Companies post jobs on thousands of different sites, so Job Track has to check each page to see whether it is a job. Pages that are not about a job are ignored. It does not read what you type into forms.

GOOD TO KNOW
• Automatic recording understands confirmation messages in English.
• Some unusual sites may not be recognised.
• Removing the extension deletes your list, so make a backup first.

SUPPORT
https://github.com/Sam120204/job-track-chrome-extension/issues
```

## Images

All are in [docs/store](docs/store), made by `npm run screenshots` from made-up jobs.

| Field | File |
| --- | --- |
| Store icon, 128×128 | `icon-128.png` |
| Screenshots, 1280×800, in this order | `1-card.png`, `2-popup.png`, `3-tracker.png`, `4-job.png`, `5-dark.png` |
| Small promo tile, 440×280 | `promo-440x280.png` |
| Marquee promo tile, 1400×560 | Not made. Optional |

## Privacy tab

**Single purpose**

> Recognises job postings on the pages a user visits and keeps the user's own record of the jobs they saved or applied to.

**Permission justifications**

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's list of jobs, notes and settings in their browser. |
| `unlimitedStorage` | Each saved job includes the full job description. A long job search can exceed the default storage limit, and the user would lose jobs without this. |
| `alarms` | Updates the count of due follow-ups on the toolbar icon each hour, and makes sure changes reach the user's Google Sheet, if connected, when the first attempt fails. |
| `activeTab` | When the user clicks the toolbar icon, reads the current page to fill in the job title and company, including on pages that were not recognised automatically. |
| `scripting` | Runs the extension's own bundled page reader in the current tab when the user clicks the toolbar icon. Used only together with `activeTab`. |
| `identity` | Lets the user sign in with Google if they choose to connect Google Sheets. The only scope is `drive.file`, which is limited to files the extension created. |
| Host access (`https://*/*` content script) | The core feature is recognising job postings wherever they are published. Employers post jobs on their own domains, so no list of sites can cover them. The script checks whether a page is a job posting or application form, shows a card if it is, and detects the site's confirmation after an application is submitted. It does nothing until the user agrees on the welcome page. Pages that are not about a job are ignored, and no content from them is stored or sent. |

**Remote code:** No, I am not using remote code. All code is in the package. The only network requests are to the Google Drive and Google Sheets APIs, and they return data only.

**Data usage:** tick these. They describe what the extension handles, even though it stays on the user's device.

| Category | Tick | Why |
| --- | --- | --- |
| Personally identifiable information | Yes | Users can enter a recruiter's name or email |
| Health information | No | |
| Financial and payment information | No | |
| Authentication information | No | Chrome handles the Google sign-in, and passwords are never read |
| Personal communications | No | |
| Location | No | A job's location is not the user's |
| Web history | Yes | The web address of each saved job is kept, with the date |
| User activity | Yes | Checks whether a clicked button submits an application |
| Website content | Yes | Job title, company, description and so on |
| Other user data | Yes, if shown | Status, dates and notes. Google announced this category for January 2027 |

**Certifications:** all three are true of this version: data is not sold, not used for unrelated purposes, and not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/Sam120204/job-track-chrome-extension/blob/main/docs/privacy.md

## Account and distribution

| Field | Value |
| --- | --- |
| Publisher name | **YOU** |
| Contact email | **YOU.** Shown publicly on the listing, so consider a separate address |
| Homepage | https://github.com/Sam120204/job-track-chrome-extension |
| Support | https://github.com/Sam120204/job-track-chrome-extension/issues |
| Visibility | Public. Choose Unlisted first to try the store version privately |
| Regions | All |

## Notes for the reviewer

Paste into the test instructions field, if there is one:

```
1. On install, a welcome page explains what is read. Choose "Agree and connect Google Sheets", or "Agree, but keep jobs only in this browser" to test without a Google account. Nothing is read before that.
2. Open any single job posting, for example one from a company's Greenhouse or Lever job board. Within a few seconds a card appears at the bottom right.
3. Choose Save, then Open tracker, to see the saved job.
4. If connected, the job appears in a "Job Track" spreadsheet in that account's Drive within seconds.
```

## Version history

| Version | Date | Changes | Status |
| --- | --- | --- | --- |
| 0.6.0 | 2026-12-30 | First store version: job detection on any site, tracker, Google Sheets sync, consent on first run | Draft |
