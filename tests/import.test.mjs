// Importing a backup file with the Backup dialog

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const EARLIER = '2025-03-05T08:00:00.000Z';
const LATER = '2025-03-06T08:00:00.000Z';

const createRoutine = (id, name, other = {}) => ({ id, name, ...other, activities: [{ name: 'Scales', minutes: 10, notes: 'Slowly' }] });
const createSession = (id, notes, other = {}) => ({
    id, start: '2025-03-04T16:30:00.000Z', end: '2025-03-04T17:00:00.000Z', routine: { id: 'a', name: 'Morning' }, notes,
    activities: [{ name: 'Scales', plannedMinutes: 10, plannedNotes: 'Slowly', seconds: 615, notes: 'Line 1\nLine 2' }], ...other
});
const createFile = (lists, other = {}) =>
    JSON.stringify({ app: 'practiceLog', version: 1, activitySuggestions: [], routines: [], sessions: [], ...lists, ...other });

async function open(page, savedLists = {}) {
    await page.setNow('2025-03-07T14:00');
    await page.openWith(Object.fromEntries(Object.entries(savedLists).map(([name, list]) => [name, JSON.stringify({ [name]: list })])));
    await page.click('#backupBtn');
    page.dialogs.length = 0;
}

// The saved lists. The routines and suggestions are null if they were never saved.
const getSaved = async page => ({
    ...await page.run(() => Object.fromEntries(['activitySuggestions', 'routines']
        .map(name => [name, JSON.parse(localStorage.getItem('practiceLog.' + name))?.[name] ?? null]))),
    sessions: await page.getSavedSessions()
});
const getAllSaved = page => page.run(async () => JSON.stringify([Object.entries(localStorage).sort(), await testDatabase.read()]));

test('moving everything to a new browser', async t => {
    const page = await openBrowser(t);
    const lists = {
        activitySuggestions: [{ name: 'Scales' }, { name: 'Vibrato' }],
        routines: [createRoutine('sample', 'My practice'), createRoutine('a', 'Morning', { changedAt: EARLIER })],
        sessions: [createSession('1', '"Tired", über'), createSession('2', '', { routine: null, start: '2024-12-30T12:00:00.000Z', changedAt: LATER })]
    };
    await open(page, lists);
    await page.click('#saveBackupBtn');
    const { contents } = await page.waitForDownload();

    await open(page);
    await page.importFile(contents, 'my log.json');
    await page.checkEqual('it asks first, with what is in the file', page.dialogs, ['Import "my log.json"?\n\n' +
        'Add: 2 sessions (Dec 30, 2024 - Mar 4), 1 routine, 1 activity suggestion\nUpdate to a newer version: 1 routine\n\nNothing will be deleted.']);
    await page.checkEqual('the new browser has the same as the old one, without the defaults', await getSaved(page), lists);
    await page.checkEqual('the routines are shown', await page.run(() => routines.map(({ name }) => name).join() + document.querySelectorAll('#routineList > li').length), 'My practice,Morning2');
    await page.checkEqual('the dialog closes with a message', [await page.isShown('#backupDialog'), await page.text('#toast')], [false, 'Import finished.']);
    await page.openTab('Review');
    await page.checkEqual('the Review tab shows the session of this week', await page.run(() => document.querySelectorAll('.logged-session').length), 1);

    const before = await getAllSaved(page);
    page.dialogs.length = 0;
    await page.click('#backupBtn');
    await page.importFile(contents);
    await page.checkEqual('importing it again does nothing, and doesn\'t ask', [page.dialogs, await page.text('#toast'), await getAllSaved(page) === before],
        [[], 'Everything in this file is already here.', true]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('importing into a browser with its own data', async t => {
    const page = await openBrowser(t);
    const own = {
        activitySuggestions: [{ name: 'Etudes' }],
        routines: [createRoutine('a', 'Own, changed'), createRoutine('b', 'Own'), createRoutine('c', 'Own')],
        sessions: [
            createSession('1', 'own newer', { changedAt: LATER }), createSession('2', 'own older', { changedAt: EARLIER }), createSession('3', 'own never changed'),
            createSession('4', 'own unknown'), createSession('5', 'own same time', { changedAt: LATER }), createSession('6', 'own changed', { changedAt: EARLIER }), createSession('7', 'only here')
        ]
    };
    const imported = {
        activitySuggestions: [{ name: 'etudes' }, { name: 'Songs' }, { name: 'songs' }],
        routines: [createRoutine('a', 'File, changed', { changedAt: EARLIER }), createRoutine('b', 'File'), createRoutine('d', 'Own')],
        sessions: [
            createSession('1', 'file older', { changedAt: EARLIER }), createSession('2', 'file newer', { changedAt: LATER }), createSession('3', 'file changed', { changedAt: EARLIER }),
            createSession('4', 'file unknown'), createSession('5', 'file same time', { changedAt: LATER }), createSession('6', 'file never changed'), createSession('8', 'only in file')
        ]
    };
    await open(page, own);
    page.acceptDialogs = false;
    const before = await getAllSaved(page);
    await page.importFile(createFile(imported));
    await page.checkEqual('Cancel changes nothing', [await getAllSaved(page) === before, await page.isShown('#backupDialog')], [true, true]);
    page.acceptDialogs = true;
    page.dialogs.length = 0;
    await page.importFile(createFile(imported));
    await page.checkEqual('it says what is added and updated', page.dialogs, ['Import "practice-log.json"?\n\n' +
        'Add: 1 session (Mar 4), 1 routine, 1 activity suggestion\nUpdate to a newer version: 2 sessions (Mar 4), 1 routine\n\nNothing will be deleted.']);
    const saved = await getSaved(page);
    await page.checkEqual('the session that was changed last is kept, or the own one', saved.sessions.map(({ id, notes }) => `${id} ${notes}`),
        ['1 own newer', '2 file newer', '3 file changed', '4 own unknown', '5 own same time', '6 own changed', '7 only here', '8 only in file']);
    await page.checkEqual('so is the routine, and others with the same name are added', saved.routines.map(({ id, name }) => `${id} ${name}`),
        ['a File, changed', 'b Own', 'c Own', 'd Own']);
    await page.checkEqual('only new suggestions are added', saved.activitySuggestions, [{ name: 'Etudes' }, { name: 'Songs' }]);

    // the parts of the same session can be in another order, as it depends on how it was made
    await page.click('#backupBtn');
    const { activities, notes, ...rest } = createSession('9', 'x');
    await open(page, { ...own, sessions: [{ activities, notes, ...rest }] });
    await page.importFile(createFile({ sessions: [createSession('9', 'x', { changedAt: LATER })] }));
    await page.checkEqual('the same session in another order isn\'t an update', page.dialogs, []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('importing while something is open', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'own')] });
    const file = createFile({ routines: [createRoutine('a', 'From file', { changedAt: EARLIER })], sessions: [createSession('1', 'from file', { changedAt: EARLIER })] });
    await page.click('#closeBackupBtn');
    await page.run(() => openRoutineEditor(routines[0]));
    await page.type('#routineName', 'Typed');
    await page.click('#backupBtn');
    await page.importFile(file);
    await page.checkEqual('a routine that is being edited stays open', await page.run(() =>
        [document.getElementById('routineEditor').checkVisibility(), document.getElementById('routineName').value]), [true, 'Typed']);
    await page.click('#saveRoutineBtn');
    await page.checkEqual('and is kept when it\'s saved after the import', (await getSaved(page)).routines.map(({ name }) => name), ['Typed']);

    await page.click('#routineList .solid-btn');
    await page.click('#backupBtn');
    const session = await page.run(() => localStorage.getItem('practiceLog.currentSession'));
    await page.importFile(createFile({ sessions: [createSession('2', 'new')] }));
    await page.checkEqual('the current session goes on', [await page.isShown('#sessionView'), await page.run(() => localStorage.getItem('practiceLog.currentSession'))], [true, session]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('files that can\'t be imported', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'own')] });
    const before = await getAllSaved(page);
    const session = createSession('2', '');
    const inActivity = change => ({ sessions: [session, { ...session, id: '3', activities: [{ ...session.activities[0], ...change }] }] });
    const notOurs = 'Only backup files from Practice Log can be imported.';
    const wrong = item => `There is something wrong with ${item} in it, so it may be damaged.`;
    for (const [name, contents, message] of [
        ['an empty file', '', notOurs],
        ['a CSV file', 'Date,Start\n2025-03-04,16:30', notOurs],
        ['other JSON', '[1, 2]', notOurs],
        ['only null', 'null', notOurs],
        ['a file from another app', createFile({}, { app: 'violinTuner' }), notOurs],
        ['half a file', createFile({ sessions: [session] }).slice(0, -30), notOurs],
        ['a newer version', createFile({}, { version: 2 }), 'It was made with a newer version of Practice Log. Please reload this page and try again.'],
        ['a missing list', createFile({ routines: undefined }), 'It has no list of routines, so it may be damaged.'],
        ['a session that is null', createFile({ sessions: [null] }), wrong('session 1')],
        ['a session without an end', createFile({ sessions: [{ ...session, end: undefined }] }), wrong('session 1')],
        ['a date that isn\'t one', createFile({ sessions: [{ ...session, start: 'yesterday' }] }), wrong('session 1')],
        ['negative time', createFile(inActivity({ seconds: -1 })), wrong('session 2')],
        ['too much time', createFile(inActivity({ seconds: 1e9 })), wrong('session 2')],
        ['notes that aren\'t text', createFile(inActivity({ notes: {} })), wrong('session 2')],
        ['the same id twice', createFile({ sessions: [session, session] }), wrong('session 2')],
        ['a very long id', createFile({ routines: [createRoutine('x'.repeat(101), 'Long')] }), wrong('routine 1')],
        ['a routine with a blank name', createFile({ routines: [createRoutine('x', '  ')] }), wrong('routine 1')],
        ['a wrong changed time', createFile({ routines: [createRoutine('x', 'x', { changedAt: 'now' })] }), wrong('routine 1')],
        ['a suggestion without a name', createFile({ activitySuggestions: [{}] }), wrong('activity suggestion 1')],
        ['a huge file', ' '.repeat(100 * 1024 * 1024 + 1), 'It is too big to be a backup file from Practice Log.']
    ]) {
        page.dialogs.length = 0;
        await page.importFile(contents);
        await page.checkEqual(`${name} is refused, and nothing changes`, [page.dialogs, await getAllSaved(page) === before], [[`"practice-log.json" was not imported. ${message}`], true]);
    }
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a file from someone else', async t => {
    const page = await openBrowser(t);
    await open(page);
    const html = '<img src=x onerror="isHacked=1">';
    const routine = { id: '__proto__', name: html, extra: 'x', activities: [{ name: ` ${'long '.repeat(30)}`, minutes: 5, notes: html, extra: 'x' }] };
    const session = { ...createSession('constructor', html), start: 'Mar 5, 2025 10:00 UTC', routine: { id: 'x', name: html, extra: 'x' }, status: 'x' };
    await page.importFile(createFile({ routines: [routine], sessions: [session], activitySuggestions: [{ name: html, extra: 'x' }] }));
    const saved = await getSaved(page);
    await page.checkEqual('only the parts we know are saved, and names aren\'t too long', saved, {
        activitySuggestions: [{ name: html }],
        routines: [{ id: '__proto__', name: html, activities: [{ name: 'long '.repeat(12), minutes: 5, notes: html }] }],
        sessions: [{ ...createSession('constructor', html), start: '2025-03-05T10:00:00.000Z', routine: { id: 'x', name: html } }]
    });
    await page.openTab('Review');
    await page.click('.logged-session');
    await page.click('#settingsBtn');
    await page.checkEqual('HTML is only shown as text', await page.run(() => [typeof isHacked, [...document.images].map(image => image.getAttribute('src'))]),
        ['undefined', ['images/google-drive.png']]); // the only image on the page itself
    await page.reload();
    await page.checkEqual('it is recognized after reloading', await page.run(() => [routines[0].id, finishedSessions[0].id]), ['__proto__', 'constructor']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the storage is full, or another tab saves something', async t => {
    const page = await openBrowser(t);
    const routines = [createRoutine('a', 'Morning')];
    await open(page, { routines, sessions: [createSession('1', 'own')] });
    const before = await getAllSaved(page);
    const file = createFile({ routines: [createRoutine('b', 'New')], sessions: [createSession('2', 'new')], activitySuggestions: [{ name: 'New' }] });
    // only the last list doesn't fit
    await page.run(() => {
        window.realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'practiceLog.activitySuggestions') {
                throw new Error('full');
            }
            realSetItem.call(this, key, value);
        };
    });
    await page.importFile(file);
    await page.checkEqual('nothing is imported if a part doesn\'t fit', [page.dialogs.at(-1), await getAllSaved(page) === before, await page.isShown('#saveError'), await page.run(() => [finishedSessions.length, routines.length])],
        ['"practice-log.json" was not imported. This browser\'s storage is full or blocked.', true, false, [1, 1]]);

    // the sessions are saved last, so everything before that has to be put back
    await page.run(() => {
        Storage.prototype.setItem = realSetItem;
        window.realPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    });
    await page.importFile(file);
    await page.checkEqual('nor if the sessions don\'t', [page.dialogs.at(-1), await getAllSaved(page) === before, await page.run(() => [finishedSessions.length, routines.length, activitySuggestions.length])],
        ['"practice-log.json" was not imported. This browser\'s storage is full or blocked.', true, [1, 1, 7]]);

    await page.run(() => {
        IDBObjectStore.prototype.put = realPut;
        // another browser tab saves a session while this one is asking
        const realConfirm = window.confirm;
        window.confirm = () => {
            window.confirm = realConfirm;
            testDatabase.replace([finishedSessions[0], { ...finishedSessions[0], id: '3' }]);
            return true;
        };
    });
    await page.importFile(file);
    await page.checkEqual('a session from another tab is kept', (await getSaved(page)).sessions.map(({ id }) => id), ['1', '2', '3']);

    await page.run(() => document.getElementById('saveError').hidden = false);
    await page.click('#backupBtn');
    const beforeUnsaved = await getAllSaved(page);
    await page.importFile(createFile({ sessions: [createSession('4', '')] }));
    await page.checkEqual('nothing is imported while there are changes that couldn\'t be saved', [page.dialogs.at(-1), await getAllSaved(page) === beforeUnsaved, await page.isShown('#saveError')],
        ['"practice-log.json" was not imported. This browser\'s storage is full or blocked.', true, true]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});
