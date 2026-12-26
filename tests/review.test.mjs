// The list of sessions in the Review tab, and logging, changing and deleting a session there

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const ROUTINE = { id: 'a', name: 'Morning', activities: [{ name: 'Warm-up', minutes: 5, notes: 'Vibrato' }, { name: 'Scales', minutes: 10 }] };

const createActivity = (name, plannedMinutes, minutes = 0, notes = '') => ({ name, plannedMinutes, seconds: minutes * 60, notes });
// The times are in the time zone of this computer, e.g. "2025-03-05T16:30". The browser uses the same one.
const createSession = (id, start, end, activities, other = {}) =>
    ({ id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), routine: null, notes: '', activities, ...other });
const EVENING = createSession('1', '2025-03-05T18:30:20', '2025-03-05T19:15:40',
    [{ ...createActivity('Scales', 10, 0, 'G major'), seconds: 615 }, createActivity('Etudes', 10)], { routine: { id: 'x', name: 'Evening' }, notes: 'Tired' });

const open = (page, savedData = {}) => page.openWith(Object.fromEntries(Object.entries({ routines: [ROUTINE], ...savedData })
    .map(([key, value]) => [key, JSON.stringify(Array.isArray(value) ? { [key]: value } : value)])));

const inRow = (number, selector) => `#sessionRows li:nth-child(${number}) ${selector}`;
const getSessions = page => page.run(() => JSON.parse(localStorage.getItem('practiceLog.sessions'))?.sessions ?? []);
const getValues = (page, selector) => page.run(selector => [...document.querySelectorAll(selector)].map(({ value }) => value), selector);
const getTimes = page => getValues(page, '.session-times input');
const isFormShown = page => page.isShown('#sessionForm');

// What the list shows, with a space between the texts, e.g. ["Today 45 min", "4:30 PM · Morning Scales 45 45 min"]
const getList = page => page.run(() => [...document.getElementById('sessionList').children].map(item => {
    const texts = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const parts = [];
    while (texts.nextNode()) {
        parts.push(texts.currentNode.data);
    }
    return parts.join(' ').replace(/\s+/g, ' ');
}));

test('the list of sessions', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.openTab('Review');
    await page.checkEqual('there is an explanation if there are none', [await getList(page), await page.isShown('#noSessions')], [[], true]);

    const atNoon = daysAgo => {
        const date = new Date();
        date.setDate(date.getDate() - daysAgo);
        date.setHours(12, 0, 0, 0);
        return date;
    };
    const html = '<img src=x onerror="window.isHacked = true">';
    await open(page, {
        sessions: [
            createSession('1', '2025-03-05T08:05', '2025-03-05T09:00', [createActivity('Scales', 5, 20), createActivity('Etudes', 5)], { routine: { id: 'a', name: 'Old name' } }),
            createSession('2', '2025-03-05T23:50', '2025-03-06T00:50', [createActivity('Scales', 5, 10), createActivity(html, 5, 50)], { routine: { id: 'x', name: html } }),
            createSession('3', atNoon(0), atNoon(0), [createActivity('Songs', 0, 5)]),
            createSession('4', atNoon(1), atNoon(1), [createActivity('Songs', 0, 5)])
        ]
    });
    await page.openTab('Review');
    await page.checkEqual('it shows them by day, the newest first', await getList(page), [
        'Today 5 min', '12:00 PM Songs 5 5 min',
        'Yesterday 5 min', '12:00 PM Songs 5 5 min',
        'Wed, Mar 5, 2025 1 h 20 min', `11:50 PM · ${html} Scales 10 · ${html} 50 1 h`, '8:05 AM · Morning Scales 20 20 min'
    ]);
    await page.checkEqual('HTML is shown as text', await page.run(() => window.isHacked ?? false), false);
    await page.saveInOtherTab('sessions', { sessions: [EVENING] });
    await page.checkEqual('it is updated when something is saved in another browser tab', await getList(page),
        ['Wed, Mar 5, 2025 10 min', '6:30 PM · Evening Scales 10 10 min']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('logging an earlier session', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click('#logSessionBtn');
    await page.checkEqual('the form opens in the Review tab', [await isFormShown(page), await page.isShown('#sessionsView'), await page.isShown('#practiceSection')], [true, false, false]);
    const today = await page.run(() => getTimeValues(null).day);
    await page.checkEqual('for today, without a time', await getTimes(page), [today, '', '']);
    await page.checkEqual('the end isn\'t asked, and there is nothing to delete', [await page.isShown('#sessionEnd'), await page.isShown('#deleteSessionBtn')], [false, false]);
    await page.click('#cancelSessionBtn');
    await page.checkEqual('Cancel goes back to the Practice tab', await page.isShown('#routinesView'), true);

    await page.click('#logSessionBtn');
    await page.choose('#logRoutine', 'a');
    await page.checkEqual('a routine fills in the activities with the planned minutes', [await getValues(page, '#sessionRows .activity-name'), await getValues(page, '#sessionRows .activity-minutes')],
        [['Warm-up', 'Scales'], ['5', '10']]);
    await page.checkEqual('and shows what was planned', await page.run(() => [...document.querySelectorAll('#sessionRows .activity-planned')].map(({ textContent }) => textContent)),
        ['Planned: 5 min · Vibrato', 'Planned: 10 min']);
    await page.checkEqual('with the total', await page.text('#sessionFormTotal'), 'Total: 15 min');
    await page.type(inRow(2, '.activity-minutes'), '55');
    page.acceptDialogs = false;
    await page.choose('#logRoutine', '');
    await page.checkEqual('it asks before replacing changes', [page.dialogs, await getValues(page, '#logRoutine'), await getValues(page, '#sessionRows .activity-minutes')],
        [['Replace the activities you have entered?'], ['a'], ['5', '55']]);
    page.acceptDialogs = true;

    await page.openTab('Practice');
    await page.click('#logSessionBtn');
    await page.checkEqual('what was typed is still there after looking at another tab', await getValues(page, '#sessionRows .activity-minutes'), ['5', '55']);

    await page.click('#saveSessionBtn');
    await page.checkEqual('it needs a start time', [await isFormShown(page), await page.run(() => document.activeElement.id)], [true, 'sessionStart']);
    await page.choose('#sessionDay', '2025-03-05');
    await page.choose('#sessionStart', '23:30');
    await page.click(inRow(1, '.add-note-btn'));
    await page.type(inRow(1, '.activity-notes'), 'Went well');
    await page.click('#addSessionRowBtn');
    await page.type(inRow(3, '.activity-minutes'), '3');
    await page.click('#saveSessionBtn');
    await page.checkEqual('minutes without a name aren\'t lost', await isFormShown(page), true);
    await page.type(inRow(3, '.activity-name'), ' Trills ');
    await page.click('#addSessionRowBtn');
    await page.type('#sessionFormNotes', 'At a friend\'s');
    await page.click('#saveSessionBtn');

    await page.checkEqual('Save shows it in the list', [await isFormShown(page), await getList(page), await page.text('#toast')],
        [false, ['Wed, Mar 5, 2025 1 h 3 min', '11:30 PM · Morning Warm-up 5 · Scales 55 · Trills 3 1 h 3 min'], 'Session saved: 1 h 3 min']);
    const [{ id, ...saved }] = await getSessions(page);
    const { id: unused, ...expected } = createSession('', '2025-03-05T23:30', '2025-03-06T00:33',
        [{ ...createActivity('Warm-up', 5, 5, 'Went well'), plannedNotes: 'Vibrato' }, createActivity('Scales', 10, 55), createActivity('Trills', 0, 3)],
        { routine: { id: 'a', name: 'Morning' }, notes: 'At a friend\'s' });
    await page.checkEqual('it is saved like other sessions, with an end that fits the minutes', saved, expected);
    await page.check('with an id', id.length > 10, id);
    await page.checkEqual('only the new name is added to the suggestions', await page.run(() => activitySuggestions.slice(-2).map(({ name }) => name)), ['Sight Reading', 'Trills']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('changing a session', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: [EVENING] });
    const openFirst = async () => {
        await page.openTab('Review');
        await page.click('.logged-session');
    };
    await openFirst();
    await page.checkEqual('the form shows it', [await page.text('#sessionFormHeading'), await page.text('#sessionFormRoutine'), await getTimes(page), await getValues(page, '#sessionFormNotes'),
        await getValues(page, '#sessionRows .activity-name'), await getValues(page, '#sessionRows .activity-minutes'), await getValues(page, '#sessionRows .activity-notes')],
        ['Edit session', 'Evening', ['2025-03-05', '18:30', '19:15'], ['Tired'], ['Scales', 'Etudes'], ['10', ''], ['G major', '']]);
    await page.checkEqual('it can\'t get another routine', await page.isShown('#logRoutine'), false);
    await page.click('#saveSessionBtn');
    await page.checkEqual('saving without changes keeps the exact times', await getSessions(page), [EVENING]);

    await openFirst();
    await page.type(inRow(1, '.activity-minutes'), '20');
    await page.click('#cancelSessionBtn');
    await page.checkEqual('Cancel changes nothing, and goes back to the list', [await getSessions(page), await page.isShown('#sessionsView')], [[EVENING], true]);

    await openFirst();
    await page.choose('#sessionStart', '23:15');
    await page.choose('#sessionEnd', '00:10');
    await page.type(inRow(2, '.activity-minutes'), '30');
    await page.click(inRow(1, '.delete-btn'));
    await page.click('#saveSessionBtn');
    await page.checkEqual('Save changes it, also when it goes past midnight', await getSessions(page),
        [createSession('1', '2025-03-05T23:15', '2025-03-06T00:10', [createActivity('Etudes', 10, 30)], { routine: EVENING.routine, notes: 'Tired' })]);

    await openFirst();
    await page.type(inRow(1, '.activity-minutes'), '');
    await page.click('#saveSessionBtn');
    await page.checkEqual('it needs at least a minute', [await isFormShown(page), await page.isShown('#sessionFormError')], [true, true]);
    await page.type(inRow(1, '.activity-minutes'), '601');
    await page.click('#saveSessionBtn');
    await page.checkEqual('and not too many', await isFormShown(page), true);
    await page.choose('#sessionDay', '2999-01-01');
    await page.type(inRow(1, '.activity-minutes'), '30');
    await page.click('#saveSessionBtn');
    await page.checkEqual('and a day that isn\'t in the future', await isFormShown(page), true);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('deleting a session', async t => {
    const page = await openBrowser(t);
    const other = { ...EVENING, id: '2', start: '2025-03-01T12:00:00.000Z' };
    await open(page, { sessions: [EVENING, other] });
    await page.openTab('Review');
    await page.click('.logged-session');
    page.acceptDialogs = false;
    await page.click('#deleteSessionBtn');
    await page.checkEqual('it asks first', [page.dialogs, await getSessions(page)], [['Are you sure you want to delete this session? This cannot be undone.'], [EVENING, other]]);
    page.acceptDialogs = true;
    await page.click('#deleteSessionBtn');
    await page.checkEqual('only that one is deleted', [await getSessions(page), (await getList(page)).length, await isFormShown(page)], [[other], 2, false]);
});

test('changes from elsewhere while the form is open', async t => {
    const page = await openBrowser(t);
    const other = { ...EVENING, id: '2' };
    await open(page, { sessions: [EVENING], activitySuggestions: [{ name: 'Scales' }] });
    await page.openTab('Review');
    await page.click('.logged-session');
    await page.type('#sessionFormNotes', 'Better');
    await page.saveInOtherTab('sessions', { sessions: [EVENING, other] });
    await page.click('#settingsBtn');
    await page.type('#suggestionList input', 'Major scales');
    await page.pressEnter();
    await page.click('#closeSettingsBtn');
    await page.click('#saveSessionBtn');
    await page.checkEqual('a session from another browser tab is kept, and a renamed activity stays renamed',
        (await getSessions(page)).map(({ id, notes, activities }) => [id, notes, activities[0].name]), [['1', 'Better', 'Major scales'], ['2', 'Tired', 'Major scales']]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the browser\'s storage is full', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: [EVENING] });
    await page.openTab('Review');
    await page.click('.logged-session');
    await page.type(inRow(1, '.activity-minutes'), '20');
    await page.run(() => Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); });
    await page.click('#saveSessionBtn');
    await page.checkEqual('the form stays open, with a message', [await isFormShown(page), await page.isShown('#saveError'), await getValues(page, inRow(1, '.activity-minutes'))], [true, true, ['20']]);
    await page.click('#cancelSessionBtn');
    await page.checkEqual('the list doesn\'t show the change', (await getList(page))[0], 'Wed, Mar 5, 2025 10 min');
});

test('the Review tab on a phone', async t => {
    const page = await openBrowser(t);
    const long = 'Averyveryveryveryverylongnamewithoutanyspacesinitatallreally';
    for (const width of [320, 393]) {
        await page.setSize(width, 700);
        await open(page, { sessions: [{ ...EVENING, routine: { id: 'x', name: long }, activities: [{ ...createActivity(long, 600, 600, long), plannedNotes: long }] }] });
        const getOverflow = () => page.run(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
        await page.openTab('Review');
        await page.checkEqual(`the list fits on a screen of ${width} pixels`, await getOverflow(), 0);
        await page.click('.logged-session');
        await page.checkEqual('and the form', await getOverflow(), 0);
    }
});
