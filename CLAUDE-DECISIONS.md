# Practice Log - how things work, and why

Decisions that aren't obvious from the code, by feature. The ground rules are in [CLAUDE.md](CLAUDE.md), and the history is in git. Keep this up to date when a decision changes, but don't describe what the code already makes clear.

## Structure and words

- There are only two tabs, Practice and Review. A routine and a logged session are both a list of activities with minutes, so they don't need separate sections. The interface should stay simple and uncluttered.
- What other apps might call a template is a "routine". Always use that word on the page.
- The parts of a routine or session are "activities", not "tasks", as a task sounds like something to finish once and tick off. Use that word in the code too.
- The page is only in English, with US dates. The one exception is the calendar in the Review tab, see below.
- It should work on phones and tablets that are a few years old, as many students practice with those: back to about iOS 15.4, although that isn't tested. That's why there is a `groupBy()` instead of the browser's own `Map.groupBy()`, which needs iOS 17.4. Newer features are fine if the page also works without them, such as keeping the screen on.
- images/icon.svg is the source of the icon: a page of a notebook with two ticked-off activities, for planning and logging. The PNGs (512, 192 and, for iPhones and iPads, 180 pixels) are rendered from it with macOS Quick Look (`qlmanage -t -s <size>`). Re-render them if it changes. Keep the drawing within the central circle of radius 205, as some systems crop icons to a circle.

Left out on purpose:

- Saving a session as a routine. Starting a new routine from an existing one covers most of the uses.
- Totals per piece. Pieces are only mentioned in the notes. Users who want more can export their sessions for a spreadsheet, and analyze them there.
- Scheduling, e.g. "Etudes on Tuesday". Might be considered if people ask for it.
- Streaks, as they punish days of rest.

## Saved data

What is saved where:

- The finished sessions are in IndexedDB, and everything else is in localStorage. The formats are described at the top of the script.
- localStorage only has room for about 5 MB, shared with the sister apps, which is about 5 years with 3 sessions a day. Once it's full, none of the apps can save anything. The routines, suggestions and current session stay there, as they are small and simpler to save. The current session also changes with every key that is typed, and must be saved even if the page is closed right after.
- The app has no users except Alex for now, so changes to the formats don't need to work with older saved data: Alex imports a backup file instead. Alex will say when this changes.
- We don't ask the browser to never delete the data (`navigator.storage.persist()`). Firefox shows a question about it, which would surprise users, and users can still clear it themselves. Backup files and Google Drive syncing protect it better. Alex may want to revisit this.

In localStorage:

- Load everything with `loadFromLocalStorage`, which checks it first, and save it with `saveToLocalStorage`, which shows a red bar if the storage is full.
- For lists, use `loadListFromLocalStorage` and `saveListToLocalStorage`. They are saved inside an object, e.g. `{ routines: [...] }`, so that something can be added next to them later. `saveListToLocalStorage` keeps anything in that object that it doesn't know. For the same reason, the items of a list are objects too.
- The page may be open in two browser tabs, and saving in one must not undo what was saved in the other. This is done with the `storage` event.

The finished sessions in IndexedDB:

- All of them are loaded into the `finishedSessions` list when the page opens. The card below the tabs stays hidden until then, so that the rest of the code doesn't need to handle sessions that aren't there yet.
- Loading only a part of them isn't worth the extra code. With 10,000 sessions on Alex's Mac, loading takes about 40 ms and `findLastNotesForActivity` 2 ms. With 5,000, showing a year in the Review tab takes 24 ms.
- Change them only with `saveSessionsToIndexedDB` and `deleteSessionFromIndexedDB`. These write to the database first and then load the list again, so nothing has to be undone if saving fails. Each session is saved on its own, so two browser tabs can't undo each other's changes. Other tabs are told with a `BroadcastChannel`, as there is no `storage` event for IndexedDB.
- The start of a session is always in the form of `toISOString()`, so that `compareSessionStarts` can sort it as text. That's about 10 times faster than converting it to a date.
- The code has to wait for the database, and in the meantime the user can click again, or another tab can change something. So disable the button that was clicked, and check after waiting that `currentSession` is still the same one.
- If a session can't be saved, a message says so, and it stays open in the form or as the current session. This doesn't use the red bar, as the next successful save in localStorage would hide that.
- If they can't be loaded, the page opens anyway, so that users can still practice. But it doesn't say that there are no sessions, and saves no backup file, as that would be missing them.
- Browsers sometimes never answer because of a bug, so the page stops waiting after 5 seconds.
- A session that isn't valid is left out, but stays in the database.
- The database is opened for each action and then closed. Otherwise a tab with an older version of the page would block a newer one from changing the format of the database.

## Activities and their suggestions

- Activities have no screen of their own. Their names are typed freely, with suggestions that can be edited in the settings. The suggestions help users to keep using the same name, as the Review tab adds up the time by name.
- Names are the same if only upper and lower case differ (`isSameActivityName`).
- Only names that the user typed are added to the suggestions. Otherwise a suggestion that was deleted would come back whenever a routine that still uses it is saved or copied.
- Renaming a suggestion offers to rename the activity in routines and sessions too, as its history would otherwise be split in two. Deleting one never changes them.

## Routines

- Activities are reordered with up and down buttons, as dragging is fiddly on phones and takes much more code. Delete is only in the Edit screen, to keep the list uncluttered. Alex will review both after using them for a while.
- A new routine can start from an existing one, with the "Start from" dropdown in the New routine form. That's where users look when they want a new routine, it adds no step for an empty one, and the original can't be changed by accident. The name stays empty, to avoid a list full of "Copy of ...".
- An activity can have a note that says what to do, e.g. "finger exercises, vibrato". A session keeps its own copy, so that changing the routine doesn't change the history. The notes in a session are for how it went.
- That note can't be edited during a session, to keep it simple. The session's own copy would make that easy to add.

## The current session

Going from step to step:

- Users go through the activities one by one, and do or skip each one. Nothing should feel like editing a document, which is fine for a routine, but not while practicing. So activities from the routine can't be removed, only skipped, and there is no mode for removing or reordering them.
- Done and Skip open the next activity by themselves, which was confusing at first. That's why the finished one turns green and folds up while the next one opens. The animation is there to explain that, not for decoration.
- Skip never asks anything, but has an Undo. A skipped activity is saved with 0 minutes, even if it had a time.
- There is at most one unfinished session, and the Practice tab shows it instead of the routines, also after closing the browser. It's saved on every change, so there is no Save button.
- A session needs at least one minute of practice to be finished, as forgetting to enter the time is a likely mistake.
- Finishing saves the session in the database first, and then removes the current one. If the page is closed in between, it's in both places, so the current one is dropped when the page opens (`loadSessionsAndShowPage`).

Timers:

- They are optional: the button "Did 10 min" enters the planned time with one click, and Edit time lets users type it. Edit time stops the timer, as it would otherwise add to the typed time.
- Starting a routine doesn't start the timer, as the user may still be tuning. But once it's running, it goes on with the next activity after Done or Skip, so that users can keep playing.
- The time is worked out from when the timer was started, instead of counting ticks, as browsers slow down or stop pages in the background. A timer goes on when the page is closed, as phones often close pages in the background.
- At the planned time, a bell rings and the timer keeps counting. It doesn't go on to the next activity. The bell is the same sound file as in practice-roulette.
- The bell may not ring while a phone is locked, so the screen is kept on while a timer is running.

Notes from last time:

- They come from the same routine if possible, even if another one has newer notes, as users may have different routines for the morning and the evening, each with its own "Warm-up". The routine they came from is always shown.
- The downside is that newer notes from another routine aren't shown, e.g. for a piece that is practiced in both. If users miss them, add a small link like "Newer notes from Evening".
- For this, a session keeps the id and name of its routine. The id still works after renaming the routine, and the name after deleting it.

## Logging and changing sessions

- This uses a form in the Review tab instead of the step-by-step screen, as the user already knows what they did. "Log an earlier session" in the Practice tab opens it there too, so that the user sees the session in the list after saving it.
- Choosing a routine fills in the planned minutes as the time practiced, so that users only change what was different.
- The end isn't asked for an earlier session, but worked out from the start and the minutes. It can be changed for a finished session, as the end is when Finish was clicked, which is wrong if the user forgot to.
- The time practiced is always the total of the activities, never the time between the start and end, so breaks don't count.

## Review tab

- It always opens with this week, as that answers "how is it going?" and shows the latest sessions. If there is no practice in it yet, it says when the last session was, with a button to go there. Otherwise it looks like the sessions are gone, e.g. every Monday.
- A month or year doesn't list its sessions, as there would be too many. Clicking a day shows them, and clicking a month opens it.
- Clicking an activity shows everything only for that one: the numbers, the chart and its notes. The chart then also shows when it was last practiced, which is a first step towards practice strategies such as spacing.
- A session belongs to the day it started, also when it goes past midnight.
- Weeks start on Monday, to keep the weekend together. The calendar of a month is different on purpose: it starts on the day that is usual in the user's region (`getFirstWeekday`), so that it looks like other calendars.

## Backup and reports

The dialog:

- It opens with the button on the left of the header. These aren't settings, and they would be hidden there below the suggestions. The icon is a tray with an up and a down arrow, as text doesn't fit on phones. It isn't a cloud, as nothing goes to the cloud unless the user connects Google Drive.
- It has a part for each purpose. Google Drive is the first one, as it's the easiest way for users to keep their data safe. Two export buttons next to each other were confusing, as only one of the files can be imported again. Close is the only green button, so that no part seems more important than the others.

Backup files:

- They are JSON files with everything except for the session in progress, which isn't practice history yet. They are indented, so that they are easy to look at in a text viewer.
- If a change to the format would make an older page get it wrong, increase `BACKUP_FILE_VERSION`. An older page then refuses the file, and asks the user to reload.
- Saving one also works while the storage is full, and includes changes to routines that couldn't be saved.

Importing only adds and updates, and never deletes anything:

- There is no choice between merging and replacing. In a new browser the result is the same, and in one with its own sessions, replacing is almost never what the user wants. There is no undo either: it can only add too much, or replace something with a newer version.
- What was deleted after saving the file comes back, as that's what a backup is for. If this browser remembers it as deleted, it gets a new `changedAt`, or the next sync would delete it again.
- It asks first, with the number of sessions and their dates. This also warns users who get a file from someone else that it has that person's sessions in it.
- If a session or routine with the same id is different in the file, the one with the latest `changedAt` is kept, or the one in the browser if that doesn't decide it. It's missing if something was never changed, which counts as the oldest. Syncing with Google Drive uses the same code (`mergePracticeData`).
- Saving a form without changing anything doesn't set `changedAt`, as it could otherwise win from a real change in another browser.
- Routines with the same name but different ids are both kept, as they may really be different.
- The sample routine and default suggestions are replaced if they were never saved in this browser. Otherwise the untouched sample could win from the user's own version of it, or come back after they deleted it.

What makes importing safe:

- It's all or nothing. `parseBackupFile` checks everything first, and copies only the fields we know. If you add a field to a routine or session, also add it to `copyRoutine` or `copySession`, or it gets lost. Also increase `DRIVE_FILE_VERSION`, as a page that is still open on another device with the older version would otherwise remove the new field from the file in Google Drive.
- Never refuse something that our own page may have saved, as one odd session would make the whole backup useless. That's why an end before the start is accepted, which happens if the computer's clock was changed during a session.
- The routines and suggestions are saved first, and the sessions last. If anything fails, the old routines and suggestions are put back, and the database makes sure that either all sessions are saved or none.
- It stops if earlier changes couldn't be saved (`saveError` is shown), as it would lose them.
- Files over 100 MB are refused (`MAX_IMPORT_FILE_BYTES`). One with 10,000 sessions is about 14 MB.

The export for spreadsheets:

- It's a CSV file that can't be imported, as sessions have too many parts to change them in a spreadsheet and import them again.
- Every row has everything about its session, also its notes, so that sorting and filtering work well.
- Minutes are whole numbers, like on the page. In countries that write 10,5, a spreadsheet program could take 10.5 for a date.
- `createCsvCell` puts a `'` in front of text that starts with `=`, `+`, `-` or `@`, as it would otherwise be a formula. This also changes harmless notes like "- slower", but the notes may come from someone else.

The warning about sessions that aren't backed up:

- The dialog says e.g. "3 sessions aren't backed up yet". That's how many were added or changed since they were last saved in a backup file or synced. Their ids are in `practiceLog.notBackedUp`, and if that is missing, none are backed up. Imported sessions don't count, as they are in a file.
- The button that opens the dialog gets an orange dot, but only from 7 sessions on. Otherwise it would be there after every single session, and users would learn to ignore it.
- While Google Drive is connected, that line isn't there. The dot then means that something isn't synced and the app can't do that by itself, because a sync failed or the user has to reconnect.

## Google Drive

With this, users have the same practice log on all their devices, and don't lose it with one of them. `google-drive.js` has the general code, and knows nothing about routines or sessions. See CLAUDE.md for keeping it the same in practice-roulette. It's copied, as a git submodule would be a lot of machinery for one file, but that may pay off once there are three or four of them.

Connecting:

- Google's access lasts about an hour, and without a server the only way to renew it is a popup, which normally closes by itself right away. Browsers only allow that shortly after a click. So it only opens after a click that saves something, e.g. Finish, and never when the page opens. If the user closes it or the browser blocks it, it doesn't open by itself again until they click Reconnect or reload the page.
- After the access has expired, the text in the dialog must not sound like syncing has stopped, as it reconnects by itself the next time something is saved. Reconnect is only for getting changes from other devices right away, or if it couldn't reconnect by itself. Disconnect is there too, for users who want to stop syncing.
- There is no button or message about syncing outside the dialog, and none after each sync.
- Google's script is only loaded when the dialog opens, or if the user connected before. So users who don't use Google Drive never contact Google, and the privacy policy says so.
- Practice Log has its own project in the Google Cloud console. In the one of Practice Roulette, users would be asked to give access to "Practice Roulette", and disconnecting one app would probably disconnect the other. The client id in index.html isn't secret.
- Google requires a link to the privacy policy on the home page, so there is a footer. Its rules for the Drive logo (https://developers.google.com/workspace/drive/api/guides/branding) say that it may only be resized, and that a button with it needs a tooltip.

The file in Google Drive:

- It's one file, `practice-log.json`, in the app's hidden folder. It has the same as a backup file, and also what was deleted. On localhost it's `test-practice-log.json`, so that testing never changes real data (`getDriveFileName`).
- A file that isn't recognized is never overwritten. If it's from a newer version of the app, nothing is synced and a message asks the user to reload the page. That's what `DRIVE_FILE_VERSION` is for.
- The whole file is saved each time. A year of daily practice is about 0.5 MB. Reading even 15 MB takes about 20 ms, so only the upload could become slow: about 4 to 8 seconds for 5 MB on a phone. Consider compressing or splitting it from about 5 MB, which is about 10 years.
- To split it, put the sessions in a file for the year they started in, e.g. `practice-log-2027.json`, using the text of the start, so that it's the same in every time zone. Sessions are merged by id, so one that is in two files does no harm. Save the files for the years first and the main file last, so that the next sync can finish what was interrupted.

Merging, which has the same rules as importing, except for deletions:

- Each session, routine and suggestion is compared on its own, and the last change is kept. There is never a question about which device to use, unlike in practice-roulette. If two versions have exactly the same time, the one in Google Drive wins, so that all devices end up with the same one.
- What was deleted is remembered in `practiceLog.deleted`, also if Google Drive isn't connected, or the next sync would bring it back. If something was deleted on one device and changed on another, the last one counts. The list only grows, but by just 100 bytes each time.
- Something that is only missing in Google Drive never counts as deleted. So if two devices sync at the same moment and one overwrites what the other just saved, that one still has it, and adds it again at its next sync.
- Suggestions have no id, so their name is used, ignoring upper and lower case. They have a `changedAt` from when they were added or renamed, or one that was deleted could never be added again.
- The clocks of two devices can differ. So a change or deletion always gets a later time than the version it's based on (`getNowOrJustAfter`).

Syncing (`performDriveSync`):

- It happens when the user completes something, e.g. saves a routine or finishes a session, and when the page opens, the user comes back to it, or the device is online again. The session in progress isn't synced, and the dialog says so. Changes in the settings are synced when they are closed, as the popup could otherwise open while the user is typing there.
- It always merges with the file before saving it, even if only something here has changed. Otherwise a browser that lost its database would delete all sessions from Google Drive. For the same reason, it compares the number of sessions with that of the last sync.
- `practiceLog.driveSync` has the checksum of the file after the last sync, to see whether another device changed it. `practiceLog.driveChangeId` gets a new random value with every change here, so that a change during a sync isn't missed.
- The order of the lists can differ between devices, so it's ignored when comparing (`getTextIgnoringListOrder`). Otherwise two devices would keep saving their own order.
- What the user is editing stays open. If they save a session while a sync is about to replace it, their version stays (`saveMergedSessionsToIndexedDB`).
- Two browser tabs don't take turns with `navigator.locks`, as a phone may freeze a tab in the middle of a sync, and the other one would then wait forever.
- If two devices connect for the first time at the same moment, there can be two files with the same name. The next sync merges them into the oldest one, and deletes the other.

Left out on purpose:

- Syncing the session in progress, e.g. to start on a phone and go on at a computer.
- Undoing a sync. Backup files are for that.
- Deleting the file from the app. Users can do that in the settings of Google Drive, and the privacy policy says how.
