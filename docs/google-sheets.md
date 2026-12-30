# Setting up Google Sheets sync

Sync needs a Google client ID, which identifies the extension when someone signs in. Whoever publishes the extension sets it up once. People who install it only click **Agree and connect Google Sheets** on the first-run page.

Google renames these screens now and then, so look for the nearest match.

## Try it on your own computer

1. Open `chrome://extensions` and copy Job Track's **ID** (32 letters).
2. In the [Google Cloud console](https://console.cloud.google.com/), create a project, for example "Job Track".
3. Under **APIs & Services → Library**, enable the **Google Sheets API** and the **Google Drive API**.
4. Open **Google Auth Platform** and fill in the app name and your email. For the audience choose **External**.
5. Under **Audience**, add your own Google address as a **test user**.
6. Under **Data access**, add the scope `https://www.googleapis.com/auth/drive.file`. Add no others.
7. Under **Clients**, create a client of type **Chrome Extension** and paste the ID from step 1.
8. In `manifest.json`, replace `YOUR_CLIENT_ID.apps.googleusercontent.com` with the new client ID.
9. Click the reload button on `chrome://extensions`. Then connect on the first-run page, or if you have already agreed, open the tracker, **Settings**, and tick **Sync to Google Sheets**.

The client ID is not a secret and is safe to commit. There is no client secret to copy.

While the project is in **Testing**, Google signs test users out after seven days. **Sign in again** appears in the tracker's sidebar when that happens.

## Before publishing to the Chrome Web Store

The store gives the extension a new ID, so it needs its own client:

1. Run `npm run package`, upload the ZIP as a draft and copy the item ID the store assigns.
2. Create a second **Chrome Extension** client with that ID, in the same Google Cloud project. The same project matters: it lets the store version find a sheet that your own copy made.
3. Put that client ID in `manifest.json`, raise `version`, commit, package and upload again.
4. Under **Audience**, publish the app so it is no longer limited to test users. Check there whether Google asks for verification.

Do not add a `key` to `manifest.json` to make the IDs match. It would change the ID of copies already installed and leave them with an empty tracker.

## What it does

- Creates one spreadsheet named "Job Track" in the user's Drive. The `drive.file` permission cannot see any file the extension did not create.
- Copies changes a few seconds after they are made. If that fails, it tries again every hour and says so in the tracker's sidebar.
- Goes one way, from the extension to the sheet. An edit made in the sheet is overwritten the next time that job changes in the extension.
- Reads the sheet once, on connecting, and adds jobs the browser does not have. This restores them after a reinstall.
- Finds rows by a hidden ID column, so sorting, filtering and adding columns on the right are fine. Moving or renaming the built-in columns stops the sync with a message.
- Leaves the sheet in Drive when sync is turned off.

It uses Chrome's own Google sign-in, which other Chromium browsers such as Edge and Brave may not support.
