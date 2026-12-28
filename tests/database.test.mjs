// Saving and loading the finished sessions when something goes wrong with the browser's database, or is done twice

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const ROUTINE = { id: 'a', name: 'Short', activities: [{ name: 'Scales', minutes: 5 }, { name: 'Etudes', minutes: 10 }] };

const createActivity = (name, plannedMinutes, minutes = 0, notes = '') => ({ name, plannedMinutes, seconds: minutes * 60, notes });
const createSession = (id, start, activities, notes = '') => ({ id, start, notes, activities });
const createFinished = (id, start, activities) => ({ ...createSession(id, start, activities), end: start });

// Opens the page with the given data. Lists are saved inside an object, e.g. { sessions: [...] }.
const open = (page, savedData = {}) => page.openWith(Object.fromEntries(Object.entries({ routines: [ROUTINE], ...savedData })
    .map(([key, value]) => [key, JSON.stringify(Array.isArray(value) ? { [key]: value } : value)])));

const START_BUTTON = '#routineList .solid-btn';

const getSaved = (page, key) => page.run(key => JSON.parse(localStorage.getItem('practiceLog.' + key)), key);
const getSavedList = async (page, key) => key === 'sessions' ? page.getSavedSessions() : (await getSaved(page, key))[key];
const isInSession = async page => [await page.isShown('#sessionView'), await page.isShown('#routinesView')].join() === 'true,false';
const enterMinutes = async (page, minutes) => {
    await page.click('.edit-time-btn');
    await page.type('.session-step .activity-minutes', minutes);
    await page.click('.edit-time-btn');
};

test('when a session can\'t be saved', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await enterMinutes(page, '5');
    await page.run(() => {
        window.originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    });
    await page.click('#finishSessionBtn');
    await page.checkEqual('there is a message, and the session stays open', [page.dialogs, await isInSession(page)],
        [['This could not be saved. Your browser\'s storage may be full or blocked.'], true]);
    await page.run(() => IDBObjectStore.prototype.put = window.originalPut);
    await page.click('#finishSessionBtn');
    await page.checkEqual('it can be finished once there is room', [await isInSession(page), (await getSavedList(page, 'sessions')).length], [false, 1]);

    await page.click(START_BUTTON);
    await enterMinutes(page, '5');
    await page.run(() => Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); });
    await page.type('#sessionNotes', 'Tired');
    await page.checkEqual('there is a message if the current session can\'t be saved', await page.isShown('#saveError'), true);
    await page.click('#finishSessionBtn');
    await page.checkEqual('but it can still be finished', (await getSavedList(page, 'sessions')).map(({ notes }) => notes).sort(), ['', 'Tired']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the database doesn\'t answer', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await enterMinutes(page, '5');
    await page.run(() => {
        window.lateRequests = [];
        window.originalOpen = IDBFactory.prototype.open;
        IDBFactory.prototype.open = () => {
            const request = {};
            lateRequests.push(request);
            return request;
        };
    });
    const start = Date.now();
    await page.run(() => finishSession());
    await page.check('it stops waiting after 5 seconds', Math.abs(Date.now() - start - 5000) < 1000, Date.now() - start);
    await page.checkEqual('with a message, and the session stays open', [page.dialogs.length, await isInSession(page)], [1, true]);
    // now it answers after all
    await page.run(async () => {
        const request = originalOpen.call(indexedDB, 'practiceLog', 1);
        await new Promise(resolve => request.onsuccess = resolve);
        lateRequests[0].result = request.result;
        lateRequests[0].onsuccess();
    });
    await page.checkEqual('a late answer isn\'t used', await getSavedList(page, 'sessions'), []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the database can\'t be used', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.run(() => IDBDatabase.prototype.transaction = () => { throw new DOMException('Gone', 'NotFoundError'); });
    const start = Date.now();
    await page.checkEqual('a session isn\'t saved', await page.run(() => saveSessionsToIndexedDB([{ id: '1' }])), false);
    await page.check('and it says so right away', Date.now() - start < 2000, Date.now() - start);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the sessions can\'t be loaded', async t => {
    const page = await openBrowser(t);
    const current = createSession('2', new Date().toISOString(), [createActivity('Scales', 5, 5)]);
    await page.runBeforeOpening('if (window === top && location.pathname === "/") { window.originalOpen = IDBFactory.prototype.open; IDBFactory.prototype.open = () => { throw new Error("Blocked"); }; }');
    await open(page, { sessions: [createFinished('1', current.start, current.activities)], currentSession: current });
    await page.checkEqual('there is a message, and the current session can go on', [await page.isShown('#loadError'), await isInSession(page)], [true, true]);
    await page.openTab('Review');
    await page.checkEqual('the Review tab doesn\'t say that there are none', await page.isShown('#noSessions'), false);
    await page.click('#backupBtn');
    await page.click('#saveBackupBtn');
    await page.checkEqual('there is no backup file without them', await page.text('#toast'), 'The backup file was not saved, as your sessions could not be loaded.');
    await page.click('#backupBtn');
    await page.click('#exportCsvBtn');
    await page.checkEqual('nor an export for a spreadsheet', await page.text('#toast'), 'Your sessions could not be loaded.');
    await page.click('#backupBtn');
    await page.importFile(JSON.stringify({ app: 'practiceLog', version: 1, activitySuggestions: [], routines: [], sessions: [] }));
    await page.checkEqual('and nothing can be imported', page.dialogs, ['"practice-log.json" was not imported. Your sessions could not be loaded.']);
    await page.click('#closeBackupBtn');

    await page.run(() => IDBFactory.prototype.open = originalOpen);
    await page.openTab('Practice');
    await page.click('#finishSessionBtn');
    await page.checkEqual('everything is back once it works again', [await page.isShown('#loadError'), await page.run(() => finishedSessions.map(({ id }) => id).sort())], [false, ['1', '2']]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the page was closed while finishing a session', async t => {
    const page = await openBrowser(t);
    const session = createSession('1', new Date().toISOString(), [createActivity('Scales', 5, 5)]);
    await open(page, { sessions: [{ ...session, end: session.start }], currentSession: session });
    await page.checkEqual('it isn\'t shown again as the current one', [await isInSession(page), await getSaved(page, 'currentSession'), (await getSavedList(page, 'sessions')).length], [false, null, 1]);
});

test('clicking Finish twice', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await enterMinutes(page, '5');
    await page.run(async () => {
        await Promise.all([finishSession(), finishSession()]); // the second one before the first has saved it
    });
    await page.checkEqual('it is saved once', [(await getSavedList(page, 'sessions')).length, await isInSession(page)], [1, false]);
    await page.checkEqual('the button can be used for the next session', await page.run(() => document.getElementById('finishSessionBtn').disabled), false);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});
