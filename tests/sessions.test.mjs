// Going through a session step by step, finishing and discarding it, and how it's saved. The timers are in timers.test.mjs.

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
const inActivity = (number, selector) => `#sessionActivities > li:nth-child(${number}) ${selector}`;

const getSaved = (page, key) => page.run(key => JSON.parse(localStorage.getItem('practiceLog.' + key)), key);
const getSavedList = async (page, key) => (await getSaved(page, key))[key];
const isInSession = async page => [await page.isShown('#sessionView'), await page.isShown('#routinesView')].join() === 'true,false';
const getRows = page => page.run(() => [...document.querySelectorAll('#sessionActivities > li')].map(item =>
    item.matches('.session-step') ? `[${item.querySelector('.session-name').textContent}]` : item.innerText.replace(/\s+/g, ' ').trim()));
const getButtons = page => page.run(() => [...document.querySelectorAll('.step-buttons button')].filter(button => !button.hidden)
    .map(button => button.textContent + (button.classList.contains('solid-btn') ? '*' : '')));
const enterMinutes = async (page, minutes) => {
    await page.click('.edit-time-btn');
    await page.type('.session-step .activity-minutes', minutes);
    await page.click('.edit-time-btn');
};
const getShownNames = page => page.run(() => [...document.querySelectorAll('.session-name')].map(({ textContent }) => textContent));
const getValue = (page, selector) => page.run(selector => document.querySelector(selector).value, selector);

test('a session with a routine', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await page.checkEqual('it replaces the list of routines', await isInSession(page), true);
    await page.checkEqual('it has the activities of the routine, and the first one is open', await getRows(page), ['[Scales]', 'Etudes 10 min']);
    await page.checkEqual('with the planned time', [await page.text('.step-time'), await page.text('.step-planned')], ['0:00', '/ 5 min']);
    await page.check('it shows when it started', /^Started at .+ · 0 min practiced$/.test(await page.text('#sessionInfo')), await page.text('#sessionInfo'));

    await page.click('#finishSessionBtn');
    await page.checkEqual('it can\'t be finished without minutes', [await page.isShown('#sessionError'), await isInSession(page)], [true, true]);

    await enterMinutes(page, '7');
    await page.checkEqual('typing minutes updates the total', (await page.text('#sessionInfo')).split(' · ')[1], '7 min practiced');
    await page.checkEqual('and hides the message', await page.isShown('#sessionError'), false);
    await page.type('.session-step textarea', 'G major\nSlowly');
    await page.type('#sessionNotes', 'Out of tune today');

    // as if the browser was closed in between
    await page.reload();
    await page.checkEqual('it\'s still there after a reload', await isInSession(page), true);
    await page.checkEqual('with everything that was typed', [await page.text('.step-time'),
        await getValue(page, '.session-step textarea'), await getValue(page, '#sessionNotes')], ['7:00', 'G major\nSlowly', 'Out of tune today']);

    await page.click('#finishSessionBtn');
    await page.checkEqual('Finish goes back to the routines', await isInSession(page), false);
    await page.checkEqual('with a message', [await page.isShown('#toast'), await page.text('#toast')], [true, 'Session saved: 7 min']);
    const [{ id, start, end, ...saved }, ...others] = await getSavedList(page, 'sessions');
    await page.checkEqual('it is saved, also the skipped activity', [saved, others], [{
        routine: { id: 'a', name: 'Short' },
        notes: 'Out of tune today',
        activities: [createActivity('Scales', 5, 7, 'G major\nSlowly'), createActivity('Etudes', 10)]
    }, []]);
    await page.check('with an id and times', id.length > 10 && Date.now() - Date.parse(start) < 60000 && Date.parse(end) > Date.parse(start), { id, start, end });
    await page.checkEqual('there is no current session any more', await getSaved(page, 'currentSession'), null);
    await page.checkEqual('the routine isn\'t changed', await getSavedList(page, 'routines'), [ROUTINE]);
    await page.reload();
    await page.checkEqual('also after a reload', await isInSession(page), false);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('going from step to step', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: [{ ...ROUTINE, activities: [...ROUTINE.activities, { name: 'Songs', minutes: 20 }] }] });
    await page.click(START_BUTTON);
    await page.checkEqual('the buttons at the start', await getButtons(page), ['Start timer*', 'Did 5 min', 'Skip']);
    await page.click('.done-btn');
    await page.checkEqual('"Did 5 min" enters the planned time and opens the next one', await getRows(page), ['✓ Scales 5 min', '[Etudes]', 'Songs 20 min']);
    await page.checkEqual('the next button to click has the focus', await page.run(() => document.activeElement.textContent), 'Start timer');
    await page.checkEqual('no timer was started', (await getSaved(page, 'currentSession')).activities.some(({ timerStart }) => timerStart), false);

    await enterMinutes(page, '4');
    await page.checkEqual('the buttons once there is a time', await getButtons(page), ['Resume', 'Done*', 'Skip']);
    await page.click('.skip-btn');
    await page.checkEqual('Skip opens the next one without a question', [await getRows(page), page.dialogs], [['✓ Scales 5 min', 'Etudes skipped Undo', '[Songs]'], []]);
    await page.checkEqual('a skipped activity doesn\'t count', (await page.text('#sessionInfo')).split(' · ')[1], '5 min practiced');
    await page.checkEqual('the session isn\'t done yet', [await page.isShown('#allDone'), await page.run(() => finishSessionBtn.className)], [false, 'outlined-btn']);

    await page.click('.done-btn');
    await page.checkEqual('after the last one', [await getRows(page), await page.isShown('#allDone'), await page.run(() => finishSessionBtn.className)],
        [['✓ Scales 5 min', 'Etudes skipped Undo', '✓ Songs 20 min'], true, 'solid-btn']);
    await page.reload();
    await page.checkEqual('it\'s the same after a reload', await getRows(page), ['✓ Scales 5 min', 'Etudes skipped Undo', '✓ Songs 20 min']);

    await page.click(inActivity(2, '.undo-btn'));
    await page.checkEqual('Undo opens it again, with its time', [await getRows(page), await page.text('.step-time'), await page.isShown('#allDone')],
        [['✓ Scales 5 min', '[Etudes]', '✓ Songs 20 min'], '4:00', false]);
    await page.click(inActivity(1, '.session-row'));
    await page.click(inActivity(3, '.session-row'));
    await page.checkEqual('only looking at one that is done keeps it done', await getRows(page), ['✓ Scales 5 min', 'Etudes 4:00 / 10 min', '[Songs]']);
    await page.click('.done-btn');
    await page.checkEqual('after the last one, it goes back to one that isn\'t done', await getRows(page), ['✓ Scales 5 min', '[Etudes]', '✓ Songs 20 min']);
    await page.click('.skip-btn');
    await page.click('#finishSessionBtn');
    await page.checkEqual('a skipped activity is saved without its time', (await getSavedList(page, 'sessions'))[0].activities,
        [createActivity('Scales', 5, 5), createActivity('Etudes', 10), createActivity('Songs', 20, 20)]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('editing the time', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    for (const [typed, shown] of [['601', '600'], ['-5', ''], ['2.6', '3'], ['0', ''], ['', ''], ['12', '12']]) {
        await page.click('.edit-time-btn');
        await page.type('.session-step .activity-minutes', typed);
        await page.click('#sessionHeading');
        await page.checkEqual(`"${typed}" becomes "${shown}"`, [await getValue(page, '.session-step .activity-minutes'),
            (await getSaved(page, 'currentSession')).activities[0].seconds], [shown, Number(shown) * 60]);
        await page.click('.edit-time-btn');
    }
    await page.click('.edit-time-btn');
    await page.type('.session-step .activity-minutes', '8');
    await page.pressEnter();
    await page.checkEqual('Enter closes the text box', [await page.isShown('.session-step .activity-minutes'), await page.text('.step-time')], [false, '8:00']);
    await page.click('.edit-time-btn');
    await page.type('.session-step .activity-minutes', '9');
    await page.click('.done-btn');
    await page.checkEqual('Done works right after typing', await getRows(page), ['✓ Scales 9 min', '[Etudes]']);
    await page.click(inActivity(1, '.session-row'));
    await enterMinutes(page, '');
    await page.click(inActivity(2, '.session-row'));
    await page.checkEqual('without a time, it isn\'t done any more', await getRows(page), ['Scales 5 min', '[Etudes]']);
});

test('adding and removing activities', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click('#startEmptyBtn');
    await page.checkEqual('a session can start without a routine', [await isInSession(page), await getShownNames(page), (await getSaved(page, 'currentSession')).routine], [true, [], null]);
    await page.type('#newActivity', '  Vibrato ');
    await page.pressEnter();
    await page.type('#newActivity', 'Etudes');
    await page.click('#addActivityForm button');
    await page.type('#newActivity', '  ');
    await page.pressEnter();
    await page.checkEqual('activities can be added, and the first one stays open', await getRows(page), ['[Vibrato]', 'Etudes']);
    await page.checkEqual('they have no planned time', [await page.text('.step-planned'), await page.isShown('.step-progress'), await getButtons(page)], ['', false, ['Start timer*', 'Remove']]);
    await page.checkEqual('new names are suggested from now on', (await getSavedList(page, 'activitySuggestions')).at(-1), { name: 'Vibrato' });

    await page.click('.remove-btn');
    await page.checkEqual('an empty one is removed without a question', [await getRows(page), page.dialogs], [['[Etudes]'], []]);
    await enterMinutes(page, '5');
    page.acceptDialogs = false;
    await page.click('.remove-btn');
    await page.checkEqual('otherwise it asks first', [await getRows(page), page.dialogs],
        [['[Etudes]'], ['Are you sure you want to remove "Etudes" from this session, with its time and notes?']]);
    page.acceptDialogs = true;
    await page.click('.done-btn');
    await page.checkEqual('there is no "That was everything" without a routine', await page.isShown('#allDone'), false);
    await page.type('#newActivity', 'Songs');
    await page.pressEnter();
    await page.checkEqual('a new one opens if nothing else is open', await getRows(page), ['✓ Etudes 5 min', '[Songs]']);
    await page.click(inActivity(1, '.session-row'));
    await page.click('.remove-btn');
    await page.checkEqual('after the question it\'s removed', (await getSaved(page, 'currentSession')).activities, [createActivity('Songs', 0)]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the details of an activity', async t => {
    const page = await openBrowser(t);
    await open(page, {
        sessions: [
            createFinished('1', '2025-03-05T12:00:00.000Z', [createActivity('scales', 5, 5, 'Newest notes')]),
            createFinished('2', '2025-03-04T12:00:00.000Z', [createActivity('Scales', 5, 5, 'Older notes')]),
            createFinished('3', '2025-03-06T12:00:00.000Z', [createActivity('Scales', 5, 5, ' ')])
        ]
    });
    await page.click(START_BUTTON);
    await page.checkEqual('it shows the newest notes from before', await page.text('.last-time'), 'Last time (Mar 5, 2025): Newest notes');
    await page.type('.session-step textarea', 'Today');
    await page.click(inActivity(2, '.session-row'));
    await page.checkEqual('clicking another one opens it instead', await getRows(page), ['Scales Today 5 min', '[Etudes]']);
    await page.checkEqual('nothing is shown if there are no notes from before', await page.isShown('.last-time'), false);
});

test('notes in the routine', async t => {
    const page = await openBrowser(t);
    const html = '<img src=x onerror="window.isHacked = true">';
    await open(page, { routines: [{ ...ROUTINE, activities: [{ ...ROUTINE.activities[0], notes: 'Vibrato\nSlowly ' + html }, ROUTINE.activities[1]] }] });
    await page.click(START_BUTTON);
    await page.checkEqual('the card shows them, as text', [await page.text('.planned-notes'), await page.run(() => window.isHacked ?? false)], ['Vibrato\nSlowly ' + html, false]);
    await page.checkEqual('the notes of the session are still empty', await getValue(page, '.session-step textarea'), '');
    await page.click('.done-btn');
    await page.checkEqual('nothing is shown for an activity without them', await page.isShown('.planned-notes'), false);
    await page.click('#finishSessionBtn');
    await page.checkEqual('the session keeps a copy', (await getSavedList(page, 'sessions'))[0].activities,
        [{ ...createActivity('Scales', 5, 5), plannedNotes: 'Vibrato\nSlowly ' + html }, createActivity('Etudes', 10)]);
    await open(page, { routines: [{ ...ROUTINE, activities: [{ ...ROUTINE.activities[0], notes: 5 }] }] });
    await page.checkEqual('notes that aren\'t a text aren\'t used', await page.run(() => routines[0].id), 'sample');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('notes from last time in several routines', async t => {
    const page = await openBrowser(t);
    const warmUp = [{ name: 'Warm-up', minutes: 5 }];
    const createWithRoutine = (id, start, routine, notes) => ({ ...createFinished(id, start, [createActivity('Warm-up', 5, 5, notes)]), routine });
    const getLastTime = async routineNumber => {
        await page.click(routineNumber ? `#routineList li:nth-child(${routineNumber}) .solid-btn` : '#startEmptyBtn');
        if (!routineNumber) {
            await page.type('#newActivity', 'Warm-up');
            await page.pressEnter();
        }
        const text = await page.text('.last-time');
        await page.click('#discardSessionBtn');
        return text;
    };
    await open(page, {
        routines: [{ id: 'm', name: 'Morning A', activities: warmUp }, { id: 'e', name: 'Evening', activities: warmUp }, { id: 'n', name: 'New', activities: warmUp }],
        sessions: [
            createWithRoutine('1', '2025-03-02T12:00:00.000Z', { id: 'm', name: 'Morning' }, 'Vibrato'),
            createWithRoutine('2', '2025-03-01T12:00:00.000Z', { id: 'm', name: 'Morning' }, 'Older'),
            createWithRoutine('3', '2025-03-03T12:00:00.000Z', { id: 'e', name: 'Evening' }, 'Martele'),
            createWithRoutine('4', '2025-03-04T12:00:00.000Z', { id: 'x', name: 'Deleted' }, 'String crossing'),
            createWithRoutine('5', '2025-03-03T12:00:00.000Z', null, 'No routine')
        ]
    });
    await page.checkEqual('the same routine comes first, with its new name', await getLastTime(1), 'Last time (Mar 2, 2025, Morning A): Vibrato');
    await page.checkEqual('also for another routine', await getLastTime(2), 'Last time (Mar 3, 2025, Evening): Martele');
    await page.checkEqual('otherwise the newest notes are shown, also from a deleted routine', await getLastTime(3), 'Last time (Mar 4, 2025, Deleted): String crossing');
    await page.checkEqual('also without a routine', await getLastTime(null), 'Last time (Mar 4, 2025, Deleted): String crossing');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('discarding a session', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await page.click('#discardSessionBtn');
    await page.checkEqual('there is no question if nothing was entered', [await isInSession(page), page.dialogs], [false, []]);
    await page.click(START_BUTTON);
    await page.type('#sessionNotes', 'Something');
    page.acceptDialogs = false;
    await page.click('#discardSessionBtn');
    await page.checkEqual('otherwise it asks first', [await isInSession(page), page.dialogs],
        [true, ['Are you sure you want to discard this session? This cannot be undone.']]);
    page.acceptDialogs = true;
    await page.click('#discardSessionBtn');
    await page.checkEqual('nothing is saved', [await isInSession(page), await getSaved(page, 'currentSession'), await getSaved(page, 'sessions')], [false, null, null]);
});

test('renaming an activity', async t => {
    const page = await openBrowser(t);
    await open(page, {
        activitySuggestions: [{ name: 'Scales' }],
        sessions: [createFinished('1', '2025-03-05T12:00:00.000Z', [createActivity('scales', 5, 5)]), createFinished('2', '2025-03-05T12:00:00.000Z', [createActivity('Etudes', 5, 5)])],
        currentSession: createSession('3', new Date().toISOString(), [createActivity('Scales', 5)])
    });
    await page.click('#settingsBtn');
    await page.type('#suggestionList input', 'Major scales');
    await page.pressEnter();
    await page.click('#closeSettingsBtn');
    await page.checkEqual('it asks about routines and sessions', page.dialogs, ['Also rename "Scales" to "Major scales" in 1 routine and 2 sessions?']);
    await page.checkEqual('finished sessions are changed', (await getSavedList(page, 'sessions')).map(({ activities }) => activities[0].name), ['Major scales', 'Etudes']);
    await page.checkEqual('and the current one', [(await getSaved(page, 'currentSession')).activities[0].name, await getShownNames(page)], ['Major scales', ['Major scales']]);
});

test('saved data', async t => {
    const page = await openBrowser(t);
    const good = createSession('1', '2025-03-05T12:00:00.000Z', [createActivity('Scales', 5, 5)]);
    await open(page, { currentSession: good });
    await page.check('an older session shows its day', (await page.text('#sessionInfo')).startsWith('Started on Mar 5, 2025 at '), await page.text('#sessionInfo'));

    const withActivity = change => ({ ...good, activities: [{ ...good.activities[0], ...change }] });
    for (const unrecognized of [5, {}, { ...good, start: 'yesterday' }, { ...good, notes: null }, { ...good, routine: 5 }, { ...good, routine: { id: 'a' } }, withActivity({ name: '' }),
        withActivity({ seconds: '60' }), withActivity({ seconds: -1 }), withActivity({ plannedMinutes: 601 }), withActivity({ notes: 5 }), withActivity({ plannedNotes: 5 }),
        withActivity({ status: 'other' }), withActivity({ timerStart: 5 }), { ...good, activities: [1, 2].map(() => ({ ...good.activities[0], timerStart: good.start })) }]) {
        await open(page, { currentSession: unrecognized, sessions: [{ ...good, end: 5 }] });
        await page.checkEqual(`${JSON.stringify(unrecognized)} isn't used, but kept`, [await isInSession(page), await getSaved(page, 'currentSession.unrecognized')], [false, unrecognized]);
    }
    await page.checkEqual('sessions without a good end aren\'t used either', [await page.run(() => sessions), (await getSaved(page, 'sessions.unrecognized')).sessions.length], [[], 1]);

    const html = '<img src=x onerror="window.isHacked = true">';
    await open(page, {
        sessions: [createFinished('1', '2025-03-05T12:00:00.000Z', [createActivity(html, 5, 5, html)])],
        currentSession: createSession('2', '2025-03-05T12:00:00.000Z', [createActivity(html, 5, 5, html)], html)
    });
    await page.checkEqual('HTML is shown as text in the card', await page.run(() => [document.querySelectorAll('main img').length, window.isHacked ?? false]), [0, false]);
    await page.click('.done-btn');
    await page.checkEqual('and in the list', await page.run(() => [document.querySelectorAll('main img').length, window.isHacked ?? false]), [0, false]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the browser\'s storage is full', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await enterMinutes(page, '5');
    await page.run(() => {
        window.originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    });
    await page.click('#finishSessionBtn');
    await page.checkEqual('there is a message, and the session stays open', [await page.isShown('#saveError'), await isInSession(page)], [true, true]);
    await page.run(() => Storage.prototype.setItem = window.originalSetItem);
    await page.click('#finishSessionBtn');
    await page.checkEqual('it can be finished once there is room', [await page.isShown('#saveError'), await isInSession(page), (await getSavedList(page, 'sessions')).length], [false, false, 1]);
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

test('using two browser tabs', async t => {
    const page = await openBrowser(t);
    const session = createSession('1', new Date().toISOString(), [createActivity('Scales', 5, 5)]);
    await open(page);
    await page.saveInOtherTab('currentSession', session);
    await page.checkEqual('a session started there is shown', await getShownNames(page), ['Scales']);
    await page.saveInOtherTab('sessions', {
        sessions: [createFinished('1', session.start, session.activities), createFinished('0', session.start, session.activities)],
        other: 5
    });
    await page.click('#finishSessionBtn');
    await page.checkEqual('finishing it twice saves it once, and keeps the others', (await getSavedList(page, 'sessions')).map(({ id }) => id).sort(), ['0', '1']);
    await page.checkEqual('with anything else saved next to them', (await getSaved(page, 'sessions')).other, 5);

    await page.click('#newRoutineBtn');
    await page.type('#routineName', 'Typing');
    await page.saveInOtherTab('currentSession', session);
    await page.checkEqual('a routine that is being edited stays open', [await page.isShown('#routineEditor'), await getValue(page, '#routineName')], [true, 'Typing']);
    await page.click('#cancelRoutineBtn');
    await page.checkEqual('and the session is shown after that', await isInSession(page), true);
    await page.saveInOtherTab('currentSession', null);
    await page.checkEqual('it closes when it\'s finished there', await isInSession(page), false);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('a session on a phone', async t => {
    const page = await openBrowser(t);
    const long = 'Averyveryveryveryverylongnamewithoutanyspacesinitatallreally';
    for (const width of [320, 393]) {
        await page.setSize(width, 700);
        await open(page, { currentSession: createSession('1', '2025-03-05T12:00:00.000Z', [createActivity('Scales', 600, 600, long + long), createActivity(long, 0)]) });
        const getOverflow = () => page.run(() => [document.documentElement.scrollWidth - innerWidth,
            ...[...document.querySelectorAll('.step-buttons button')].map(button => button.scrollWidth - button.clientWidth)].filter(width => width > 0));
        await page.checkEqual(`everything fits on a screen of ${width} pixels`, await getOverflow(), []);
        await page.click(inActivity(2, '.session-row'));
        await page.checkEqual('also with a long name', await getOverflow(), []);
    }
});
