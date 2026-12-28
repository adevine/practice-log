// Syncing with Google Drive, with a fake Google and a fake Drive. Several tests use two browsers, like a user with two devices.

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';
import { startFakeDrive } from './fake-drive.mjs';

const FILE_NAME = 'test-practice-log.json';
const EARLIER = '2025-03-05T08:00:00.000Z';
const IN_AN_HOUR = 60 * 60 * 1000;

const createRoutine = (id, name, changedAt) => ({ id, name, changedAt, activities: [{ name: 'Scales', minutes: 10 }] });
const createSession = (id, notes, changedAt) => ({
    id, start: `2025-03-04T16:${id.padStart(2, '0')}:00.000Z`, end: '2025-03-04T17:00:00.000Z', changedAt, routine: null, notes,
    activities: [{ name: 'Scales', plannedMinutes: 0, seconds: 600, notes: '' }]
});
const createFile = (lists, other = {}) => JSON.stringify({ app: 'practiceLog', version: 1, driveVersion: 1,
    activitySuggestions: [], routines: [], sessions: [], deleted: [], ...lists, ...other });

async function startDrive(t) {
    const drive = await startFakeDrive();
    t.after(drive.stop);
    return drive;
}

// Opens the page with the given lists, and with access to Google Drive unless expiresIn is null, in milliseconds
async function open(page, lists = {}, expiresIn = IN_AN_HOUR) {
    const saved = Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, JSON.stringify({ [name]: list })]));
    if (expiresIn !== null) {
        Object.assign(saved, { driveToken: 'test-token', driveTokenExpiresAt: new Date(Date.now() + expiresIn).toISOString() });
    }
    await page.openWith(saved);
    page.dialogs.length = 0;
    await waitForSync(page);
}

const waitForSync = page => page.waitFor(() => !isSyncingWithDrive && googleDrive.getState() !== 'connecting');

// Syncs as if the user came back to the page
async function sync(page) {
    await page.run(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitForSync(page);
}

// what is in a browser, e.g. { routines: ['Morning'], sessions: ['good'], activitySuggestions: ['Scales'] }, without the defaults
const getLists = page => page.run(async () => ({
    routines: loadRoutinesFromLocalStorage().map(({ name }) => name).sort(),
    sessions: (await testDatabase.read()).map(({ notes }) => notes).sort(),
    activitySuggestions: loadSuggestionsFromLocalStorage().map(({ name }) => name).sort()
}));
const getInDrive = drive => drive.getContents(FILE_NAME).map(text => JSON.parse(text));
const takeRequests = drive => drive.requests.splice(0).filter(action => action !== 'start upload');

const getDialog = async page => ({
    text: (await page.text('#driveText')).replace(/ at \d+:\d\d.[AP]M/, ' at TIME'),
    problem: await page.run(() => document.getElementById('driveProblem').hidden ? '' : document.getElementById('driveProblem').textContent)
});
const hasDot = page => page.run(() => document.getElementById('backupBtn').classList.contains('has-warning'));

const SYNCED = { text: 'Connected to your Google Drive. Last synced today at TIME.', problem: '' };
const UNSYNCED = 'Your latest changes aren\'t in your Google Drive yet.';

async function renameRoutine(page, index, name) {
    await page.run(() => selectTab('practice'));
    await page.run(index => openRoutineEditor(routines[index]), index);
    await page.type('#routineName', name);
    await page.click('#saveRoutineBtn');
}

async function deleteRoutine(page, index) {
    await page.run(() => selectTab('practice'));
    await page.run(index => openRoutineEditor(routines[index]), index);
    await page.click('#deleteRoutineBtn');
}

test('connecting two devices', async t => {
    const drive = await startDrive(t);
    const [laptop, phone] = [await openBrowser(t, { drive }), await openBrowser(t, { drive })];
    const lists = { routines: [createRoutine('a', 'Morning')], activitySuggestions: [{ name: 'Scales' }], sessions: [createSession('1', 'one'), createSession('2', 'two', EARLIER)] };
    await open(laptop, lists, null);
    await laptop.checkEqual('nothing is sent before the user connects', drive.requests, []);
    await laptop.click('#backupBtn');
    await laptop.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await laptop.click('#connectDriveBtn');
    await waitForSync(laptop);
    await laptop.checkEqual('connecting saves everything in one file', getInDrive(drive), [JSON.parse(createFile(lists))]);
    await laptop.checkEqual('in the hidden folder', [...drive.files.values()].map(({ parents }) => parents), [['appDataFolder']]);
    await laptop.checkEqual('the dialog says so', await getDialog(laptop), SYNCED);

    await open(phone, {}, null);
    await phone.click('#backupBtn');
    await phone.waitFor(() => googleDrive.getScriptState() === 'loaded');
    takeRequests(drive);
    await phone.click('#connectDriveBtn');
    await waitForSync(phone);
    const expected = { routines: ['Morning'], sessions: ['one', 'two'], activitySuggestions: ['Scales'] };
    await phone.checkEqual('a new device gets everything, without the sample routine, and without any question', [await getLists(phone), phone.dialogs], [expected, []]);
    await phone.checkEqual('it\'s on the page too', [await phone.text('#routineList .routine-name'), await phone.run(() => [routines.length, finishedSessions.length, activitySuggestions.length])],
        ['Morning', [1, 2, 1]]);
    await phone.checkEqual('it saves nothing, as nothing is different', takeRequests(drive), ['list', `download ${FILE_NAME}`]);
    await sync(phone);
    await phone.checkEqual('after that, it only looks whether the file has changed', takeRequests(drive), ['list']);

    // and once more with a device that has its own sessions
    await open(phone, { routines: [createRoutine('b', 'Evening')], sessions: [createSession('3', 'three'), createSession('2', 'older')], activitySuggestions: [] });
    const all = { routines: ['Evening', 'Morning'], sessions: ['one', 'three', 'two'], activitySuggestions: ['Scales'] };
    await phone.checkEqual('a device that was used before keeps its own things', await getLists(phone), all);
    await sync(laptop);
    await laptop.checkEqual('and the other one gets them', await getLists(laptop), all);
    takeRequests(drive);
    for (const page of [phone, laptop, phone, laptop]) {
        await sync(page);
    }
    await laptop.checkEqual('they don\'t keep saving the lists in their own order', takeRequests(drive), ['list', 'list', 'list', 'list']);
    await laptop.checkEqual('there are no errors in the page', [...laptop.errors, ...phone.errors], []);
});

test('changes on two devices', async t => {
    const drive = await startDrive(t);
    const [laptop, phone] = [await openBrowser(t, { drive }), await openBrowser(t, { drive })];
    const lists = { routines: [createRoutine('a', 'Morning'), createRoutine('b', 'Evening')], activitySuggestions: [{ name: 'Scales' }, { name: 'Etudes' }],
        sessions: [createSession('1', 'one'), createSession('2', 'two')] };
    await open(laptop, lists);
    await open(phone);
    takeRequests(drive);

    await renameRoutine(laptop, 0, 'Quick');
    await waitForSync(laptop);
    await laptop.checkEqual('saving a routine syncs right away', takeRequests(drive), ['list', `download ${FILE_NAME}`, `update ${FILE_NAME}`]);
    await deleteRoutine(laptop, 1);
    await laptop.openTab('Review');
    await laptop.run(() => openSessionForm(finishedSessions[0]));
    await laptop.click('#deleteSessionBtn');
    await waitForSync(laptop);
    await sync(phone);
    await phone.checkEqual('the other device gets the change, and what was deleted is gone', await getLists(phone),
        { routines: ['Quick'], sessions: ['two'], activitySuggestions: ['Etudes', 'Scales'] });
    await phone.checkEqual('also on the page', await phone.run(() => [routines.map(({ name }) => name), finishedSessions.length, document.querySelectorAll('#routineList > li').length]), [['Quick'], 1, 1]);

    takeRequests(drive);
    await phone.click('#settingsBtn');
    await phone.click('#suggestionList li:nth-child(1) button');
    await phone.type('#newSuggestion', 'Trills');
    await phone.pressEnter();
    await phone.checkEqual('nothing is synced while the settings are open', takeRequests(drive), []);
    await phone.click('#closeSettingsBtn');
    await waitForSync(phone);
    await phone.checkEqual('but when they are closed', takeRequests(drive), ['list', `download ${FILE_NAME}`, `update ${FILE_NAME}`]);
    await phone.click('#settingsBtn');
    await phone.click('#closeSettingsBtn');
    await waitForSync(phone);
    await phone.checkEqual('and not if nothing was changed', takeRequests(drive), []);

    // a session from start to finish
    await phone.click('#routineList .solid-btn');
    await phone.run(() => { currentSession.activities[0].seconds = 600; currentSession.notes = 'from the phone'; saveCurrentSessionToLocalStorage(); });
    await phone.checkEqual('the session in progress isn\'t synced', takeRequests(drive), []);
    await phone.run(() => finishSession());
    await waitForSync(phone);

    // the settings are open on the laptop while it gets the new suggestions
    await laptop.click('#settingsBtn');
    await sync(laptop);
    await laptop.checkEqual('the laptop has the same after that', await getLists(laptop), { routines: ['Quick'], sessions: ['from the phone', 'two'], activitySuggestions: ['Etudes', 'Trills'] });
    await laptop.checkEqual('also in the open settings', await laptop.run(() => [...document.querySelectorAll('#suggestionList input')].map(({ value }) => value)), ['Etudes', 'Trills']);
    await laptop.type('#suggestionList li:nth-child(1) input', 'Studies');
    await laptop.click('#closeSettingsBtn');
    await waitForSync(laptop);
    await sync(phone);
    await phone.checkEqual('and they still work', (await getLists(phone)).activitySuggestions, ['Studies', 'Trills']);

    // both change the same things without syncing in between
    await phone.run(() => { isOffline = true; });
    await deleteRoutine(phone, 0);
    await renameRoutine(laptop, 0, 'Changed later');
    await waitForSync(laptop);
    await phone.run(() => { isOffline = false; window.dispatchEvent(new Event('online')); });
    await waitForSync(phone);
    await phone.checkEqual('something that was changed after it was deleted comes back', (await getLists(phone)).routines, ['Changed later']);

    // the same time, which only happens if someone changed a file
    await phone.run(session => saveSessionsToIndexedDB([session]), createSession('9', 'phone', EARLIER));
    drive.files.values().next().value.contents = Buffer.from(createFile({ sessions: [createSession('9', 'drive', EARLIER)] }));
    await phone.run(() => syncWithDriveAfterChange());
    await waitForSync(phone);
    await phone.check('of two versions with the same time, the one in Drive wins', (await getLists(phone)).sessions.includes('drive'), await getLists(phone));
    await laptop.checkEqual('there are no errors in the page', [...laptop.errors, ...phone.errors], []);
});

test('two devices that sync at the same moment', async t => {
    const drive = await startDrive(t);
    const [laptop, phone] = [await openBrowser(t, { drive }), await openBrowser(t, { drive })];
    const both = { routines: [], sessions: ['laptop', 'phone'], activitySuggestions: [] };
    const none = { routines: [], activitySuggestions: [] };
    // both ask for the file before one of them has made it
    let waiting = [];
    drive.onRequest = action => action !== 'list' || waiting === null ? null : new Promise(resolve => {
        waiting.push(resolve);
        if (waiting.length === 2) {
            waiting.forEach(resolve => resolve());
            waiting = null;
        }
    });
    await Promise.all([open(laptop, { ...none, sessions: [createSession('1', 'laptop')] }), open(phone, { ...none, sessions: [createSession('2', 'phone')] })]);
    await laptop.checkEqual('the first time, that makes two files', drive.files.size, 2);
    await sync(laptop);
    await laptop.checkEqual('the next sync puts everything in one of them', [drive.files.size, await getLists(laptop), getInDrive(drive)[0].sessions.length], [1, both, 2]);
    await sync(phone);
    await phone.checkEqual('and the other device gets it', await getLists(phone), both);

    // the phone saves something while the laptop has already downloaded the file, and the laptop then overwrites it
    let hasInterrupted = false;
    drive.onRequest = async action => {
        if (action.startsWith('update') && !hasInterrupted) {
            hasInterrupted = true;
            await phone.run(session => changeSessionsAndSync(() => saveSessionsToIndexedDB([session])), createSession('4', 'phone 2'));
            await waitForSync(phone);
        }
    };
    await laptop.run(session => changeSessionsAndSync(() => saveSessionsToIndexedDB([session])), createSession('3', 'laptop 2'));
    await waitForSync(laptop);
    await laptop.checkEqual('what the phone saved is overwritten', getInDrive(drive)[0].sessions.map(({ notes }) => notes), ['laptop', 'phone', 'laptop 2']);
    await sync(phone);
    await sync(laptop);
    await laptop.checkEqual('but it\'s there again after the next syncs', [await getLists(laptop), await getLists(phone), getInDrive(drive)[0].sessions.length],
        [{ ...both, sessions: ['laptop', 'laptop 2', 'phone', 'phone 2'] }, { ...both, sessions: ['laptop', 'laptop 2', 'phone', 'phone 2'] }, 4]);

    // Something is saved here during a sync. After the first time it's a change in the same session, as a new one would also be noticed
    // by the number of sessions.
    for (const moment of ['list', 'download', 'update']) {
        let isDone = false;
        drive.onRequest = async action => {
            if (action.startsWith(moment) && !isDone) {
                isDone = true;
                await laptop.run(session => changeSessionsAndSync(() => saveSessionsToIndexedDB([{ ...session, changedAt: getNowOrJustAfter() }])), createSession('5', `during ${moment}`));
            }
        };
        await laptop.run(moment => { activitySuggestions.push({ name: moment }); saveSuggestionsAndSync(); }, moment);
        await waitForSync(laptop);
        await laptop.check(`a session saved during a sync, before the ${moment}, is in Drive after that`,
            isDone && getInDrive(drive)[0].sessions.some(({ notes }) => notes === `during ${moment}`));
        await laptop.checkEqual('and nothing is left to sync', await laptop.run(() => [hasUnsyncedChanges(), getSessionsNotBackedUp().length]), [false, 0]);
    }
    await laptop.checkEqual('there are no errors in the page', [...laptop.errors, ...phone.errors], []);
});

test('many changes in a random order', async t => {
    const drive = await startDrive(t);
    const devices = [await openBrowser(t, { drive }), await openBrowser(t, { drive })];
    const none = { routines: [], activitySuggestions: [] };
    for (const page of devices) {
        await open(page, none);
    }
    // always the same "random" numbers, so that a failure can be repeated
    let seed = 12345;
    const random = max => (seed = (seed * 1103515245 + 12345) % 2147483648, Math.floor(seed / 65536) % max);
    const expected = { routines: new Map(), sessions: new Map(), activitySuggestions: new Map() }; // the last change always wins
    const log = [];
    for (let i = 0; i < 120; i++) {
        const device = random(2);
        const page = devices[device];
        const [action, list, id] = [random(5), ['routines', 'sessions', 'activitySuggestions'][random(3)], `x${random(4)}`];
        if (action === 0) {
            await sync(page);
            log.push(`${device} syncs`);
            continue;
        }
        // changes it without syncing. The new version is saved like the page would do it.
        const isChanged = await page.run(async (list, id, version, isDeleting) => {
            const items = { routines, sessions: finishedSessions, activitySuggestions }[list];
            const before = items.find(item => getItemId(list, item) === id);
            if (isDeleting && !before) {
                return false;
            }
            const start = new Date(1.7e12).toISOString();
            const item = makeNewerThanDeletion(list, { activitySuggestions: { name: id }, routines: { id, name: version, activities: [] },
                sessions: { id, start, end: start, routine: null, notes: version, activities: [] } }[list]);
            item.changedAt = getNowOrJustAfter(before?.changedAt ?? item.changedAt);
            const others = items.filter(other => other !== before);
            if (list === 'sessions') {
                await (isDeleting ? deleteSessionFromIndexedDB(before) : saveSessionsToIndexedDB([item]));
            } else {
                const changed = isDeleting ? others : [...others, item];
                list === 'routines' ? routines = changed : activitySuggestions = changed;
                saveListToLocalStorage('practiceLog.' + list, list, changed);
                if (isDeleting) {
                    rememberDeletion(list, before);
                }
            }
            saveToLocalStorageSilently(LATEST_CHANGE_ID_KEY, crypto.randomUUID());
            return true;
        }, list, id, `version ${i}`, action === 1);
        if (isChanged) {
            action === 1 ? expected[list].delete(id) : expected[list].set(id, list === 'activitySuggestions' ? id : `version ${i}`);
            log.push(`${device} ${action === 1 ? 'deletes' : 'saves'} ${list} ${id} (${i})`);
        }
    }
    for (const page of [devices[0], devices[1], devices[0]]) {
        await sync(page);
    }
    const expectedLists = Object.fromEntries(Object.entries(expected).map(([list, items]) => [list, [...items.values()].sort()]));
    await devices[0].check('enough happened', log.length > 80 && Object.values(expectedLists).flat().length > 3, log);
    for (const [i, page] of devices.entries()) {
        await page.checkEqual(`device ${i + 1} has the last version of everything`, { lists: await getLists(page), log }, { lists: expectedLists, log });
    }
    await devices[0].checkEqual('there are no errors in the page', devices.flatMap(({ errors }) => errors), []);
});

test('when access to Google Drive has expired', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const lists = { routines: [createRoutine('a', 'Morning')], sessions: [], activitySuggestions: [] };
    const getPopups = () => page.run(() => fakeGoogle.popups.length);
    const openExpired = async () => {
        await open(page, lists);
        await page.run(() => localStorage.setItem('practiceLog.driveTokenExpiresAt', '2025-01-01'));
        await page.reload();
        await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
        takeRequests(drive);
    };
    await openExpired();
    await sync(page);
    await page.checkEqual('no popup opens by itself', [await getPopups(), takeRequests(drive), await hasDot(page)], [0, [], false]);
    await renameRoutine(page, 0, 'Changed');
    await waitForSync(page);
    await page.checkEqual('saving something opens the popup, and then syncs', [await getPopups(), getInDrive(drive)[0].routines[0].name, await hasDot(page)], [1, 'Changed', false]);

    await openExpired();
    await page.run(() => { fakeGoogle.answer = 'close'; });
    await renameRoutine(page, 0, 'Second');
    await waitForSync(page);
    await page.checkEqual('if the user closes the popup, there is an orange dot', [await getPopups(), await hasDot(page)], [1, true]);
    await renameRoutine(page, 0, 'Third');
    await page.checkEqual('the popup doesn\'t open by itself again', await getPopups(), 1);
    await page.click('#backupBtn');
    await page.checkEqual('the dialog says what to do', await getDialog(page), { text: `${UNSYNCED} Click Reconnect to sync them.`, problem: '' });
    await page.run(() => { fakeGoogle.answer = 'allow'; });
    await page.click('#connectDriveBtn');
    await waitForSync(page);
    await page.checkEqual('which syncs', [getInDrive(drive)[0].routines[0].name, await getDialog(page), await hasDot(page)], ['Third', SYNCED, false]);
    await page.click('#closeBackupBtn');
    await page.run(() => localStorage.setItem('practiceLog.driveTokenExpiresAt', '2025-01-01'));
    await renameRoutine(page, 0, 'Fourth');
    await waitForSync(page);
    await page.checkEqual('after that, the popup opens by itself again', [await getPopups(), getInDrive(drive)[0].routines[0].name], [3, 'Fourth']);

    await openExpired();
    await page.run(() => { routines[0].name = 'Not after a click'; saveRoutinesAndSync(); });
    await page.checkEqual('it isn\'t tried if there was no click', [await getPopups(), await hasDot(page)], [0, true]);
    await page.click('#settingsBtn');
    await page.type('#newSuggestion', 'Trills');
    await page.pressEnter();
    await page.checkEqual('nor while the settings are open', await getPopups(), 0);
    await page.click('#closeSettingsBtn');
    await waitForSync(page);
    await page.checkEqual('but when they are closed', [await getPopups(), getInDrive(drive)[0].activitySuggestions.map(({ name }) => name)], [1, ['Trills']]);

    // Google doesn't accept the token any more, e.g. because the user removed the app's access
    await open(page, lists);
    await page.run(() => localStorage.setItem('practiceLog.driveToken', 'removed'));
    await sync(page);
    await page.checkEqual('a token that is refused counts as expired', [await page.run(() => googleDrive.getState()), await hasDot(page)], ['expired', false]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('problems while syncing', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const lists = { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')], activitySuggestions: [] };
    const unreachable = 'Google can\'t be reached. Please check your internet connection.';
    const again = 'Syncing didn\'t work this time. It will be tried again.';
    for (const [name, start, stop, problem] of [
        ['offline', () => page.run(() => { isOffline = true; }), () => page.run(() => { isOffline = false; }), unreachable],
        ['a full Drive', () => { drive.isFull = true; }, () => { drive.isFull = false; }, 'Your Google Drive is full, so nothing more can be saved there.'],
        ['a problem at Google', () => { drive.status = 500; }, () => { drive.status = 200; }, again],
        ['an upload that breaks off', () => { drive.isBreakingOff = true; }, () => { drive.isBreakingOff = false; }, unreachable]
    ]) {
        await open(page, lists);
        const before = drive.getContents(FILE_NAME);
        await start();
        await renameRoutine(page, 0, `After ${name}`);
        await waitForSync(page);
        await page.checkEqual(`${name}: the file stays the same, and there is a dot`, [drive.getContents(FILE_NAME), await hasDot(page)], [before, true]);
        await page.run(() => { document.getElementById('backupDialog').showModal(); }); // without syncing, unlike the button
        await page.checkEqual('the dialog says what the problem is', await getDialog(page), { text: UNSYNCED, problem });
        await stop();
        await page.click('#closeBackupBtn');
        await page.click('#backupBtn');
        await waitForSync(page);
        await page.checkEqual('opening the dialog tries again', [await getDialog(page), getInDrive(drive)[0].routines[0].name, await hasDot(page)], [SYNCED, `After ${name}`, false]);
        await page.click('#closeBackupBtn');
        drive.files.clear();
    }

    await open(page, lists);
    await page.run(() => { isOffline = true; });
    await sync(page);
    await page.checkEqual('there is no dot if there was nothing new to save', await hasDot(page), false);

    // this browser's storage is full
    await open(page, lists);
    drive.files.values().next().value.contents = Buffer.from(createFile({ routines: [createRoutine('b', 'New')], sessions: [createSession('2', 'new')] }));
    const inDrive = drive.getContents(FILE_NAME);
    const before = await getLists(page);
    await page.run(() => {
        window.realPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    });
    await sync(page);
    await page.checkEqual('if not everything fits in this browser, nothing changes', [await getLists(page), drive.getContents(FILE_NAME), await page.run(() => driveSyncProblem), await page.isShown('#saveError')],
        [before, inDrive, 'This browser\'s storage is full or blocked, so nothing was synced.', false]);
    await page.run(() => { IDBObjectStore.prototype.put = realPut; });
    await sync(page);
    await page.checkEqual('it works once there is room again', (await getLists(page)).sessions, ['new', 'one']);

    // the browser lost its database, but not the rest
    await page.run(() => testDatabase.replace([]));
    await page.reload();
    await waitForSync(page);
    await page.checkEqual('sessions that are gone without being deleted come back', [(await getLists(page)).sessions, getInDrive(drive)[0].sessions.length], [['new', 'one'], 2]);
    await page.run(() => { indexedDB.open = () => { throw new Error('blocked'); }; });
    const beforeBlocked = drive.getContents(FILE_NAME);
    await page.run(() => { saveRoutinesAndSync(); });
    await waitForSync(page);
    await page.checkEqual('nothing is saved in Drive if they can\'t be loaded', [drive.getContents(FILE_NAME), await page.run(() => driveSyncProblem)], [beforeBlocked, again]);

    // the user deleted the app's data in the settings of Google Drive
    await open(page, lists);
    drive.files.clear();
    await sync(page);
    await page.checkEqual('a file that is gone is made again', getInDrive(drive)[0].sessions.length, 2);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('files in Google Drive that aren\'t recognized', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const lists = { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')], activitySuggestions: [] };
    const newer = 'There is a newer version of Practice Log. Please reload this page to sync again.';
    const unrecognized = 'The file in your Google Drive isn\'t recognized, so nothing was synced.';
    for (const [name, contents, problem] of [
        ['an empty file', '', unrecognized],
        ['half a file', createFile({}).slice(0, -5), unrecognized],
        ['only null', 'null', unrecognized],
        ['a file from another app', createFile({}, { app: 'violinTuner' }), unrecognized],
        ['a newer version', createFile({ routines: 'something new' }, { driveVersion: 2 }), newer],
        ['a newer version of the backup format', createFile({}, { version: 2 }), newer],
        ['a missing version', createFile({}, { driveVersion: undefined }), unrecognized],
        ['a missing list', createFile({ sessions: undefined }), unrecognized],
        ['a session that isn\'t valid', createFile({ sessions: [createSession('2', 'ok'), { ...createSession('3', ''), start: 'x' }] }), unrecognized],
        ['a missing list of what was deleted', createFile({ deleted: undefined }), unrecognized],
        ['something deleted at a wrong time', createFile({ deleted: [{ list: 'sessions', id: '1', deletedAt: 'now' }] }), unrecognized]
    ]) {
        drive.files.clear();
        drive.addFile(FILE_NAME, contents);
        await open(page, lists);
        await page.run(() => { saveRoutinesAndSync(); });
        await waitForSync(page);
        await page.checkEqual(`${name}: nothing changes, neither here nor in Drive`, [drive.getContents(FILE_NAME), await getLists(page), await page.run(() => driveSyncProblem), await hasDot(page)],
            [[contents], { routines: ['Morning'], sessions: ['one'], activitySuggestions: [] }, problem, true]);
    }

    // SECURITY: the file could come from anyone who got access to the account
    const html = '<img src=x onerror="isHacked=1">';
    drive.files.clear();
    drive.addFile(FILE_NAME, createFile({ routines: [{ ...createRoutine('__proto__', html), extra: 'x' }], sessions: [{ ...createSession('5', html), extra: 'x' }],
        activitySuggestions: [{ name: html, extra: 'x' }], deleted: [{ list: 'goals', id: 'x', deletedAt: EARLIER, extra: 'x' }] }, { extra: 'x' }));
    await open(page);
    await page.openTab('Review');
    await page.click('#settingsBtn');
    await page.checkEqual('only the parts we know are used, and HTML is shown as text', await page.run(async () => [typeof isHacked,
        JSON.stringify([localStorage.getItem('practiceLog.routines'), localStorage.getItem('practiceLog.activitySuggestions'), localStorage.getItem('practiceLog.deleted'), await testDatabase.read()]).includes('extra')]), ['undefined', false]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('syncing while something is open', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const lists = { routines: [createRoutine('a', 'Morning'), createRoutine('b', 'Evening')], sessions: [createSession('1', 'one')], activitySuggestions: [] };
    const later = new Date(Date.now() - 60000).toISOString();
    const setInDrive = lists => { drive.files.values().next().value.contents = Buffer.from(createFile(lists)); };
    await open(page, lists);
    await page.click('#routineList .solid-btn');
    await page.type('#sessionNotes', 'Typing');
    const current = await page.run(() => localStorage.getItem('practiceLog.currentSession'));
    setInDrive({ routines: [createRoutine('a', 'From Drive', later)] });
    await sync(page);
    await page.checkEqual('the session in progress goes on', await page.run(() => [document.getElementById('sessionNotes').value, localStorage.getItem('practiceLog.currentSession'), routines[0].name]),
        ['Typing', current, 'From Drive']);
    await page.click('#backupBtn');
    await waitForSync(page);
    await page.checkEqual('the dialog says that it isn\'t synced yet', await getDialog(page), { text: `${SYNCED.text} The session in progress is synced when you finish it.`, problem: '' });
    await page.click('#closeBackupBtn');
    await page.run(() => { clearCurrentSession(); openRoutineEditor(routines[1]); });
    await page.type('#routineName', 'Mine');
    setInDrive({ deleted: [{ list: 'routines', id: 'b', deletedAt: later }] });
    await sync(page);
    await page.checkEqual('a routine that is being edited stays open, also if it was deleted', await page.run(() =>
        [document.getElementById('routineEditor').checkVisibility(), document.getElementById('routineName').value, routines.length]), [true, 'Mine', 1]);
    await page.click('#saveRoutineBtn');
    await waitForSync(page);
    await page.checkEqual('and is kept when it\'s saved', getInDrive(drive)[0].routines.map(({ name }) => name).sort(), ['From Drive', 'Mine']);

    // clicking a button must still work if a sync without anything new finishes in the middle of it
    await page.run(() => { window.firstRow = document.querySelector('#routineList > li'); });
    await sync(page);
    await page.checkEqual('the page isn\'t shown again if nothing is new', await page.run(() => firstRow.isConnected), true);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('changing a session just before a sync replaces it', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const [before, later] = [EARLIER, '2025-03-06T08:00:00.000Z'];
    const mine = ['edited', 'to delete', 'to update', 'deleted elsewhere', 'edited after deleting'];
    // Runs an action when the sync has loaded the sessions, but hasn't saved anything yet
    const syncWith = async (lists, action) => {
        await open(page, { routines: [], activitySuggestions: [], sessions: mine.map((notes, i) => createSession(String(i + 1), notes, before)) });
        drive.files.values().next().value.contents = Buffer.from(createFile(lists));
        await page.run(action => {
            const realLoadSessions = loadSessionsFromIndexedDB;
            loadSessionsFromIndexedDB = async () => {
                const result = await realLoadSessions();
                loadSessionsFromIndexedDB = realLoadSessions;
                window.changes = eval(action)();
                return result;
            };
        }, String(action));
        await sync(page);
        await page.run(() => changes.then(() => null));
        await waitForSync(page);
    };
    await syncWith({
        sessions: [createSession('1', 'from Drive', later), createSession('2', 'from Drive', later), createSession('3', 'from Drive', later)],
        deleted: ['4', '5'].map(id => ({ list: 'sessions', id, deletedAt: later }))
    }, () => {
        const find = id => finishedSessions.find(session => session.id === id);
        const edit = id => saveSessionsToIndexedDB([updateChangedAtIfDifferent({ ...find(id), notes: `my edit of ${id}` }, find(id))]);
        return changeSessionsAndSync(async () => (await Promise.all([edit('1'), edit('5'), deleteSessionFromIndexedDB(find('2'))])).every(Boolean));
    });
    const expected = ['from Drive', 'my edit of 1', 'my edit of 5'];
    await page.checkEqual('what the user just did stays, and the rest comes from Drive', (await getLists(page)).sessions, expected);
    await page.checkEqual('and it\'s in Drive after that', getInDrive(drive)[0].sessions.map(({ notes }) => notes).sort(), expected);
    await page.checkEqual('nothing is left to sync', await page.run(() => [hasUnsyncedChanges(), getSessionsNotBackedUp().length]), [false, 0]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('disconnecting', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    await open(page, { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')], activitySuggestions: [] });
    await page.click('#backupBtn');
    await waitForSync(page);
    await page.click('#disconnectDriveBtn');
    await page.checkEqual('nothing about Drive is left in the browser', await page.run(() => Object.keys(localStorage).filter(key => key.toLowerCase().includes('drive'))), []);
    await page.checkEqual('nothing is deleted', [getInDrive(drive)[0].sessions.length, (await getLists(page)).sessions], [1, ['one']]);
    await page.click('#closeBackupBtn');
    takeRequests(drive);
    await renameRoutine(page, 0, 'Changed');
    await sync(page);
    await page.checkEqual('nothing is synced after that', takeRequests(drive), []);

    // in the middle of a sync
    await open(page, { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')], activitySuggestions: [] });
    drive.onRequest = async action => {
        if (action === 'list') {
            await page.run(() => { googleDrive.disconnect(); });
        }
    };
    await sync(page);
    await page.checkEqual('nor remembered or shown as a problem in the middle of a sync', await page.run(() => [localStorage.getItem('practiceLog.driveSync'), driveSyncProblem]), [null, '']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the warning about sessions that aren\'t backed up', async t => {
    const drive = await startDrive(t);
    const page = await openBrowser(t, { drive });
    const addSessions = (...ids) => page.run(sessions => saveSessionsToIndexedDB(sessions), ids.map(id => createSession(String(id), '')));
    const getWarning = async () => [await page.run(() => document.getElementById('backupWarning').hidden ? '' : document.getElementById('backupWarning').textContent), await hasDot(page)];
    await open(page, {}, null);
    await page.checkEqual('not without sessions', await getWarning(), ['', false]);
    await addSessions(1);
    await page.checkEqual('the dialog counts them', await getWarning(), ['1 session isn\'t backed up yet.', false]);
    await addSessions(2, 3, 4, 5, 6);
    await page.checkEqual('there is no dot for a few of them', await getWarning(), ['6 sessions aren\'t backed up yet.', false]);
    await addSessions(7);
    await page.checkEqual('but from 7', await getWarning(), ['7 sessions aren\'t backed up yet.', true]);
    await page.reload();
    await page.checkEqual('also when the page opens', await getWarning(), ['7 sessions aren\'t backed up yet.', true]);
    await page.checkEqual('the button says so to screen readers', await page.run(() => document.getElementById('backupBtn').getAttribute('aria-label')), 'Backup and reports - your latest changes aren\'t backed up');

    await page.click('#backupBtn');
    await page.click('#saveBackupBtn');
    const { contents } = await page.waitForDownload();
    await page.checkEqual('saving a backup file is enough', await getWarning(), ['', false]);
    await addSessions(8);
    await page.run(session => saveSessionsToIndexedDB([session]), createSession('1', 'changed', EARLIER));
    await page.checkEqual('new and changed sessions count after that', await getWarning(), ['2 sessions aren\'t backed up yet.', false]);
    await page.run(() => deleteSessionFromIndexedDB(finishedSessions.find(({ id }) => id === '8')));
    await page.checkEqual('but not if they are deleted', await getWarning(), ['1 session isn\'t backed up yet.', false]);

    await open(page, { sessions: [createSession('20', 'own')] }, null);
    await page.click('#backupBtn');
    await page.importFile(contents);
    await page.checkEqual('what was imported is in a file already', await getWarning(), ['1 session isn\'t backed up yet.', false]);

    await addSessions(21, 22, 23, 24, 25, 26);
    await page.checkEqual('before connecting', await getWarning(), ['7 sessions aren\'t backed up yet.', true]);
    await page.click('#backupBtn');
    await page.waitFor(() => googleDrive.getScriptState() === 'loaded');
    await page.click('#connectDriveBtn');
    await waitForSync(page);
    await page.checkEqual('syncing with Google Drive is enough too', await getWarning(), ['', false]);
    await page.click('#disconnectDriveBtn');
    await page.checkEqual('also after disconnecting', await getWarning(), ['', false]);
    await page.click('#closeBackupBtn');

    await page.run(() => localStorage.setItem('practiceLog.notBackedUp', '{"notBackedUp":[null,{"id":"21"},"x"]}'));
    await page.reload();
    await page.checkEqual('strange saved data does no harm', await getWarning(), ['1 session isn\'t backed up yet.', false]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});
