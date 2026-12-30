# Job Track

A Chrome extension that pops up on job pages and keeps a record of what you applied for: title, company, date, full job description, location, salary, status, follow-up date, contact, resume version and notes.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select this folder. There is nothing to build.

## How it works

- **On a job page** a card offers **Save** or **Mark applied**. It also tells you if you already applied to that job or company.
- **When you submit an application** and the site confirms it, the job is recorded automatically, with an **Undo** button. English confirmation messages only.
- **On any other site**, click the toolbar icon to track the page.
- **The tracker** (toolbar icon, then **Open tracker**) lets you search, edit, set a status, export CSV, and back up or restore. CSV, backup and restore are under **Settings**. The icon's badge counts follow-ups that are due.

Automatic cards cover LinkedIn, Indeed, Glassdoor, ZipRecruiter, Dice, Wellfound, Handshake, Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, iCIMS and BambooHR.

Everything stays in this browser profile. Removing the extension deletes it, so use **Back up** now and then.

## License

Apache 2.0. The skills in `.claude/skills/` are third-party and carry their own licenses.
