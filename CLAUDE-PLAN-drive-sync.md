# Plan: Google Drive syncing

Users can connect their Google Drive, and then their practice history is the same on all their devices, and safe if they lose one. See CLAUDE.md for what happens to this file when it's done.

## Agreed with Alex

- The generic part goes in its own file, `google-drive.js`, which will be the same in practice-roulette: copied, not a git submodule. That's a lot of machinery for one file, but may pay off once there are three or four of them.
- Only save to Drive when the user completes something, e.g. saves a routine, finishes a session or adds a suggestion. There is no waiting for pauses in typing, as in practice-roulette. The session in progress isn't synced.
- Practice Log gets its own project in the Google Cloud console. In the one of Practice Roulette, users would be asked to give access to "Practice Roulette", and disconnecting one app would probably disconnect the other.
- Google's access lasts about an hour, and renewing it opens a popup that normally closes by itself right away. That's fine. Whether to explain this flash to users is decided once it works.

## Choices to review

What is in Drive:

- One file, `practice-log.json`, in the app's hidden folder. It's the same as a backup file, plus the list of what was deleted. So `parseBackupFile` can check it, and there is only one format.
- On localhost it's called `test-practice-log.json` (`getDriveFileName` in `google-drive.js`), so that testing never changes the real data of the same Google account.
- The whole file is saved each time. See below for how big it gets.
- A file that isn't recognized is never overwritten. If it's from a newer version of the app, a message asks the user to reload the page.

If the file ever gets too big:

- With 5 activities and notes in each session, a year of daily practice is about 0.5 MB, and 10,000 sessions are 10 to 15 MB. Reading 15 MB takes about 20 ms on Alex's Mac, and Drive allows far bigger files. Only the upload could become slow: about 4 to 8 seconds for 5 MB on a phone with 5 to 10 Mbps. It may then be interrupted if the user locks the phone right after Finish, so the session isn't in Drive until the next sync.
- So splitting is worth considering from about 5 MB, which is about 10 years of daily practice. Compressing the file would make it about 3 times smaller, and may be enough.
- If we split it, sessions go in a file for the year they started in, e.g. `practice-log-2027.json`, and everything else stays in `practice-log.json`. Take the year from the text of the start, so that it's the same in every time zone. A file with recent years and an archive would also work, but then sessions have to be moved every January, maybe on two devices at once.
- Old files would rarely be needed, as every browser has all sessions: only on a new device, or when an old session was changed.
- Users shouldn't notice such a split, so the first version already needs these:
    - The file in Drive has its own version number, separate from `BACKUP_FILE_VERSION`. A page that finds a newer one changes nothing, and asks the user to reload.
    - Sessions are always merged by id, so one that is in two files does no harm. The files for the years can then be written first, and the main file last. If that is interrupted, the next sync finishes it.
    - The code that reads and writes the file is separate from the merging.

How differences are resolved:

- Each session, routine and suggestion is compared on its own, and the version that was changed last is kept. There is never a question about which device to use, unlike in practice-roulette.
- This is what importing already does, so both use the same code.
- If two different versions have exactly the same time, the one in Drive wins, so that all devices end up with the same one. When importing, the one in the browser is kept.
- To know that something was deleted, its id and the time are remembered in `practiceLog.deleted`, also if Drive isn't connected. Otherwise the next sync would bring it back. If it was deleted on one device and changed on another, the last one counts. The list only grows, by about 100 bytes for each deletion, which is fine.
- Suggestions have no id, so their name is used, ignoring case. They get a `changedAt` when they are added or renamed, or one that was deleted could never be added again.
- Importing a backup file brings back what was deleted since, as now. If this browser remembers it as deleted, it gets a new `changedAt`, or the next sync would delete it again. The same goes for saving something that was deleted in another browser tab while it was being edited (`makeNewerThanDeletion`).
- The clocks of two devices can differ a bit. So a change or deletion always gets a later time than the version it's based on (`getNowOrJustAfter`).
- The sample routine and default suggestions are replaced if they were never saved in this browser, as with importing.

How a sync works:

1. Ask Drive for the file and its checksum. If that's the same as after the last sync, and nothing changed here, it's finished.
2. Download the file, check it, and merge it with what is here at that moment.
3. Save the result here, all or nothing, as with importing. If the user changed one of the sessions in the meantime, that version stays, and the next sync merges it (`saveMergedSessionsToIndexedDB`).
4. Upload it, if it's different from what was in Drive.

If two devices sync at the same moment, one could overwrite what the other just saved. But that device still has it, and its next sync adds it again. That's why something that is missing in Drive never counts as deleted. The same goes for two browser tabs. They don't take turns with `navigator.locks`, as a phone may freeze a tab in the middle of a sync, and the other one would then wait forever.

If two devices connect at the same moment the first time, there can be two files with the same name. The next sync merges them into the oldest one, and deletes the other.

How it knows whether something is new:

- `practiceLog.driveSync` has the checksum of the file after the last sync. `practiceLog.driveChangeId` gets a new random value with every change here, so a change during a sync isn't missed.
- Before uploading, it always downloads and merges the file, even if only something here has changed. Otherwise a browser that lost its database would delete all sessions from Drive. For the same reason, it also compares the number of sessions.

When it syncs:

- After completing something, after connecting, when the page opens, when the user comes back to it, and when the device is online again.
- Only one sync runs at a time. If something changes meanwhile, one more follows.
- The popup only ever opens after a click that saves something, never when the page opens. If the user closes it or the browser blocks it, it doesn't open by itself again until they click Reconnect or reload the page.
- What the user is editing stays open, and so does the session in progress.
- Changes in the settings are synced when they are closed. Otherwise the popup could open while the user is still typing there.

In the "Backup and reports" dialog:

- A part "Google Drive", with a line of text and a button: Connect or Disconnect. After the access has expired, there is both Reconnect and Disconnect, for users who want to stop syncing. When connected, it says when it last synced, e.g. "Synced today at 4:30 PM".
- It's the first part, above Backup and Reports, as most users should choose it: it's the easiest way to keep their data safe.
- After the access has expired, the text must not sound like syncing has stopped, as it reconnects by itself the next time something is saved. Reconnect is only needed to get changes from other devices right away.
- If something isn't synced and it couldn't reconnect by itself, e.g. because the popup was blocked, the text is "Your latest changes aren't in your Google Drive yet. Click Reconnect to sync them." That's also when the orange dot appears. This comes with the sync in step 5.
- The Connect and Reconnect buttons have the Google Drive logo (images/google-drive.png, Google's official file from 2026), as people recognize it. Google's rules (https://developers.google.com/workspace/drive/api/guides/branding) don't require showing the Drive logo, but if it's shown, it may only be resized, and a button with it needs a tooltip.
- There is no button or message anywhere else, and none after each sync.
- Google's script is only loaded when this dialog opens, or if the user connected before. So users who don't use Drive never contact Google.
- Disconnecting deletes nothing, neither here nor in Drive.

The warning about sessions that aren't backed up:

- The dialog says e.g. "3 sessions aren't backed up yet". That means they were added or changed since they were last synced or saved in a backup file. Their ids are kept in `practiceLog.notBackedUp`. If that is missing, no session has been backed up yet. Sessions that were imported are in a file, so they don't count. This line isn't there while Google Drive is connected, as the part about Drive says whether everything is synced.
- The button that opens the dialog gets an orange dot, as in `scratch/backup-icons-mockup.html` (only on Alex's computer).
- With Drive, the dot appears if a sync failed or the user has to reconnect while something isn't synced.
- Without Drive, the dot appears from 7 sessions on. With fewer, it would be there after every single session, and users would learn to ignore it.

## What changes in the code

`google-drive.js` knows nothing about routines or sessions:

- It has the connection states, the access token, loading Google's script, and finding, reading and writing a file. It starts from the code in practice-roulette.
- The app passes in its client id, the names it uses in localStorage, and what to call when the state changes. The names are needed because practice-roulette's existing ones must keep working for its users.
- It always uses Drive's resumable uploads, as the others only allow files up to 5 MB.
- It also has a function for any other request to Drive, which practice-roulette needs for its attached files.

`index.html`:

- `saveRoutinesAndSync`, `saveSuggestionsAndSync` and `changeSessionsAndSync` save what the user changes, so they start a sync with `syncWithDriveAfterChange`. A sync saves with `saveMergedDataInBrowser` instead, so that it doesn't start another one. An import does too, and starts one afterwards.
- `planImport` and the sync both use `mergePracticeData`, which also handles deletions. For a sync, both sides have their `deleted` list. An import passes none, as it never deletes anything.
- After a merge, the lists can be in a different order on each device. Step 5 must ignore the order when it checks whether anything needs to be uploaded. Otherwise two devices would keep uploading their own order.
- The settings may be open during a sync, and then their list has to be shown again.
- `importBackup` and the sync share the part that saves everything or nothing.

## Tests

- Copy `fake-drive.mjs` from practice-roulette, and make it work for any file name. No test uses a real account.
- Merging: changed on both sides, deleted here and changed there, added again after deleting, and a first sync with the sample routine.
- Two browsers with the same fake Drive, also at the same moment.
- Problems: offline, expired access, a popup that is closed or blocked, a full Drive, a full browser, and a file that isn't recognized.
- A test that fails if `google-drive.js` differs from the copy in `../practice-roulette`. It's skipped if there is no copy there.

## For Alex, in the Google Cloud console

This can be done alongside steps 3 to 5. The icon, and the privacy policy and terms, must be ready first.

1. Create a project "Practice Log", and turn on the Google Drive API.
2. Fill in the branding: name, logo, home page (https://www.alexdevine.com/practice-log), privacy policy, terms of service, and the domain.
3. Add the scope `https://www.googleapis.com/auth/drive.appdata`.
4. Create a client id for a web application, with https://www.alexdevine.com and the localhost address used for testing. The client id isn't secret, and goes in index.html.
5. Publish the app, and submit the branding for verification. Until that's approved, users don't see the app's name and logo when they connect.

Google wants the home page to link to the privacy policy, so the page gets the same small footer as practice-roulette.

## Steps

Each is reviewed before it's committed. Nothing is pushed before step 6, except for the pages in adevine.github.io.

1. [x] An icon for the app, which Google shows when users connect. It's made in the sizes that the installable app needs later too.
2. [x] The privacy policy and terms of service in adevine.github.io, and the footer here.
3. [x] `google-drive.js`, and connecting and disconnecting in the dialog. Alex tries the popup with the real Google. The functions for finding, reading and writing the file come with the sync in step 5.
4. [x] Remember what was deleted and when suggestions changed, and merge with that. Only importing uses it so far.
5. [x] The sync itself, and after that the warning with the orange dot.
6. [ ] Update the instructions and the texts in the dialog. Alex saves a backup file on each device, then it's pushed and tested with two devices, one of them a phone. Check above all that the popup opens after Finish, as browsers only allow it shortly after a click.
7. [ ] Move the decisions to CLAUDE-DECISIONS.md.

practice-roulette already uses `google-drive.js` for connecting, since step 3. When the functions for the file are added in step 5, see whether it can use those too. That's a separate step in its own repo, as it has real users.

## Left out on purpose

- Syncing the session in progress, e.g. to start on a phone and go on at a computer.
- Undoing a sync. Backup files are for that.
- Deleting the data in Drive from the app. Users can do that in the settings of Google Drive, and the privacy policy says how.
