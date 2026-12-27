# Plan: finished sessions in IndexedDB

The finished sessions move from localStorage to IndexedDB. Users shouldn't notice anything. See CLAUDE.md for what happens to this file when it's done.

Why now:

- Google Drive syncing builds on how the sessions are saved. Doing this first avoids building that part twice.
- localStorage has room for about 5 MB, shared with the sister apps, which is about 5 years with 3 sessions a day, or less with long notes. Once it's full, none of the apps can save anything.
- Every change now writes the whole list again. In IndexedDB, each session is saved on its own, so two browser tabs can't undo each other's changes.

Measured on Alex's Mac, with 5 activities and notes in each session:

| | Chrome | Safari's engine |
|---|---|---|
| Room in localStorage | 5.2 million characters | the same |
| Loading 1,000 sessions from IndexedDB | 13 ms | 2 ms |
| Loading 10,000 sessions | 45 ms | 27 ms |
| Saving one session | about 1 ms | about 1 ms |

## Choices

Alex agreed with these.

What moves:

- Only the finished sessions. The routines, suggestions and current session stay in localStorage: they are small, and simpler to save there. The current session also changes with every key that is typed, and must be saved even if the page is closed right after.
- The database is called `practiceLog`, and has a store `sessions` with one record per session, by its `id`. The format of a session doesn't change, and neither do backup files.

Loading:

- All sessions are still loaded into the `sessions` list when the page opens. So the Review tab, the notes from last time and the exports don't change, and loading only a part of them isn't worth the extra code (see the times above).
- IndexedDB can't be read right away, only with a short wait. The card below the tabs stays hidden until the sessions are loaded. Then nothing can be clicked too early, and the rest of the code doesn't need to handle sessions that aren't there yet.
- If loading fails or takes more than 5 seconds, the page opens anyway, with a message that the sessions couldn't be loaded. The Review tab must not say "No sessions yet" then. A session can still be practiced, as the current one is in localStorage, but not finished until loading works again.
- The database returns the sessions in the order of their ids, which are random. So sort them by their start after loading, which also makes a backup file easier to read.
- Each session is checked with `isSession`, as now. One that isn't valid is left out, but stays in the database. That's better than now, where one bad session hides all of them.

Saving:

- The database is only written to when finished sessions change: when finishing the current session, saving or deleting one in the form, renaming an activity in past sessions, and importing a backup file. Nothing is written to it while practicing.
- There are only two functions that change sessions: `putSessions(list)`, which adds or replaces them, and `removeSession(id)`. They write to the database first, and update the `sessions` list only when that worked. So nothing has to be undone after a failed save.
- A list is saved completely or not at all, e.g. when an activity is renamed in many sessions. IndexedDB does this by itself if they are in one transaction.
- Use `durability: 'strict'`, so that a session that was reported as saved isn't lost when the computer crashes right after. It isn't noticeably slower.
- The red bar "Your latest changes could not be saved" is only for localStorage from now on, as the next successful save there hides it. If a session can't be saved, a message says so, and it stays open in the form or as the current session.

Other browser tabs:

- After a change, a tab tells the others with a `BroadcastChannel`, and they load the sessions again. It works from iOS 15.4 on, which is what we support. The `storage` event only works for localStorage.
- A tab that was asleep may miss that message. It then shows an old list until it's reloaded, but can't undo anything, as only changed sessions are written. Saving a backup file or spreadsheet loads the sessions again first, as now.

The old sessions aren't moved:

- Alex is the only user for now, and imports a backup file instead. He'll say when the app has other users, and changes must work with their saved data.
- The new version ignores the old list in localStorage, and doesn't delete it. So nothing is lost if the backup file was forgotten.

## What changes in the code

- `offerToRenameActivity`, `finishSession`, `saveSessionForm`, `deleteEditedSession`, `importBackup`, `saveBackupFile` and `exportSpreadsheet` have to wait for the database.
- While waiting, the user can click again, or another tab can change something. So disable the button that was clicked, and don't use `currentSession` or `editedSession` after waiting without checking that it's still the same one.
- `finishSession` saves in two places: first the session in the database, then no current session in localStorage. If the page is closed in between, the session is in both. So when the page opens, a current session that is already in the database is dropped.
- `importBackup` saves in two places as well. The routines and suggestions go first, as they can be put back if the database then fails.
- `MAX_IMPORT_SIZE` goes up to 100 MB. A backup file with 10,000 sessions is 14 MB, so 20 MB could be too little for long notes.
- Open the database for each action and close it afterwards, like `useFileStore` in practice-roulette. Then a tab with an older version never blocks a newer one from changing the database.

## Tests

- `openWith` deletes the database, and puts the given sessions directly in it.
- `goTo` waits until the sessions are loaded.
- Many tests read the sessions from localStorage. They need a helper that reads them from the database instead.
- New tests: a database that can't be opened, saves that fail, clicking Finish twice, two tabs that save at the same time, and a session that isn't valid.

## Steps

Each is reviewed before it's committed.

1. [x] Prepare: let all changes go through `putSessions` and `removeSession`, which already have to be waited for, but still use localStorage. Nothing changes for the user, and the existing tests check that.
2. [ ] Switch those two and loading to IndexedDB, and tell other tabs.
3. [ ] Alex saves a backup file on each device. Then it's pushed, and Alex imports the files again, also on a phone.
4. [ ] Move the decisions to CLAUDE-DECISIONS.md, and correct what it says about localStorage and saving sessions.

## Left out on purpose

- Asking the browser to never delete the data (`navigator.storage.persist()`). Firefox shows a question about it, which would surprise users, and it doesn't protect against users clearing their data. Backup files and Google Drive syncing do. Alex may want to revisit this later.
- Remembering which sessions were deleted. Google Drive syncing will need that, but only from the moment a user connects their Drive, so it can be added then.
