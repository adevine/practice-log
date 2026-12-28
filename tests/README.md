# Tests

These tests open Practice Log in a hidden copy of Chrome, and click and type like a user would. They need [Node](https://nodejs.org) 22 or later and Chrome, and nothing has to be installed with npm.

## Running them

Run these from the main folder of the repo.

All tests:

    node --test

One file:

    node --test tests/header.test.mjs

Only the tests with a certain name (the names in `test("...")`):

    node --test --test-name-pattern="settings"

Run them again whenever a file changes:

    node --test --watch

If Chrome isn't found, set the `CHROME_PATH` environment variable to where it is.

## What's tested

- `header.test.mjs`: the title bar with its buttons, the tabs, the app's icon, and the footer
- `activity-suggestions.test.mjs`: the list of activity suggestions in the settings, and how it's saved
- `routines.test.mjs`: the list of routines, adding, editing and deleting them, and renaming activities in them
- `sessions.test.mjs`: going through a session step by step, finishing and discarding it, and how it's saved
- `database.test.mjs`: saving and loading the finished sessions when something goes wrong with the browser's database
- `timers.test.mjs`: the timers in a session, the bell, and keeping the screen on
- `import.test.mjs`: importing a backup file, what is kept if something was changed, and files that aren't valid
- `merging.test.mjs`: remembering what was deleted, and merging what is in two browsers
- `drive.test.mjs`: connecting to Google Drive and disconnecting it, with a fake Google
- `drive-sync.test.mjs`: syncing with Google Drive, with two browsers and a fake Drive, and the warning about sessions that aren't backed up
- `app.test.mjs`: installing the page as an app, what is different there, and using it offline
- `backup.test.mjs`: the Backup dialog with backup files and the export for a spreadsheet, and saving when a routine or session was last changed
- `review.test.mjs`: the Review tab with a week, month or year of practice, and logging, changing and deleting a session there

## Good to know

- `helpers.mjs` has the code for controlling Chrome. It started as a copy of the one in violin-tuner, without the sound parts.
- No test uses the real Google. `fake-google.js` is loaded instead of its script, see `setUpFakeGoogle`, and `fake-drive.mjs` takes the place of Google Drive. Give the same one to `openBrowser` twice to test two devices.
- Every test starts Chrome with a new, empty profile, so your own Chrome and its data aren't affected.
- To see what a test sees, add `await page.saveScreenshot('scratch/page.png');` to it.
