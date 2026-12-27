# Practice Log - how things work, and why

Decisions that aren't obvious from the code, by feature. The ground rules are in [CLAUDE.md](CLAUDE.md), and the history is in git. Keep this up to date when a decision changes, but don't describe what the code already makes clear.

## Structure and words

- There are only two tabs, Practice and Review. A routine and a logged session are both a list of activities with minutes, so they don't need separate sections. The interface should stay simple and uncluttered.
- What other apps might call a template is a "routine". Always use that word on the page.
- The parts of a routine or session are "activities", not "tasks", as a task sounds like something to finish once and tick off. Use that word in the code too.
- The page is only in English, with US dates. The one exception is the calendar in the Review tab, see below.
- It should work on phones and tablets that are a few years old, as many students practice with those: back to about iOS 15.4, although that isn't tested. That's why there is a `groupBy()` instead of the browser's own `Map.groupBy()`, which needs iOS 17.4. Newer features are fine if the page also works without them, such as keeping the screen on.

Left out on purpose:

- Saving a session as a routine. Starting a new routine from an existing one covers most of the uses.
- Totals per piece. Pieces are only mentioned in the notes. Once there is an export, users who want more can analyze their log elsewhere.
- Scheduling, e.g. "Etudes on Tuesday". Might be considered if people ask for it.
- Streaks, as they punish days of rest.

## Saved data

- The format is described at the top of the script. Load it with `loadSaved`, which checks it first, and save it with `save`, which shows a message if the storage is full.
- For lists, use `loadList` and `saveList`. They are saved inside an object, e.g. `{ sessions: [...] }`, so that something can be added next to them later, such as the ids of deleted sessions for Google Drive syncing. `saveList` keeps anything in that object that it doesn't know. For the same reason, the items of a list are objects too, even the activity suggestions, which only have a name.
- The page may be open in two browser tabs, and saving in one must not undo what was saved in the other. This is done with the `storage` event, and by loading the sessions again before changing the list.
- localStorage has room for about 5 MB, shared with the sister apps. A session with 5 activities and short notes takes about 0.85 KB, so 3 sessions a day fill it in roughly 5 years, or sooner with long notes. So the finished sessions should move to IndexedDB at some point, before Google Drive syncing is added, as that builds on how they are saved.
- Speed isn't a reason for that: with 10,000 sessions, checking them all takes about 10 ms on a Mac, and `findLastNotes` 2 ms. With 5,000 sessions, showing a year in the Review tab takes 24 ms.

## Activities and their suggestions

- Activities have no screen of their own. Their names are typed freely, with suggestions that can be edited in the settings. The suggestions help users to keep using the same name, as the Review tab adds up the time by name.
- Names are the same if only upper and lower case differ (`isSameName`).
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

- It always opens with this week, as that answers "how is it going?" and shows the latest sessions.
- A month or year doesn't list its sessions, as there would be too many. Clicking a day shows them, and clicking a month opens it.
- Clicking an activity shows everything only for that one: the numbers, the chart and its notes. The chart then also shows when it was last practiced, which is a first step towards practice strategies such as spacing.
- A session belongs to the day it started, also when it goes past midnight.
- Weeks start on Monday, to keep the weekend together. The calendar of a month is different on purpose: it starts on the day that is usual in the user's region (`getFirstWeekday`), so that it looks like other calendars.
