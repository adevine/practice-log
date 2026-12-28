// Installing the page as an app (manifest.webmanifest), and using it offline (service-worker.js)

import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startFakeDrive } from './fake-drive.mjs';
import { openBrowser, REPO_FOLDER } from './helpers.mjs';

const SAVED_DATA = {
    routines: JSON.stringify({ routines: [{ id: 'a', name: 'Morning', activities: [{ name: 'Scales', minutes: 10 }] }] }),
    sessions: JSON.stringify({ sessions: [{
        id: '1', start: '2025-03-05T08:00:00.000Z', end: '2025-03-05T08:30:00.000Z', routine: null, notes: 'earlier',
        activities: [{ name: 'Scales', plannedMinutes: 10, seconds: 600, notes: '' }]
    }] })
};

// Opens the page, and waits until its service worker has saved copies of the app's files
async function openInstalledPage(page, savedData = {}) {
    await page.openWith(savedData);
    await page.waitFor(() => navigator.serviceWorker.controller?.state === 'activated');
}

test('installing the page as an app', async t => {
    const page = await openBrowser(t);
    await openInstalledPage(page);
    await page.checkEqual('Chrome can install it', await page.getInstallProblems(), []);

    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_FOLDER, 'manifest.webmanifest')));
    const sizes = await page.run(icons => Promise.all(icons.map(async ({ src }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
    })), manifest.icons);
    await page.checkEqual('the icons have the right sizes', sizes, manifest.icons.map(({ sizes }) => sizes));
    const names = await page.run(() => [document.title, document.querySelector('meta[name=apple-mobile-web-app-title]').content]);
    await page.checkEqual('it has the same name everywhere', [manifest.name, ...names], Array(3).fill(manifest.short_name));
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('saved copies of the app\'s files', async t => {
    const page = await openBrowser(t);
    await openInstalledPage(page);
    const missingFiles = await page.run(async () => {
        const manifest = await (await fetch('manifest.webmanifest')).json();
        const addresses = [
            location.href,
            ...[...document.querySelectorAll('link[href], script[src], img[src], audio[src]')].map(({ href, src }) => href ?? src),
            ...manifest.icons.map(({ src }) => new URL(src, location).href)
        ].filter(address => new URL(address).origin === location.origin);
        const saved = (await (await caches.open('practiceLog')).keys()).map(({ url }) => url);
        return addresses.filter(address => !saved.includes(address));
    });
    await page.checkEqual('every file the page uses is saved', missingFiles, []);
    await page.checkEqual('they are stored under the app\'s own name', await page.run(() => caches.keys()), ['practiceLog']);

    // as if the page was changed on the server since the copy was saved
    await page.run(async () => (await caches.open('practiceLog')).put(location.href, new Response('old version')));
    await page.reload();
    await page.checkEqual('the newest page is shown when online', await page.text('h1'), 'Practice Log');
    await page.waitFor(async () => (await (await caches.match(location.href)).text()).includes('<h1>Practice Log</h1>'));
    await page.check('the saved copy is replaced by the newest page', true);
});

test('using the app offline', async t => {
    const drive = await startFakeDrive();
    t.after(drive.stop);
    const page = await openBrowser(t, { drive });
    await openInstalledPage(page, {
        ...SAVED_DATA, driveToken: 'test-token', driveTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
    });
    await page.waitFor(() => !isSyncingWithDrive);
    const getNotesInDrive = () => JSON.parse(drive.getContents('test-practice-log.json')[0]).sessions.map(({ notes }) => notes);

    page.goOffline();
    await page.setUpFakeGoogle({ isReachable: false });
    await page.runBeforeOpening('window.isOffline = true;');
    await page.reload();
    await page.waitFor(() => !isSyncingWithDrive && googleDrive.getScriptState() === 'failed');
    await page.checkEqual('the routines and sessions are there', [await page.text('.routine-name'), await page.run(() => finishedSessions.length)], ['Morning', 1]);
    await page.checkEqual('the images are too', await page.run(() => [...document.images].filter(({ naturalWidth }) => naturalWidth === 0).length), 0);

    await page.click('#routineList .solid-btn');
    await page.type('#sessionNotes', 'offline');
    await page.click('.done-btn');
    await page.click('#finishSessionBtn');
    await page.checkEqual('a session can be finished', (await page.getSavedSessions()).map(({ notes }) => notes).sort(), ['earlier', 'offline']);
    await page.checkEqual('it isn\'t in Google Drive yet', getNotesInDrive(), ['earlier']);
    await page.waitFor(() => document.getElementById('bellSound').duration > 0);
    const isBellRinging = await page.run(async () => {
        const bell = document.getElementById('bellSound');
        await bell.play();
        return !bell.paused;
    });
    await page.check('the bell rings', isBellRinging);

    await page.setUpFakeGoogle();
    await page.run(() => {
        window.isOffline = false;
        window.dispatchEvent(new Event('online'));
    });
    await page.waitFor(() => !isSyncingWithDrive && !hasUnsyncedChanges());
    await page.checkEqual('it\'s synced once the device is online again', getNotesInDrive().sort(), ['earlier', 'offline']);
    await page.checkEqual('nothing from Google is in the saved copies', await page.run(async () =>
        (await (await caches.open('practiceLog')).keys()).map(({ url }) => url).filter(url => new URL(url).origin !== location.origin)), []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});
