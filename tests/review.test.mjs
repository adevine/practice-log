// The Review tab: a week, month or year of practice, and logging, changing and deleting a session

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const ROUTINE = { id: 'a', name: 'Morning', activities: [{ name: 'Warm-up', minutes: 5, notes: 'Vibrato' }, { name: 'Scales', minutes: 10 }] };

const createActivity = (name, plannedMinutes, minutes = 0, notes = '') => ({ name, plannedMinutes, seconds: minutes * 60, notes });
// The times are in the time zone of this computer, e.g. "2025-03-05T16:30". The browser uses the same one.
const createSession = (id, start, end, activities, other = {}) =>
    ({ id, start: new Date(start).toISOString(), end: new Date(end).toISOString(), routine: null, notes: '', activities, ...other });
const EVENING = createSession('1', '2025-03-05T18:30:20', '2025-03-05T19:15:40',
    [{ ...createActivity('Scales', 10, 0, 'G major'), seconds: 615 }, createActivity('Etudes', 10)], { routine: { id: 'x', name: 'Evening' }, notes: 'Tired' });

// Opens the page on a Friday, in the same week as EVENING
async function open(page, savedData = {}) {
    await page.setNow('2025-03-07T14:00');
    await page.openWith(Object.fromEntries(Object.entries({ routines: [ROUTINE], ...savedData })
        .map(([key, value]) => [key, JSON.stringify(Array.isArray(value) ? { [key]: value } : value)])));
}

const inRow = (number, selector) => `#sessionRows li:nth-child(${number}) ${selector}`;
// without the time they were changed, which backup.test.mjs checks
const getSessions = async page => (await page.getSavedSessions()).map(({ changedAt, ...session }) => session);
const getValues = (page, selector) => page.run(selector => [...document.querySelectorAll(selector)].map(({ value }) => value), selector);
const getTimes = page => getValues(page, '.session-times input');
const isFormShown = page => page.isShown('#sessionForm');

// What some elements show, with a space between the texts
const getTexts = (page, selector) => page.run(selector => [...document.querySelectorAll(selector)].map(item => {
    const texts = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const parts = [];
    while (texts.nextNode()) {
        parts.push(texts.currentNode.data);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
}), selector);
// e.g. ["Today 45 min", "4:30 PM · Morning Scales 45 45 min"]
const getList = page => getTexts(page, '#reviewDetails .day-heading, #reviewDetails .logged-session');
const getHeading = page => page.text('#reviewHeading');
// e.g. ["1 h 30 min total", "2 days practiced", "45 min per practice day"]
const getNumbers = page => getTexts(page, '.review-numbers div');

test('the list of sessions', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.openTab('Review');
    await page.checkEqual('there is an explanation if there are none', [await getList(page), await page.isShown('#noSessions')], [[], true]);

    const html = '<img src=x onerror="window.isHacked = true">';
    await open(page, {
        sessions: [
            createSession('1', '2025-03-05T08:05', '2025-03-05T09:00', [createActivity('Scales', 5, 20), createActivity('Etudes', 5)], { routine: { id: 'a', name: 'Old name' } }),
            createSession('2', '2025-03-05T23:50', '2025-03-06T00:50', [createActivity('Scales', 5, 10), createActivity(html, 5, 50)], { routine: { id: 'x', name: html } }),
            createSession('3', '2025-03-07T12:00', '2025-03-07T12:05', [createActivity('Songs', 0, 5)]),
            createSession('4', '2025-03-06T12:00', '2025-03-06T12:05', [createActivity('Songs', 0, 5)])
        ]
    });
    await page.openTab('Review');
    await page.checkEqual('it shows them by day, the newest first', await getList(page), [
        'Today 5 min', '12:00 PM Songs 5 5 min',
        'Yesterday 5 min', '12:00 PM Songs 5 5 min',
        'Wed, Mar 5 1 h 20 min', `11:50 PM · ${html} Scales 10 · ${html} 50 1 h`, '8:05 AM · Morning Scales 20 20 min'
    ]);
    await page.checkEqual('HTML is shown as text', await page.run(() => window.isHacked ?? false), false);
    await page.saveInOtherTab('sessions', { sessions: [EVENING] });
    await page.checkEqual('it is updated when something is saved in another browser tab', await getList(page),
        ['Wed, Mar 5 10 min', '6:30 PM · Evening Scales 10 10 min']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

// A few sessions in two years. March 3, 2025 is a Monday.
const HISTORY = [
    createSession('1', '2024-12-31T10:00', '2024-12-31T10:30', [createActivity('Scales', 10, 30, 'Last year')]),
    createSession('2', '2025-02-10T10:00', '2025-02-10T11:00', [createActivity('Etudes', 10, 60)]),
    createSession('3', '2025-03-02T10:00', '2025-03-02T10:20', [createActivity('Scales', 10, 20, 'On Sunday')]),
    createSession('4', '2025-03-03T09:00', '2025-03-03T09:30', [createActivity('Scales', 10, 10, 'On Monday\nSlowly'), createActivity('Etudes', 10, 20)], { routine: { id: 'a', name: 'Morning' } }),
    createSession('5', '2025-03-03T19:00', '2025-03-03T19:30', [createActivity('scales', 10, 15), createActivity('Etudes', 10, 15)]),
    createSession('6', '2025-03-07T10:00', '2025-03-07T10:20', [createActivity('Etudes', 10, 20), createActivity('Songs', 10)])
];
const getChart = page => page.run(() => [...document.querySelectorAll('#reviewChart button')].filter(({ disabled }) => !disabled).map(({ title }) => title));
const clickInChart = async (page, title) => {
    await page.run(title => document.querySelectorAll('#reviewChart button').forEach(button => button.classList.toggle('to-click', button.title.startsWith(title))), title);
    await page.click('#reviewChart .to-click');
};
const setPeriod = (page, period) => page.click(`.periods button[data-period="${period}"]`);
const getDisabled = page => page.run(() => [earlierBtn.disabled, laterBtn.disabled]);

test('a week', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: HISTORY });
    await page.openTab('Review');
    await page.checkEqual('it opens with this week', [await getHeading(page), await getDisabled(page)], ['This week', [false, true]]);
    await page.checkEqual('it starts on Monday', await getTexts(page, '.bar-label'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    await page.checkEqual('the numbers', await getNumbers(page), ['1 h 20 min total', '2 days practiced', '40 min per practice day']);
    await page.checkEqual('the chart', [await getChart(page), await getTexts(page, '.bar-btn.today')], [['Mon, Mar 3: 1 h', 'Fri, Mar 7: 20 min'], ['20 Fri']]);
    await page.checkEqual('the time per activity, without skipped ones, and ignoring upper and lower case', await getTexts(page, '.activity-total'), ['Etudes 55 min', 'scales 25 min']);
    await page.checkEqual('the sessions', (await getList(page)).length, 5);

    await clickInChart(page, 'Mon');
    await page.checkEqual('clicking a day shows only its sessions', [await getList(page), await getTexts(page, '.activity-total')],
        [['Mon, Mar 3 1 h', '7:00 PM scales 15 · Etudes 15 30 min', '9:00 AM · Morning Scales 10 · Etudes 20 30 min'], []]);
    await page.checkEqual('the day keeps the focus', await page.run(() => document.activeElement.matches('.bar-btn.selected')), true);
    await clickInChart(page, 'Mon');
    await page.checkEqual('clicking it again shows everything', (await getList(page)).length, 5);

    await page.click('#earlierBtn');
    await page.checkEqual('the week before', [await getHeading(page), await getNumbers(page)], ['Feb 24 - Mar 2', ['20 min total', '1 day practiced', '20 min per practice day']]);
    await page.click('#earlierBtn');
    await page.checkEqual('a week without practice', [await getHeading(page), await getNumbers(page), await page.text('.review-hint')],
        ['Feb 17 - 23', ['0 min total', '0 days practiced', '0 min per practice day'], 'No practice in this week.']);
    for (let i = 0; i < 7; i++) {
        await page.click('#earlierBtn');
    }
    await page.checkEqual('there is nothing before the first week', [await getHeading(page), await getDisabled(page)], ['Dec 30 - Jan 5', [true, false]]);

    await page.openTab('Practice');
    await page.openTab('Review');
    await page.checkEqual('the tab always opens with this week', await getHeading(page), 'This week');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a new week, month or year without practice yet', async t => {
    const page = await openBrowser(t);
    const getHint = async () => [await getHeading(page), await page.text('.review-hint'), await getTexts(page, '#reviewDetails .filter-btn')];
    await page.setNow('2025-03-10T09:00'); // a Monday
    await page.openWith({ sessions: JSON.stringify({ sessions: HISTORY }) });
    await page.openTab('Review');
    await page.checkEqual('it says when the last session was, so that nobody thinks they are gone', await getHint(),
        ['This week', 'No practice in this week yet. Your last session was on Friday, Mar 7.', ['‹ Show that week']]);
    await page.click('#reviewDetails .filter-btn');
    await page.checkEqual('the button shows its week', [await getHeading(page), (await getList(page)).length], ['Mar 3 - 9', 5]);
    await page.checkEqual('the heading has the focus', await page.run(() => document.activeElement.id), 'reviewHeading');

    await page.setNow('2026-01-01T09:00');
    await page.openWith({ sessions: JSON.stringify({ sessions: HISTORY }) });
    await page.openTab('Review');
    await setPeriod(page, 'month');
    await page.checkEqual('a new month, with the year of the last session', await getHint(),
        ['January 2026', 'No practice in this month yet. Your last session was on Friday, Mar 7, 2025.', ['‹ Show that month']]);
    await setPeriod(page, 'year');
    await page.click('#reviewDetails .filter-btn');
    await page.checkEqual('the button in a new year', await getHeading(page), '2025');

    await page.openWith({ sessions: JSON.stringify({ sessions: [createSession('1', '2026-02-10T10:00', '2026-02-10T11:00', [createActivity('Etudes', 10, 60)])] }) });
    await page.openTab('Review');
    await page.checkEqual('without an earlier session', await getHint(), ['This week', 'No practice in this week.', []]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a month', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: HISTORY });
    await page.openTab('Review');
    await setPeriod(page, 'month');
    await page.checkEqual('it shows this month', [await getHeading(page), await getNumbers(page), await getDisabled(page)],
        ['March 2025', ['1 h 40 min total', '3 days practiced', '33 min per practice day'], [false, true]]);
    await page.checkEqual('the days with practice', await getChart(page), ['Sun, Mar 2: 20 min', 'Mon, Mar 3: 1 h', 'Fri, Mar 7: 20 min']);
    await page.checkEqual('days with more practice are darker', await page.run(() => [...document.querySelectorAll('.calendar-day:enabled')].map(({ className }) => className.match(/shade-./)[0])), ['shade-2', 'shade-4', 'shade-2']);
    await page.checkEqual('it doesn\'t list all sessions', [await getList(page), await page.text('.review-hint')], [[], 'Click a day to see its sessions.']);

    // the column of March 1, which is a Saturday
    const getColumn = language => page.run(language => {
        Object.defineProperty(navigator, 'language', { value: language, configurable: true });
        updateReviewTab();
        const items = [...document.querySelectorAll('.calendar > *')];
        return [items.slice(0, 7).map(({ textContent }) => textContent).join(''), items.findIndex(item => item.matches('.calendar-day')) % 7];
    }, language);
    await page.checkEqual('in the US, the calendar starts on Sunday', await getColumn('en-US'), ['SMTWTFS', 6]);
    await page.checkEqual('in Germany on Monday', await getColumn('de-DE'), ['MTWTFSS', 5]);
    await page.checkEqual('in Egypt on Saturday', await getColumn('ar-EG'), ['SSMTWTF', 0]);

    await clickInChart(page, 'Mon, Mar 3');
    await page.checkEqual('clicking a day shows its sessions', (await getList(page)).length, 3);
    await page.click('#reviewDetails .filter-btn');
    await page.checkEqual('there is a button to go back', await getList(page), []);
    await clickInChart(page, 'Sun, Mar 2');
    await setPeriod(page, 'week');
    await page.checkEqual('changing to a week shows the one with the chosen day', await getHeading(page), 'Feb 24 - Mar 2');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a year', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: HISTORY });
    await page.openTab('Review');
    await setPeriod(page, 'year');
    await page.checkEqual('it shows this year', [await getHeading(page), await getNumbers(page), await getChart(page)],
        ['2025', ['2 h 40 min total', '4 days practiced', '40 min per practice day'], ['February: 1 h', 'March: 1 h 40 min']]);
    await page.checkEqual('in hours', (await getTexts(page, '.bar-btn')).slice(0, 4), ['J', '1 F', '1.7 M', 'A']);
    await setPeriod(page, 'month');
    await page.checkEqual('changing to a month shows this month', await getHeading(page), 'March 2025');
    await setPeriod(page, 'year');
    await clickInChart(page, 'February');
    await page.checkEqual('clicking a month opens it', [await getHeading(page), await getNumbers(page)], ['February 2025', ['1 h total', '1 day practiced', '1 h per practice day']]);
    await setPeriod(page, 'year');
    await page.click('#earlierBtn');
    await page.checkEqual('the year before', [await getHeading(page), await getChart(page), await getDisabled(page)], ['2024', ['December: 30 min'], [true, false]]);
    await page.checkEqual('many hours are shown without minutes', await page.run(() => [formatMinutes(5999), formatMinutes(6040)]), ['99 h 59 min', '101 h']);
});

test('one activity', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: HISTORY });
    await page.openTab('Review');
    await setPeriod(page, 'month');
    await page.click('.activity-total:nth-of-type(2)');
    await page.checkEqual('everything is only for that one', [await page.text('#activityFilterBtn'), await getNumbers(page), await getChart(page)],
        ['Only scales ✕', ['45 min total', '2 days practiced', '23 min per practice day'], ['Sun, Mar 2: 20 min', 'Mon, Mar 3: 25 min']]);
    await page.checkEqual('with its notes', await getTexts(page, '#reviewDetails > *'), ['Notes for scales', 'Mon, Mar 3 · Morning 10 min On Monday Slowly', 'Sun, Mar 2 20 min On Sunday']);
    await setPeriod(page, 'year');
    await page.click('#earlierBtn');
    await page.checkEqual('also in another period', await getTexts(page, '#reviewDetails > *'), ['Notes for scales', 'Tue, Dec 31, 2024 30 min Last year']);
    await page.click('#activityFilterBtn');
    await page.checkEqual('the button shows everything again', [await page.isShown('#activityFilterBtn'), await getTexts(page, '.activity-total')], [false, ['Scales 30 min']]);

    await open(page, { sessions: Array.from({ length: 20 }, (_, i) => ({ ...HISTORY[5], id: String(i), activities: [createActivity('Scales', 5, 5, `Note ${i}`)] })) });
    await page.openTab('Review');
    await page.click('.activity-total');
    const countNotes = async () => (await getTexts(page, '.review-note')).length;
    await page.checkEqual('long lists are shown in parts', [await countNotes(), await page.text('#moreNotesBtn')], [15, 'Show more (5)']);
    await page.click('#moreNotesBtn');
    await page.checkEqual('Show more shows the rest', [await countNotes(), await page.run(() => document.getElementById('moreNotesBtn'))], [20, null]);

    await page.saveInOtherTab('sessions', { sessions: [HISTORY[1]] });
    await page.checkEqual('if the activity is gone, everything is shown again', await page.isShown('#activityFilterBtn'), false);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('Review after saving a session', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: HISTORY });
    await page.click('#logSessionBtn');
    await page.choose('#logRoutine', 'a');
    await page.choose('#sessionDay', '2025-01-15');
    await page.choose('#sessionStart', '10:00');
    await page.click('#saveSessionBtn');
    await page.checkEqual('it shows the week of an earlier session', [await getHeading(page), (await getList(page))[0]], ['Jan 13 - 19', 'Wed, Jan 15 15 min']);
    await setPeriod(page, 'month');
    await clickInChart(page, 'Wed, Jan 15');
    await page.click('.logged-session');
    await page.choose('#sessionDay', '2025-02-20');
    await page.click('#saveSessionBtn');
    await page.checkEqual('and the new day if that was changed', [await getHeading(page), (await getList(page))[0]], ['February 2025', 'Thu, Feb 20 15 min']);
    await page.click('.logged-session');
    await page.click('#cancelSessionBtn');
    await page.checkEqual('Cancel goes back to the same day', [await getHeading(page), (await getList(page))[0]], ['February 2025', 'Thu, Feb 20 15 min']);
    await page.click('.logged-session');
    await page.click('#deleteSessionBtn');
    await page.checkEqual('after deleting the only session of a day, the month is shown', [await getHeading(page), await getChart(page)], ['February 2025', ['Mon, Feb 10: 1 h']]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('logging an earlier session', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click('#logSessionBtn');
    await page.checkEqual('the form opens in the Review tab', [await isFormShown(page), await page.isShown('#reviewView'), await page.isShown('#practiceSection')], [true, false, false]);
    const today = await page.run(() => getDateAndTimeInputValues(null).day);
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
        [false, ['Wed, Mar 5 1 h 3 min', '11:30 PM · Morning Warm-up 5 · Scales 55 · Trills 3 1 h 3 min'], 'Session saved: 1 h 3 min']);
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
    await page.checkEqual('Cancel changes nothing, and goes back to the list', [await getSessions(page), await page.isShown('#reviewView')], [[EVENING], true]);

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
    const other = { ...EVENING, id: '2', start: '2025-03-04T12:00:00.000Z' };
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

test('when sessions can\'t be saved', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: [EVENING] });
    await page.openTab('Review');
    await page.click('.logged-session');
    await page.type(inRow(1, '.activity-minutes'), '20');
    await page.run(() => IDBObjectStore.prototype.put = IDBObjectStore.prototype.delete = () => { throw new DOMException('Full', 'QuotaExceededError'); });
    await page.click('#saveSessionBtn');
    await page.checkEqual('the form stays open, with a message', [await isFormShown(page), page.dialogs, await getValues(page, inRow(1, '.activity-minutes'))],
        [true, ['This could not be saved. Your browser\'s storage may be full or blocked.'], ['20']]);
    await page.click('#cancelSessionBtn');
    await page.checkEqual('the list doesn\'t show the change', (await getList(page))[0], 'Wed, Mar 5 10 min');

    await page.click('.logged-session');
    await page.click('#deleteSessionBtn');
    await page.checkEqual('a session that can\'t be deleted stays open too', [await isFormShown(page), await page.run(() => finishedSessions.length)], [true, 1]);
    await page.click('#cancelSessionBtn');
    await page.run(() => {
        routines = [{ id: 'a', name: 'Morning', activities: [{ name: 'Scales', minutes: 5 }] }];
        return offerToRenameActivity('Scales', 'Major scales');
    });
    await page.checkEqual('an activity that can\'t be renamed in the sessions isn\'t renamed in the routines either',
        await page.run(() => [finishedSessions, routines].map(([{ activities }]) => activities[0].name)), ['Scales', 'Scales']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the Review tab on a phone', async t => {
    const page = await openBrowser(t);
    const long = 'Averyveryveryveryverylongnamewithoutanyspacesinitatallreally';
    for (const width of [320, 393]) {
        await page.setSize(width, 700);
        await open(page, { sessions: [{ ...EVENING, routine: { id: 'x', name: long }, activities: [{ ...createActivity(long, 600, 600, long), plannedNotes: long }] }] });
        const getOverflow = () => page.run(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
        await page.openTab('Review');
        for (const period of ['year', 'month', 'week']) {
            await setPeriod(page, period);
            await page.checkEqual(`a ${period} fits on a screen of ${width} pixels`, await getOverflow(), 0);
        }
        await page.click('.activity-total');
        await page.checkEqual('one activity too', await getOverflow(), 0);
        await page.click('#activityFilterBtn');
        await page.click('.logged-session');
        await page.checkEqual('and the form', await getOverflow(), 0);
    }
});
