# Plan: the first version of Practice Log

Features are built one at a time, and the Practice tab is finished before the Review tab is filled in. See CLAUDE.md for what happens to this file when it's done.

`scratch/ui-mockup.html` is the clickable mockup this is based on. It's only on Alex's computer (scratch is in .gitignore), and is throwaway code: use it for the layout, not as a start for the real code.

## Decided

Structure:

- There are only two tabs, Practice and Review. A routine and a logged session are both a list of tasks with minutes, so they don't need separate sections. The page always opens with the Practice tab.
- What other apps might call a template is a "routine". Always use that word on the page.
- Tasks have no screen of their own. Their names are typed freely, with suggestions. The suggestions start with a default list, which the user can edit in the settings (the gear button).

Practice tab:

- It starts with the list of routines, each with Start and Edit. Below it: New routine, Start without a routine, and Log a session from earlier.
- During a session, every task has a play button, the time practiced, the planned time and notes. Starting one task's timer pauses the others. Minutes can also be typed, so using the timers is optional.
- Tasks can be added and removed during a session, without changing the routine. A skipped task stays at 0 minutes.
- Opening a task shows the notes from the last time it was practiced.
- When a task reaches its planned time, a bell rings and the timer keeps counting. It doesn't go on to the next task.
- There are also notes for the whole session.
- Editing an old session uses the same screen. Any session can be saved as a routine.

Review tab:

- One screen with Week, Month and Year. Month is a calendar shaded by minutes, and Week and Year are bar charts.
- Below it are the total time, the days practiced, the average per practice day, the time per task, and the sessions. Clicking a day shows only its sessions, and clicking a task shows all of its notes.
- No streaks, as they punish days of rest.

Left out on purpose:

- Totals per piece. Pieces are only mentioned in the notes. Users who want more can export their log and analyze it elsewhere.
- Scheduling, e.g. "Etudes on Tuesday". Might be considered if people ask for it.

## Proposed, to be confirmed when we get there

Data in localStorage:

- `practiceLog.taskSuggestions`: `["Scales", ...]`
- `practiceLog.routines`: `[{ id, name, tasks: [{ name, minutes }] }]`
- `practiceLog.sessions`: `[{ id, start, end, notes, tasks: [{ name, plannedMinutes, seconds, notes }] }]`
- `practiceLog.currentSession`: the session in progress, so that it survives a reload or a closed tab.

Things to watch out for:

- Work out a running timer from the time it was started, instead of counting ticks, as browsers slow down or stop pages in the background.
- For the same reason, the bell may not ring while a phone is locked. Keep the screen on while a timer is running, if the browser supports it.
- A session belongs to the day it started, also when it goes past midnight.
- A timer that was forgotten and ran for hours must be easy to correct.

## Steps

1. [x] Skeleton: title bar with `?` and settings, and empty tabs
2. [ ] Task suggestions in the settings
3. [ ] Routines: the list, and adding, editing and deleting them
4. [ ] Sessions: starting, typing minutes and notes, adding and removing tasks, finishing and discarding
5. [ ] Timers and the bell
6. [ ] Logging an earlier session, and a plain list of sessions in the Review tab to open and edit them
7. [ ] The rest of the Review tab
8. [ ] The instructions behind the `?` button

After that, each with its own plan: export and import, the installable app, and Google Drive syncing. Export should come early, as browsers can delete saved data, and a practice history can't be entered again.
