// The Backup dialog with backup files and the export for a spreadsheet, and saving when a routine or session was last changed

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const ROUTINES = [
    { id: 'a', name: 'Morning', activities: [{ name: 'Warm-up', minutes: 5, notes: 'Vibrato' }, { name: 'Scales', minutes: 10 }] },
    { id: 'b', name: 'Evening', activities: [{ name: 'Etudes', minutes: 10 }] }
];
const createSession = (id, name, other = {}) => ({
    id, start: '2025-03-05T16:30:00.000Z', end: '2025-03-05T17:00:00.000Z', routine: null, notes: '"Tired", über',
    activities: [{ name, plannedMinutes: 10, seconds: 615, notes: 'Line 1\nLine 2' }], ...other
});
const SESSIONS = [createSession('1', 'Scales'), createSession('2', 'Etudes')];
const CHANGED = '2025-03-06T08:00:00.000Z';
const NOW = '2025-03-07T14:00'; // in the time zone of this computer

async function open(page, savedData = {}) {
    await page.setNow(NOW);
    await page.openWith(Object.fromEntries(Object.entries({ routines: { routines: ROUTINES }, sessions: { sessions: SESSIONS }, ...savedData })
        .map(([key, value]) => [key, JSON.stringify(value)])));
}

async function saveBackup(page) {
    await page.click('#backupBtn');
    await page.click('#saveBackupBtn');
    return page.waitForDownload();
}

// When the routines or sessions with these ids were changed, in minutes after NOW, or null if never
const getChanged = (page, listName) => page.run(async (listName, now) =>
    Object.fromEntries((listName === 'sessions' ? await testDatabase.read() : JSON.parse(localStorage.getItem('practiceLog.' + listName))[listName])
        .map(({ id, changedAt }) => [id, changedAt ? Math.floor((new Date(changedAt) - new Date(now)) / 60000) : null])), listName, NOW);

test('the Backup dialog', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click('#backupBtn');
    await page.checkEqual('the button in the title bar opens it', await page.isShown('#backupDialog'), true);
    await page.click('#backupHeading');
    await page.checkEqual('clicking inside it doesn\'t close it', await page.isShown('#backupDialog'), true);
    await page.click('#closeBackupBtn');
    await page.checkEqual('Close closes it', await page.isShown('#backupDialog'), false);
    await page.click('#backupBtn');
    await page.pressMouse({ x: 5, y: 5 });
    await page.releaseMouse({ x: 5, y: 5 });
    await page.waitFor(() => !document.getElementById('backupDialog').open);
    await page.check('clicking outside it does too', true);
});

test('saving a backup file', async t => {
    const page = await openBrowser(t);
    const sessions = [...SESSIONS, createSession('3', 'Songs', { changedAt: CHANGED, routine: { id: 'a', name: 'Morning' } })];
    await open(page, { sessions: { sessions }, activitySuggestions: { activitySuggestions: [{ name: 'Scales' }] } });
    const { name, contents } = await saveBackup(page);
    await page.checkEqual('the file name has the date', name, 'practice-log-backup-2025-03-07.json');
    await page.checkEqual('the file has everything', JSON.parse(contents),
        { app: 'practiceLog', version: 1, activitySuggestions: [{ name: 'Scales' }], routines: ROUTINES, sessions });
    await page.checkEqual('the dialog closes', await page.isShown('#backupDialog'), false);
    await page.checkEqual('a message says what is in it', await page.text('#toast'), 'Saved a backup file with 3 sessions and 2 routines.');

    await page.click('#routineList .solid-btn');
    const exported = JSON.parse((await saveBackup(page)).contents);
    await page.checkEqual('the session in progress isn\'t in the file', [exported.sessions.length, Object.keys(exported)],
        [3, ['app', 'version', 'activitySuggestions', 'routines', 'sessions']]);
    await page.checkEqual('and the message says so', await page.text('#toast'),
        'Saved a backup file with 3 sessions and 2 routines. The session in progress isn\'t included.');
    await page.checkEqual('the session goes on', await page.isShown('#sessionView'), true);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('exporting the sessions for a spreadsheet', async t => {
    const page = await openBrowser(t);
    const createLocalSession = (id, start, activities, other = {}) =>
        createSession(id, '', { start: new Date(start).toISOString(), notes: '', activities, ...other });
    const createActivity = (name, plannedMinutes, seconds, notes = '', other = {}) => ({ name, plannedMinutes, seconds, notes, ...other });
    await open(page, { sessions: { sessions: [
        createLocalSession('2', '2025-03-06T23:50', [createActivity('Scales, slow', 10, 615, 'Line 1\nSaid "ok"', { plannedNotes: 'G major' }), createActivity('Etudes', 5, 0)],
            { routine: { id: 'a', name: 'Old name' }, notes: 'Très bien' }),
        createLocalSession('1', '2025-03-05T08:05', [createActivity('=1+1', 0, 89, '- slower'), createActivity('Songs', 0, 60, ' @me'), createActivity('A-B', 0, 60, '1 - 2')],
            { routine: { id: 'x', name: 'Deleted' } })
    ] } });
    const saved = await page.run(() => JSON.stringify(Object.entries(localStorage)));
    await page.click('#backupBtn');
    await page.click('#exportCsvBtn');
    const { name, contents } = await page.waitForDownload();
    await page.checkEqual('the file name has the date', name, 'practice-log-2025-03-07.csv');
    await page.checkEqual('there is a row for each activity, the oldest first, without any formulas', contents, '\uFEFF' + [
        'Date,Start,Routine,Activity,Planned minutes,Minutes,What to do,Notes,Session notes',
        '2025-03-05,08:05,Deleted,\'=1+1,,1,,\'- slower,',
        '2025-03-05,08:05,Deleted,Songs,,1,,\' @me,',
        '2025-03-05,08:05,Deleted,A-B,,1,,1 - 2,',
        '2025-03-06,23:50,Morning,"Scales, slow",10,10,G major,"Line 1\nSaid ""ok""",Très bien',
        '2025-03-06,23:50,Morning,Etudes,5,0,,,Très bien',
        ''
    ].join('\r\n'));
    await page.checkEqual('a message says what was exported', [await page.isShown('#backupDialog'), await page.text('#toast')], [false, 'Exported 2 sessions for a spreadsheet.']);
    await page.checkEqual('nothing is saved or changed', await page.run(() => JSON.stringify(Object.entries(localStorage))), saved);
    await page.click('#backupBtn');
    await page.importFile(contents, name);
    await page.checkEqual('it can\'t be imported', page.dialogs,
        ['"practice-log-2025-03-07.csv" was not imported. Only backup files from Practice Log can be imported.']);

    await open(page, { sessions: { sessions: [] } });
    await page.click('#backupBtn');
    await page.click('#exportCsvBtn');
    await page.checkEqual('without sessions, there is only a message', await page.text('#toast'), 'There are no finished sessions to export yet.');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('saving a backup file as a new user, and when the storage is full', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    const exported = JSON.parse((await saveBackup(page)).contents);
    await page.checkEqual('a new user gets the sample routine and default suggestions',
        [exported.routines.map(({ name }) => name), exported.activitySuggestions.length, exported.sessions], [['Daily Practice'], 7, []]);

    await open(page);
    await page.run(() => Storage.prototype.setItem = () => { throw new Error('full'); });
    await page.click('#newRoutineBtn');
    await page.type('#routineName', 'Weekend');
    await page.type('#activityRows .activity-name', 'Scales');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('the page says that it can\'t save', await page.isShown('#saveError'), true);
    const { routines } = JSON.parse((await saveBackup(page)).contents);
    await page.checkEqual('the file has the routine that couldn\'t be saved', routines.map(({ name }) => name), ['Morning', 'Evening', 'Weekend']);
});

test('saving when something was changed', async t => {
    const page = await openBrowser(t);
    await open(page);
    // a routine
    await page.click('#newRoutineBtn');
    await page.type('#routineName', 'Weekend');
    await page.type('#activityRows .activity-name', 'Songs');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('a new routine was never changed', Object.values(await getChanged(page, 'routines')), [null, null, null]);
    await page.run(() => openRoutineEditor(routines[0])); // with notes, and an activity without them
    await page.click('#saveRoutineBtn');
    await page.checkEqual('saving a routine without changes doesn\'t count', Object.values(await getChanged(page, 'routines')), [null, null, null]);
    await page.run(() => openRoutineEditor(routines[1]));
    await page.type('#activityRows .activity-minutes', '15');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('a routine that was edited was changed now', Object.values(await getChanged(page, 'routines')), [null, 0, null]);

    // a session
    await page.run(() => openSessionForm(finishedSessions[0]));
    await page.click('#saveSessionBtn');
    await page.checkEqual('nor does saving a session without changes', await getChanged(page, 'sessions'), { 1: null, 2: null });
    await page.run(() => openSessionForm(finishedSessions[1]));
    await page.type('#sessionFormNotes', 'Better');
    await page.click('#saveSessionBtn');
    await page.checkEqual('so was a session that was edited', await getChanged(page, 'sessions'), { 1: null, 2: 0 });
    await page.run(() => openSessionForm(null));
    await page.choose('#sessionStart', '10:00');
    await page.type('#sessionRows .activity-name', 'Songs');
    await page.type('#sessionRows .activity-minutes', '10');
    await page.click('#saveSessionBtn');
    await page.checkEqual('but not an earlier session that was logged', Object.values(await getChanged(page, 'sessions')), [null, 0, null]);
    await page.reload();
    await page.checkEqual('they are recognized after reloading', await page.run(() => [routines.length, finishedSessions.length]), [3, 3]);

    // renaming an activity
    await open(page, { activitySuggestions: { activitySuggestions: [{ name: 'Scales' }] } });
    await page.click('#settingsBtn');
    await page.type('#suggestionList input', 'Major scales');
    await page.pressEnter();
    await page.checkEqual('renaming an activity changes only the routines and sessions that have it',
        [await getChanged(page, 'routines'), await getChanged(page, 'sessions')], [{ a: 0, b: null }, { 1: 0, 2: null }]);

    // finishing a session
    await page.click('#closeSettingsBtn');
    await page.click('#routineList .solid-btn');
    await page.run(() => { currentSession.activities[0].seconds = 60; return finishSession(); });
    await page.checkEqual('a session that was just finished was never changed', Object.values(await getChanged(page, 'sessions')), [0, null, null]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a changed time that isn\'t valid', async t => {
    const page = await openBrowser(t);
    const sessions = [createSession('1', 'Scales', { changedAt: 5 }), createSession('2', 'Etudes')];
    await open(page, { sessions: { sessions } });
    await page.checkEqual('that session isn\'t used, but kept', [await page.run(() => finishedSessions.map(({ id }) => id)), await page.getSavedSessions()], [['2'], sessions]);
});
