# Practice Log for musicians - project guide for Claude

Practice Log is a static website, hosted on Github Pages, which allows a user to plan music practice sessions, and also log them to provide a daily history of practice.

**Read the relevant section of [CLAUDE-DECISIONS.md](CLAUDE-DECISIONS.md) before changing how any of these work:** the saved data, the activity suggestions, routines, the current session with its timers and notes from last time, logging and changing sessions, the Review tab, or backup files and reports. It explains how they work and why, including what was left out on purpose.

## Structure of the project and architectural principles

- Project is hosted at git@github.com:adevine/practice-log.git
- Project is deployed through Github Pages. Every commit and push to main results in a new deployment. A sister repo, adevine.github.io, is the root project for the Github Pages account. Note that project uses a CNAME of www.alexdevine.com, so when this repo is deployed it becomes accessible at https://www.alexdevine.com/practice-log.
- There are sister projects practice-roulette, violin-tuner and call-and-response (and potentially others as they ar added). The general structure, style themes and layout should match the sister projects.
- It only contains static content. The whole app is in a single page, index.html, which should contain simple, easy-to-read HTML, basic Javascript and CSS. Only the code that is shared with a sister project has its own file, `google-drive.js`. At some point a manifest.webmanifest and service-worker.js make it installable as an app.
- User-entered data is saved in the browser: the finished sessions in IndexedDB, and everything else in localStorage. Users will also be able to connect their Google Drive, and then both are synced with it. This only uses the client-side library https://accounts.google.com/gsi/client, so no server is needed, and a very narrow scope, https://www.googleapis.com/auth/drive.appdata, which only gives access to the app's own hidden folder.
- The privacy policy is privacy-practicelog.html in the adevine.github.io repo. Update it if the app starts storing or sending anything new.

## Principles

- Again, simple, static structure. HTML content is 4-spaced indented, with appropriate comments.
- **The code must be easy for humans to read, and descriptive names matter most for that.** This goes for functions, their arguments, globals and constants. Someone who sees only a call, without the function's comment or the code around it, should be able to tell what it does and to what.
    - If something is saved or loaded, say where: localStorage, IndexedDB, Google Drive or a file. So not `save`, but `saveToLocalStorage`.
    - Say which thing or part of the page it's about. `showTime` could be any time, and `startPage` doesn't say what happens. The same goes for arguments: `clickedButton` instead of `button`, or `routineId` instead of `id`, if it isn't obvious.
    - Keep a balance: about 2 to 5 words are usually enough. Leave out what adds nothing, and explain the details in the comment.
    - Short names are fine where the context is always visible: the functions of an object, as in `googleDrive.findFiles()`, and variables that are only used within a few lines.
    - A name that was clear can become too generic when something similar is added, e.g. a second place for saving. Rename the old one then too.
- No build step. Pushing to Github alone is enough to trigger a deploy.
- No new dependencies, frameworks or services without asking first.
- Tests are in the `tests` folder, and use only Node's built-in test runner and Chrome (and potentially Safari, too). Run them all with `node --test` after every change to index.html or service-worker.js, and add tests for new features. See tests/README.md.
- `scratch` is the folder we use for experiments, brainstorming and tests. It is in .gitignore.
- No special dashes anywhere (i.e. endash or emdash). Just use hyphens instead.
- **Keep `google-drive.js` the same in this project and in practice-roulette.** It has the generic code for connecting to Google Drive. Make every change to it in both, and run the tests of both. Anything that is only for one app belongs in that app's index.html. The same goes for `tests/fake-google.js`. A test here fails if they differ.
- Files that shouldn't be on the website (tests and these notes) are listed in `_config.yml`.
- Browser storage is shared with the sister apps. localStorage, IndexedDB and the Cache API belong to the whole origin (https://www.alexdevine.com), not to a path, so /violin-tuner/, /practice-roulette/ and /call-and-response/ see the same data. Therefore:
    - Prefix all NEW storage names with `practiceLog`, e.g. a localStorage key `practiceLog.someKey`.
    - Never clear storage wholesale (e.g. `localStorage.clear()`), as that would delete the other apps' data too.

## Security rules

Routines and sessions can come from someone else, through an import or later Google Drive, so never trust them. Code running in our page would have access to the Drive token and the data of all the sister apps.

- Show anything the user can enter or import (names of activities and routines, notes) with `textContent` or `value`, never by putting it into HTML or into an `onclick`.
- Check saved and imported data before using it: the right fields, types and ranges. Never overwrite saved data that isn't recognized.
- If we ever make links clickable, e.g. in notes, only allow `http:` and `https:`, checked when showing the link as well as when saving it. Open links with `rel="noopener noreferrer"`.
- If we ever allow files to be attached or imported, follow the security rules in practice-roulette's CLAUDE.md.

## Status

Keep this section short: only what is in progress, and ideas for later. The plan for a larger feature gets its own file while it's being built (`CLAUDE-PLAN-<feature>.md`, also listed in `_config.yml`). When it's finished, move the decisions worth keeping to CLAUDE-DECISIONS.md, without the steps and commits, and delete the plan.

In progress: Google Drive syncing, see [CLAUDE-PLAN-drive-sync.md](CLAUDE-PLAN-drive-sync.md).

Next, with its own plan:

- The installable app. Copy the rules for this from the sister projects to this file, e.g. that new files must be added to `FILES` in service-worker.js.

Ideas for later:

- A printable summary of a week or month, for the student's teacher. Its button goes below Reports in the "Backup and reports" dialog.
- Saving a single routine in a file, e.g. for a teacher to share with students. Backup files and importing them would already work for this.
- Support practice strategies from "Learn Faster, Perform Better" by Molly Gebrian, such as interleaving and spacing, so that it's more than a time tracker.
