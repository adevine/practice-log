# Plan: the installable app

Practice Log can be installed as an app, with its own icon, in its own window, and it also opens without internet. See CLAUDE.md for what happens to this file when it's done.

## Why it matters more here than in the sister apps

- Students practice with a phone or tablet on the music stand, often where the Wi-Fi is bad.
- Safari deletes everything a website has saved after 7 days of using Safari without visiting that website (https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). Only days when Safari is used count, so a tablet that stays in a drawer is safe. But a student without Google Drive who doesn't practice for a while, and keeps browsing on the same phone, could lose their whole history. Apps on the home screen aren't part of Safari and count their own days, so Apple doesn't expect them to lose their data.

## The same as in the sister apps

- `manifest.webmanifest`, `service-worker.js` and the tags in the head are copied from practice-roulette and adapted. The icons are already there.
- The service worker is "network first": with internet, every file is fetched fresh, so a push reaches everyone right away, and there are no version numbers to update. The saved copies are only used without internet.
- Its cache is named `practiceLog`, as all apps on www.alexdevine.com share their caches.
- The name is "Practice Log" everywhere, which is short enough for below an icon.
- There is no install button on the page. The instructions say how to install it.

## What is different here

Choices to review:

1. **Messages that ask to reload the page.** There are three: when the sessions can't be loaded, and when a backup file or the file in Google Drive is from a newer version. An installed iPhone app has no reload button. In the installed app, they say "close this app and open it again" instead.
2. **Asking the browser to keep the data** (`navigator.storage.persist()`). We left this out because Firefox shows a question about it. In an installed app, it can be done without surprising anyone: Safari and Chrome decide by themselves, and being installed counts in favor. So only do it there. If the browser says no, nothing changes.
3. **Instructions.** One more bullet, in the style of practice-roulette's: "To install Practice Log as an app, use your browser's menu, or in Safari its Share button. On iPhones and iPads, and with Safari on a Mac, the app starts empty. To bring your practice log over, connect both to Google Drive, or save a backup file in the browser and import it in the app."

On iPhones and iPads, and with "Add to Dock" on a Mac, the app has its own storage, separate from Safari:

- With Google Drive, users only have to connect it in the app too. The untouched sample routine is then replaced by their own routines, and nothing is asked.
- A session in progress doesn't move, as it isn't synced or in a backup file. It has to be finished first. That's rare enough to leave out of the instructions.
- In Chrome, the app and the browser share their data, so there is nothing to do.

Without internet:

- Everything works except Google Drive. What was changed is synced once the device is online again, or the next time something is saved if the access has expired. This already works and has tests.
- Requests to Google don't go through the service worker, so nothing from Google Drive is in the cache.

The privacy policy doesn't need to change, as the service worker only saves copies of the app's own files, and nothing that the user enters.

## Tests

- Copied from practice-roulette's `app.test.mjs`: Chrome can install the page, the icons have the right sizes, every file the page uses is saved, a new version replaces the saved copy, and the cache has the right name.
- Without internet: the page opens with its routines and sessions, a session can be finished, the bell can ring, and the session is synced once the device is online again.
- The messages and asking to keep the data, in the installed app and in a normal tab.
- Alex tries it on an iPhone, as no test can do that. Most of it works in the installed practice-roulette, but these are new here:
    - Google's window opens by itself after Finish when the access has expired. Others have reported problems with such windows in installed iPhone apps. If it doesn't work, the session is still saved, and Reconnect in the dialog may work.
    - The screen stays on while a timer is running. This didn't work in installed apps on older iPhones (https://bugs.webkit.org/show_bug.cgi?id=254545), and is said to be fixed in iOS 18.4. The time is still right if the screen turns off, but the bell may not ring.
    - Saving and importing a backup file, and the bell.

## Steps

Each is reviewed before it's committed.

1. [x] The manifest, the service worker and the tags in the head, with tests. Add the rule about `FILES` to CLAUDE.md, and the new test file to tests/README.md.
2. [x] The messages about reloading, and asking the browser to keep the data.
3. [ ] The instructions. Then push, and Alex installs it on an iPhone and tries the list above.
4. [ ] Move the decisions to CLAUDE-DECISIONS.md, including any limits found on the iPhone.

## Left out on purpose

- A button or banner on the page for installing. It only works in Chrome and similar browsers, and would be one more thing on the page.
- Reminders to practice, as sending them needs a server.
- A time limit for a very slow connection, after which the saved copy is used. The sister apps don't have it either. If opening the app turns out to be slow with bad Wi-Fi, consider it for all four.
