# Plan: the first version of Practice Log

Features are built one at a time, and the Practice tab is finished before the Review tab is filled in. See CLAUDE.md for what happens to this file when it's done.

`scratch/ui-mockup.html` is the clickable mockup this is based on. It's only on Alex's computer (scratch is in .gitignore), and is throwaway code: use it for the layout, not as a start for the real code.

## Decided

Structure:

- There are only two tabs, Practice and Review. A routine and a logged session are both a list of activities with minutes, so they don't need separate sections. The page always opens with the Practice tab.
- What other apps might call a template is a "routine". Always use that word on the page.
- The parts of a routine or session are "activities", not "tasks", as a task sounds like something to finish once and tick off. Use that word in the code too.
- Activities have no screen of their own. Their names are typed freely, with suggestions. The suggestions start with a default list, which the user can edit in the settings (the gear button):
    - A new name typed in a routine or session is added to the suggestions automatically (`addActivitySuggestion`). It also helps users to keep using the same name, as the Review tab adds up the time by name.
    - Names are the same if only upper and lower case differ. Renaming a suggestion to one that's already in the list merges them.
    - When a renamed suggestion is used in routines or sessions, ask whether to rename it there too, e.g. "Also rename it in 2 routines and 14 sessions?". Otherwise its history would be split in two.
    - Deleting a suggestion never changes routines or sessions.

Practice tab:

- It starts with the list of routines, each with Start and Edit. Below it: New routine, Start without a routine, and Log a session from earlier.
- New users get one sample routine, "Daily Practice": Warm-up 5, Scales 10, Etudes 15, New Songs 20, Review Songs 10. They can edit or delete it.
- Activities in a routine are reordered with up and down buttons, as dragging is fiddly on phones and takes much more code. Delete is only in the Edit screen, with a confirmation, to keep the list uncluttered. Alex will review both after using them for a while.
- A new routine can start from an existing one, with the "Start from" dropdown at the top of the New routine form. That's where users look when they want a new routine, it adds no step for an empty one, and the original can't be changed by accident. The name stays empty, to avoid a list full of "Copy of ...".
- Every activity in a routine has a planned time, from 1 to 600 minutes.
- An activity in a routine can have a note that says what to do, e.g. "finger exercises, vibrato". A session shows it below the name of the activity, and keeps a copy, so that changing the routine doesn't change the history. The notes in a session are for how it went.
    - For now, the routine's note can't be edited during a session, to keep it simple. The session's own copy would make that easy to add.
- Deleting a suggestion that a routine still uses doesn't bring it back when that routine is saved or copied: only names that the user typed are added to the suggestions.
- During a session, users go from step to step. One activity is open, as a card with a large clock, the notes from the last time it was practiced, and new notes. The others are one line each. `scratch/session-mockup.html` is the mockup for this.
    - Using the timers is optional: without any time yet, there is a button like "Did 10 min" that enters the planned time. Minutes can also be typed with Edit time, which stops the timer, as it would otherwise add to the typed time.
    - Done and Skip open the next activity. If the timer was running, it goes on with that one, so that users can keep playing. If another activity's timer is running, that one opens instead.
    - That it opens by itself can surprise new users, so the finished activity turns green and folds up while the next one opens.
    - Starting a routine doesn't start the timer, as the user may still be tuning.
    - Skip never asks anything, but has an Undo. A skipped activity is saved with 0 minutes, even if it had a time.
    - Clicking another activity opens it without stopping the running timer. Starting another timer does stop it. An activity that is done can be opened to correct it, and stays done.
    - A running timer goes on when the page is closed, as phones often close pages in the background. It counts up to 24 hours.
- Activities can be added during a session, without changing the routine. Only those can be removed. The others can only be skipped, as removing them felt like editing a document.
- When an activity reaches its planned time, a bell rings and the timer keeps counting. It doesn't go on to the next activity. The bell is the same sound file as in practice-roulette.
- The notes from last time are the newest ones from the same routine, or if it has none, the newest ones from any session. Users may have different routines for the morning and the evening, each with its own "Warm-up". The routine they came from is always shown.
    - The downside is that newer notes from another routine aren't shown, e.g. for a piece that is practiced in both. If users miss them, add a small link like "Newer notes from Evening".
- A session keeps the id and name of its routine. The id still works after renaming the routine, and the name after deleting it.
- There are also notes for the whole session.
- There is at most one unfinished session. The Practice tab shows it instead of the routines until it's finished or discarded, also after closing the browser. It's saved on every change, so there is no Save button.
- A session needs at least one minute of practice to be finished, as forgetting to enter the time is a likely mistake. Activities at 0 minutes are saved too, to show what was skipped.
- Logging an earlier session, or changing or deleting a finished one, uses a form in the Review tab instead of the step-by-step screen, as the user already knows what they did. It shows all activities at once, without timers. Clicking a session in the list opens it.
    - For an earlier session, choosing a routine fills in the planned minutes as the time practiced, so that users only change what was different.
    - The end isn't asked for an earlier session, but worked out from the start and the minutes. Only the total of the activities is shown as time practiced, never the time between start and end.

Review tab:

- One screen with Week, Month and Year. Month is a calendar shaded by minutes, and Week and Year are bar charts. It always opens with this week. `scratch/review-mockup.html` is the mockup for this.
- At the top are the total time, the days practiced, and the average per practice day. Below the chart are the time per activity, and for a week also its sessions. A month or year doesn't list its sessions, as there would be too many: clicking a day shows only its sessions, and clicking a month opens it.
- Clicking an activity shows everything only for that one: the numbers, the chart, and all of its notes. The chart then shows when it was practiced last.
- A week starts on Monday, to keep the weekend together. The calendar of a month is different: it starts on the day that is usual in the user's region (`getFirstWeekday`), so that it looks like other calendars. The rest of the page is only in English, with US dates.
- No streaks, as they punish days of rest.

Left out on purpose:

- Saving a session as a routine. Starting a new routine from an existing one covers most of the uses.
- Totals per piece. Pieces are only mentioned in the notes. Users who want more can export their log and analyze it elsewhere.
- Scheduling, e.g. "Etudes on Tuesday". Might be considered if people ask for it.

## Notes for the next steps

The format of the saved data is described at the top of the script. Load it with `loadSaved`, which checks it first, and save it with `save`, which shows a message if the storage is full. For lists, use `loadList` and `saveList`: they are saved inside an object, e.g. `{ sessions: [...] }`, so that something can be added next to them later, such as the ids of deleted sessions for Google Drive syncing. `saveList` keeps anything in that object that it doesn't know. For the same reason, the items of a list are objects too, even the activity suggestions, which only have a name.

Things to watch out for:

- Work out a running timer from the time it was started, instead of counting ticks, as browsers slow down or stop pages in the background.
- For the same reason, the bell may not ring while a phone is locked. Keep the screen on while a timer is running, if the browser supports it.
- A session belongs to the day it started, also when it goes past midnight.
- The page may be open in two browser tabs. Saving in one must not undo what was saved in the other, which matters most for sessions. This is done with the `storage` event, and by loading the sessions again before adding one.
- A timer that was forgotten and ran for hours must be easy to correct, also after Finish was clicked (step 6).

## Steps

1. [x] Skeleton: title bar with `?` and settings, and empty tabs
2. [x] Activity suggestions in the settings
3. [x] Routines: the list with the sample routine, and adding, editing and deleting them. Also suggesting names of activities while typing, and renaming activities in routines.
4. [x] Sessions: the Start buttons for routines, starting without one, typing minutes and notes, adding and removing activities, finishing and discarding. Also renaming activities in sessions.
5. [x] Going through a session step by step, timers and the bell. Also a quick way to enter the planned time as the time practiced, for users who don't use the timers.
6. [x] Logging an earlier session, changing the start and end of a session (the end is when Finish was clicked, which is wrong if the user forgot to), and a plain list of sessions in the Review tab to open and edit them
7. [x] The rest of the Review tab: a week, month or year, with charts
8. [x] The instructions behind the `?` button

After that, each with its own plan: export and import, the installable app, moving the finished sessions to IndexedDB, and Google Drive syncing.

- Export should come early, as browsers can delete saved data, and a practice history can't be entered again.
- localStorage has room for about 5 MB, shared with the sister apps. A session with 5 activities and short notes takes about 0.85 KB, so 3 sessions a day fill it in roughly 5 years, or sooner with long notes. IndexedDB has far more room. Move the sessions there before adding Google Drive syncing, as that builds on how they are saved. Speed isn't the problem: with 10,000 sessions, checking them all takes about 10 ms on a Mac, and `findLastNotes` 2 ms.
