// Connecting to Google Drive and disconnecting it, in the Backup dialog. This uses a fake Google, see fake-google.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, REPO_FOLDER } from './helpers.mjs';

const IN_AN_HOUR = 60 * 60 * 1000;

// Opens the page, with a token that was saved before if it's given with the milliseconds until it expires
async function open(page, expiresIn = null) {
    await page.openWith(expiresIn === null ? {} : {
        driveToken: 'old-token',
        driveTokenExpiresAt: new Date(Date.now() + expiresIn).toISOString()
    });
}

// Opens the dialog, and waits until Google's script was loaded or that has failed
async function openDialog(page) {
    await page.click('#backupBtn');
    await page.waitFor(() => ['loaded', 'failed'].includes(googleDrive.getScriptState()));
}

// what the dialog shows about Google Drive: the state, and the buttons that can be clicked
const getDialog = page => page.run(() => ({
    state: googleDrive.getState(),
    buttons: ['connectDriveBtn', 'disconnectDriveBtn'].map(id => document.getElementById(id))
        .filter(button => button.checkVisibility() && !button.disabled).map(button => button.textContent.trim())
}));
const getProblem = page => page.run(() => {
    const problem = document.getElementById('driveProblem');
    return problem.checkVisibility() ? problem.textContent : '';
});
const getSavedToken = page => page.run(() => localStorage.getItem('practiceLog.driveToken'));
const isScriptLoaded = page => page.run(() => googleDrive.getScriptState() !== 'notLoaded');

test('connecting and disconnecting Google Drive', async t => {
    const page = await openBrowser(t);
    await page.setUpFakeGoogle();
    await open(page);
    await page.checkEqual('Google\'s script isn\'t loaded when the page opens', await isScriptLoaded(page), false);
    await openDialog(page);
    await page.checkEqual('it can be connected in the dialog', await getDialog(page), { state: 'disconnected', buttons: ['Connect Google Drive'] });
    await page.checkEqual('the app only asks for its own hidden folder', await page.run(() => fakeGoogle.configs.map(({ scope }) => scope)),
        ['https://www.googleapis.com/auth/drive.appdata']);
    await page.checkEqual('no popup opens by itself', await page.run(() => fakeGoogle.popups.length), 0);

    await page.run(() => { fakeGoogle.answer = 'wait'; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('nothing can be clicked while the popup is open', await getDialog(page), { state: 'connecting', buttons: [] });
    await page.run(() => fakeGoogle.answerPopup('allow'));
    await page.checkEqual('it\'s connected after that', await getDialog(page), { state: 'connected', buttons: ['Disconnect'] });
    await page.checkEqual('Google only asks the user something if it has to', await page.run(() => fakeGoogle.popups), [{ prompt: '' }]);
    const minutes = await page.run(() => (Date.parse(localStorage.getItem('practiceLog.driveTokenExpiresAt')) - Date.now()) / 60000);
    await page.check('the token is saved with the time it expires', minutes > 59 && minutes < 60);

    await page.reload();
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await page.checkEqual('it\'s still connected when the page opens again, without a popup',
        await page.run(() => [googleDrive.getState(), fakeGoogle.popups.length]), ['connected', 0]);

    await openDialog(page);
    page.acceptDialogs = false;
    await page.click('#disconnectDriveBtn');
    await page.checkEqual('Disconnect asks first', [page.dialogs.length, await getSavedToken(page)], [1, 'test-token-1']);
    page.acceptDialogs = true;
    await page.click('#disconnectDriveBtn');
    await page.checkEqual('it can be connected again after that', await getDialog(page), { state: 'disconnected', buttons: ['Connect Google Drive'] });
    await page.checkEqual('Google knows that the app has no access any more', await page.run(() => fakeGoogle.revokedTokens), ['test-token-1']);
    await page.checkEqual('nothing about it is left in the browser',
        await page.run(() => Object.keys(localStorage).filter(key => key.includes('drive'))), []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('access to Google Drive that has expired', async t => {
    const page = await openBrowser(t);
    await page.setUpFakeGoogle();
    await open(page, -1000);
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await page.checkEqual('no popup opens by itself', await page.run(() => fakeGoogle.popups.length), 0);
    await openDialog(page);
    await page.checkEqual('the user can reconnect or disconnect', await getDialog(page), { state: 'expired', buttons: ['Reconnect', 'Disconnect'] });
    await page.run(() => { fakeGoogle.answer = 'close'; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('closing the popup changes nothing', [await getDialog(page), await getProblem(page)],
        [{ state: 'expired', buttons: ['Reconnect', 'Disconnect'] }, '']);
    await page.run(() => { fakeGoogle.answer = 'allow'; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('Reconnect gets a new token', [await getDialog(page), await getSavedToken(page)],
        [{ state: 'connected', buttons: ['Disconnect'] }, 'test-token-2']);

    await open(page, -1000);
    await openDialog(page);
    await page.run(() => { fakeGoogle.answer = 'error'; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('the user can try again after an error', await getDialog(page), { state: 'expired', buttons: ['Reconnect', 'Disconnect'] });
    await page.run(() => { fakeGoogle.answer = 'deny'; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('not giving access again disconnects', [await getDialog(page), await getSavedToken(page)],
        [{ state: 'disconnected', buttons: ['Connect Google Drive'] }, null]);

    await open(page, 30 * 1000);
    await page.checkEqual('a token that is about to expire isn\'t used either', await page.run(() => googleDrive.getState()), 'expired');
    await open(page, IN_AN_HOUR);
    await page.checkEqual('one that works longer is', await page.run(() => googleDrive.getState()), 'connected');
    await page.run(() => localStorage.setItem('practiceLog.driveTokenExpiresAt', 'nonsense'));
    await page.checkEqual('a time that isn\'t recognized counts as expired', await page.run(() => googleDrive.getState()), 'expired');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the names of files in Google Drive', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    await page.checkEqual('they are different on localhost, so that tests never change real data',
        await page.run(() => [getDriveFileName('a.json'), ...['localhost', '127.0.0.1', '[::1]', 'www.alexdevine.com'].map(host => getDriveFileName('a.json', host))]),
        ['test-a.json', 'test-a.json', 'test-a.json', 'test-a.json', 'a.json']);
});

test('problems with connecting to Google Drive', async t => {
    const page = await openBrowser(t);
    await page.setUpFakeGoogle();
    await open(page);
    await openDialog(page);
    const canConnect = { state: 'disconnected', buttons: ['Connect Google Drive'] };
    const failed = 'Google Drive could not be connected. Please try again.';
    for (const [name, answer, problem] of [
        ['closing the popup', 'close', ''],
        ['not giving access', 'deny', ''],
        ['an error from Google', 'error', failed],
        ['a token that gives no access to Drive', 'allowWithoutScope', failed]
    ]) {
        await page.run(answer => { fakeGoogle.answer = answer; }, answer);
        await page.click('#connectDriveBtn');
        await page.checkEqual(name, [await getDialog(page), await getProblem(page), await getSavedToken(page)], [canConnect, problem, null]);
    }

    await page.reload();
    await page.run(() => googleDrive.loadScript());
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    // there was no click since the page opened, so the popup is blocked
    await page.run(() => { document.getElementById('backupDialog').showModal(); return connectDrive(); });
    await page.checkEqual('a popup that is blocked', [await getDialog(page), await getProblem(page)],
        [canConnect, 'Your browser blocked the window from Google. Please allow pop-ups for this website, and try again.']);
    await page.click('#closeBackupBtn');
    await openDialog(page);
    await page.checkEqual('the message is gone when the dialog is opened again', await getProblem(page), '');

    await page.run(() => { fakeGoogle.answer = 'allow'; });
    await page.run(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.click('#connectDriveBtn');
    await page.checkEqual('a full storage', [await getDialog(page), await getProblem(page)], [canConnect, failed]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('connecting to Google Drive while offline', async t => {
    const page = await openBrowser(t);
    await page.setUpFakeGoogle({ isReachable: false });
    await open(page);
    await openDialog(page);
    const unreachable = 'Google can\'t be reached. Please check your internet connection.';
    await page.checkEqual('it can\'t be connected, and a message says why', [await getDialog(page), await getProblem(page)],
        [{ state: 'disconnected', buttons: [] }, unreachable]);
    await page.setUpFakeGoogle();
    await page.run(() => { window.dispatchEvent(new Event('online')); });
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await page.checkEqual('it can be connected once the device is online', [await getDialog(page), await getProblem(page)],
        [{ state: 'disconnected', buttons: ['Connect Google Drive'] }, '']);

    await page.setUpFakeGoogle({ isReachable: false });
    await page.reload();
    await openDialog(page);
    await page.click('#closeBackupBtn');
    await page.setUpFakeGoogle();
    await openDialog(page);
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await page.checkEqual('or by opening the dialog again', await getDialog(page), { state: 'disconnected', buttons: ['Connect Google Drive'] });
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('connecting to Google Drive in another browser tab', async t => {
    const page = await openBrowser(t);
    await page.setUpFakeGoogle();
    await open(page);
    await openDialog(page);
    await page.run(async inAnHour => {
        const frame = document.createElement('iframe');
        frame.src = '/blank';
        document.body.append(frame);
        await new Promise(resolve => frame.onload = resolve);
        frame.contentWindow.localStorage.setItem('practiceLog.driveTokenExpiresAt', new Date(Date.now() + inAnHour).toISOString());
        frame.contentWindow.localStorage.setItem('practiceLog.driveToken', 'other-token');
        await new Promise(resolve => setTimeout(resolve, 200));
    }, IN_AN_HOUR);
    await page.checkEqual('this one is connected too', await getDialog(page), { state: 'connected', buttons: ['Disconnect'] });
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

// The sister apps are only there on Alex's computer, next to this one
for (const fileName of ['google-drive.js', 'tests/fake-google.js']) {
    const otherCopy = path.join(REPO_FOLDER, '../practice-roulette', fileName);
    test(`${fileName} is the same as in practice-roulette`, { skip: !fs.existsSync(otherCopy) && 'there is no copy' }, () => {
        const [ours, theirs] = [path.join(REPO_FOLDER, fileName), otherCopy].map(file => fs.readFileSync(file, 'utf8'));
        assert.ok(ours === theirs, 'Copy the newer one over the other, and run the tests of both projects');
    });
}
