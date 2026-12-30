# Job Track

A Chrome extension that spots job postings on any site and keeps a record of what you applied for: title, company, date, full job description, location, salary, status, follow-up date, contact, resume version and notes.

![The tracker: every job with its stage, date applied and follow-up date](docs/screenshots/tracker.png)

| On a job page | From the toolbar |
| --- | --- |
| ![A card on a job posting offering Save or Mark applied](docs/screenshots/card.png) | <img src="docs/screenshots/popup.png" width="300" alt="The popup, with the job on this page above the list of all tracked jobs"> |

![One job open beside the list, with its status, dates, notes and description](docs/screenshots/job.png)

![The tracker in dark mode](docs/screenshots/tracker-dark.png)

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select this folder. There is nothing to build.
3. On the page that opens, read what Job Track does with the pages you visit, and choose **Agree and connect Google Sheets**, or keep your jobs only in this browser. It reads nothing before you agree.

Chrome will say the extension can read data on all websites. It needs that to recognise jobs on company career sites. Nothing leaves your browser unless you connect Google Sheets, and then only the jobs you track go to your own Google Drive.

## How it works

- **On a job page** a card offers **Save** or **Mark applied**. It also tells you if you already applied to that job or company.
- **When you submit an application** and the site confirms it, the job is recorded automatically, with an **Undo** button. English confirmation messages only.
- **If a page is not recognised**, click the toolbar icon to track it yourself.
- **The toolbar icon** also lists every job you have tracked, with search.
- **The tracker** (**Open tracker** in the popup) lets you search, edit, set a status, export CSV, and back up or restore. CSV, backup and restore are under **Settings**. The icon's badge counts follow-ups that are due.

## Where it works

Any `https` page that describes one job, either through the structured data that job sites publish for search engines or because it reads like a posting: a job title, an Apply button or form, and typical sections such as responsibilities and qualifications. The second check is in English only, and either can miss an unusual site.

These have dedicated support, so a job is recognised across its posting, form and confirmation pages: LinkedIn, Indeed, Glassdoor, Dice, Wellfound, Handshake, Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, iCIMS, BambooHR, Jobvite, Teamtailor, Recruitee, Personio, Breezy, Rippling, Pinpoint and Oracle.

## Your data

See the [privacy policy](docs/privacy.md) for exactly what is read and kept.

Jobs are saved to this browser profile as soon as you track them, and are still there after you close Chrome or restart the computer. To keep them:

- **Update with the reload button** on `chrome://extensions`. Choosing **Remove** deletes your jobs.
- **Leave this folder where it is.** Chrome identifies an unpacked extension by its path, so loading it from another folder starts an empty tracker.
- **Back up now and then** from **Settings**, and always before removing or moving the extension.

### Google Sheets

Once connected on the first-run page, every change is copied within seconds to a spreadsheet in your own Google Drive. There is nothing to press. Connecting after a reinstall brings your jobs back. Turn it on or off with **Sync to Google Sheets** in **Settings**. Edit jobs in Job Track, not in the sheet: changes only flow one way.

This needs a Google client ID, which this repository does not include. [Set one up](docs/google-sheets.md).

## License

Apache 2.0. The skills in `.claude/skills/` are third-party and carry their own licenses.
