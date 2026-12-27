# Plan: export and import

Users can save everything in a file, as a backup or to move it to another browser, and import that file again. They can also export their sessions for a spreadsheet program. See CLAUDE.md for what happens to this file when it's done.

Why this comes first: a practice history can't be entered again, and the only copy is in one browser. Safari even deletes it after 7 days of using Safari without a click on our site (https://webkit.org/tracking-prevention/), e.g. after a vacation.

## Choices

Alex agreed with these.

Buttons:

- There is a new button on the left of the header, across from the gear, so that the title stays centered. It opens a small dialog, "Backup and reports". These aren't settings, and they would be hidden there below the suggestions.
- Its icon is a tray with an up and a down arrow, as text doesn't fit on phones. Not a cloud, as nothing goes to the cloud. `scratch/backup-icons-mockup.html` has the icons we compared (only on Alex's computer).
- The dialog has a part for each purpose, as two export buttons next to each other were confusing: only one of the files can be imported again.
    - Backup: "Save backup file" and "Import backup file".
    - Sync: for Google Drive, between the other two. It isn't shown until it exists.
    - Reports: "Export sessions for a spreadsheet", and later a report that a student can give to a teacher.
- Close is the only green button, so that none of the parts seems more important than the others.

Two kinds of files:

- A backup file is a JSON file with everything: sessions, routines and activity suggestions. This is the only kind that can be imported. Sessions have too many parts for a CSV file that users could change and import again, as in practice-roulette.
- The one for a spreadsheet is a CSV file, for users who want to analyze their log. It can't be imported, and Import says so if someone tries. Its name doesn't have "backup" in it, so that users can tell the files apart.
- The session in progress isn't exported, as it isn't practice history yet. If there is one, the message after exporting says so.

Import only adds and updates, and never deletes anything:

- There is no choice between "merge" and "replace". Importing into a new browser gives the same result as replacing, and in a browser with its own sessions, replacing is almost never what the user wants.
- What was deleted after the export comes back. That's the point of a backup.
- Before anything changes, it asks once, with numbers, e.g. "Add: 143 sessions (Jan 3 - Dec 20), 2 routines", "Update to a newer version: 1 routine" and "Nothing will be deleted." This also shows someone who gets a file from their teacher that it has the teacher's sessions in it.
- If there is nothing to add or update, it only says "Everything in this file is already here."
- It's all or nothing. If anything in the file isn't valid, or the storage is full, nothing is changed and a message says why.

Which one is kept, if something is both in the file and in the browser:

- Sessions and routines are the same if they have the same id. If they differ, the one that was changed last is kept.
- For that, sessions and routines get a new `changedAt`, set whenever an existing one is changed: in its form, or by renaming an activity. Saving a form without changing anything doesn't count. If it's missing, it was never changed, which counts as the oldest. If that doesn't decide it, the one in the browser is kept.
- Google Drive syncing will need `changedAt` too, and it can't be filled in afterwards. So it's better to start saving it now.
- Routines with the same name but different ids are both kept, as they may really be different ones. The user can delete one.
- Suggestions are the same if their names are the same (`isSameName`). Missing ones are added.
- If the routines were never saved in this browser, it only has the sample routine, and the ones in the file replace it. Otherwise the untouched sample could win from the user's own version of it, or come back after they deleted it. The same goes for the default suggestions.

## File formats

`practice-log-backup-2026-12-26.json`, with the lists as they are saved (see the top of the script):

```json
{
    "app": "practiceLog",
    "version": 1,
    "activitySuggestions": [{ "name": "Scales" }],
    "routines": [],
    "sessions": []
}
```

- The file is indented, so that it's easy to look at in a text viewer.
- If the version is higher than the page knows, the import stops and asks the user to reload the page. So a change that an older page would get wrong needs a higher version.

`practice-log-2026-12-26.csv`, with one row per activity, and the oldest session first:

```csv
Date,Start,Routine,Activity,Planned minutes,Minutes,What to do,Notes,Session notes
2026-12-26,16:30,Daily Practice,Scales,10,12,3 octaves,Shifting is better,Good focus today
```

- Every row has all details of its session, also its notes, so that sorting and filtering keep working.
- Minutes are whole numbers, like on the page. With decimals, spreadsheet programs in countries that write 10,5 could take 10.5 for a date.
- Dates and times are in the user's own time zone, in a form that all spreadsheet programs recognize.
- Use `createCsvCell`, the byte order mark and `downloadFile` from practice-roulette. `createCsvCell` also keeps a note such as "=1+1" from being treated as a formula, which matters more here as the notes may come from someone else.

## Security

An imported file can come from anyone. See also the security rules in CLAUDE.md.

- Check the size before reading it. Anything above 20 MB can't be a real export for now, as localStorage only has room for about 5 MB. Raise this when the sessions move to IndexedDB.
- Check every item with `isRoutine` and `isSession`, like saved data. An import also needs stricter checks, as these were written for what our own page saves: the length of ids, and no id twice in one list. But never refuse what our own page may have saved, as the backup would be useless. So names that are too long are cut off, dates are converted with `toISOString()`, and an end before the start is accepted, as that happens if the computer's clock was changed during a session.
- Build new objects with only the fields we know, instead of saving what's in the file.
- Show names from the file only with `textContent`, or in `confirm()` and `alert()`.

## Things to watch out for

- Another browser tab may have saved something since. Load all lists again right before changing them.
- If something couldn't be saved before (`saveError` is shown), importing stops, as loading the lists again would lose those changes.
- Three lists are saved one after the other, and the storage can be full at the second one. Keep the old texts, and put them back if any of them fails.
- The Backup dialog can be opened while a routine or session is being edited, or during a session. An import must not close or change those. When an edited one is saved after the import, it's the newest and is kept.
- Empty the file picker after each choice. Otherwise choosing the same file again does nothing.
- Downloads and the file picker on an iPhone can't be tested automatically. Alex needs to try both there.

## Steps

Each is reviewed before it's committed.

1. [x] Save `changedAt`, and add the Backup button with its dialog and Export. The test helpers need to be able to wait for a download, see practice-roulette's `waitForDownload`.
2. [x] Import. The test helpers need to be able to choose a file, also from practice-roulette.
3. [x] Export sessions for a spreadsheet.
4. [ ] Mention it in the instructions (Alex edits the text), and move the decisions to CLAUDE-DECISIONS.md.

## Left out on purpose

- Exporting a single routine, e.g. for a teacher to share with students. It's a nice idea for later, and the same file format and import would work for it.
- A warning about sessions that aren't backed up. It comes with Google Drive syncing, see the status in CLAUDE.md.
- Undoing an import. As nothing is deleted, it can only add too much. Exporting first is enough for users who are unsure.
