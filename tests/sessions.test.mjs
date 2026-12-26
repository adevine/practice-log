// Starting, filling in, finishing and discarding a session, and how it's saved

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
const getShownNames = page => page.run(() => [...document.querySelectorAll('.session-name')].map(({ textContent }) => textContent));
const getValue = (page, selector) => page.run(selector => document.querySelector(selector).value, selector);

test('a session with a routine', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await page.checkEqual('it replaces the list of routines', await isInSession(page), true);
    await page.checkEqual('it has the activities of the routine', await page.run(() => [...document.querySelectorAll('.session-row')]
        .map(row => row.innerText.replace(/\s+/g, ' ').trim())), ['Scales / 5 min ✕', 'Etudes / 10 min ✕']);
    await page.check('it shows when it started', /^Started at .+ · 0 min practiced$/.test(await page.text('#sessionInfo')), await page.text('#sessionInfo'));

    await page.click('#finishSessionBtn');
    await page.checkEqual('it can\'t be finished without minutes', [await page.isShown('#sessionError'), await isInSession(page)], [true, true]);

    await page.type(inActivity(1, '.activity-minutes'), '7');
    await page.checkEqual('typing minutes updates the total', (await page.text('#sessionInfo')).split(' · ')[1], '7 min practiced');
    await page.checkEqual('and hides the message', await page.isShown('#sessionError'), false);
    await page.click(inActivity(1, '.session-toggle'));
    await page.type(inActivity(1, 'textarea'), 'G major\nSlowly');
    await page.type('#sessionNotes', 'Out of tune today');

    // as if the browser was closed in between
    await page.reload();
    await page.checkEqual('it\'s still there after a reload', await isInSession(page), true);
    await page.checkEqual('with everything that was typed', [await getValue(page, inActivity(1, '.activity-minutes')),
        await getValue(page, inActivity(1, 'textarea')), await getValue(page, '#sessionNotes')], ['7', 'G major\nSlowly', 'Out of tune today']);

    await page.click('#finishSessionBtn');
    await page.checkEqual('Finish goes back to the routines', await isInSession(page), false);
    await page.checkEqual('with a message', [await page.isShown('#toast'), await page.text('#toast')], [true, 'Session saved: 7 min']);
    const [{ id, start, end, ...saved }, ...others] = await getSavedList(page, 'sessions');
    await page.checkEqual('it is saved, also the skipped activity', [saved, others], [{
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

test('minutes', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    for (const [typed, shown] of [['601', '600'], ['-5', ''], ['2.6', '3'], ['0', ''], ['', ''], ['12', '12']]) {
        await page.type(inActivity(1, '.activity-minutes'), typed);
        await page.click('#sessionHeading');
        await page.checkEqual(`"${typed}" becomes "${shown}"`, [await getValue(page, inActivity(1, '.activity-minutes')),
            (await getSaved(page, 'currentSession')).activities[0].seconds], [shown, Number(shown) * 60]);
    }
});

test('adding and removing activities', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click('#startEmptyBtn');
    await page.checkEqual('a session can start without a routine', [await isInSession(page), await getShownNames(page)], [true, []]);
    await page.type('#newActivity', '  Vibrato ');
    await page.pressEnter();
    await page.type('#newActivity', 'Etudes');
    await page.click('#addActivityForm button');
    await page.type('#newActivity', '  ');
    await page.pressEnter();
    await page.checkEqual('activities can be added', await getShownNames(page), ['Vibrato', 'Etudes']);
    await page.checkEqual('they have no planned time', await page.text(inActivity(1, '.session-planned')), 'min');
    await page.checkEqual('the details of the last one are open', [await page.isShown(inActivity(1, '.session-details')),
        await page.isShown(inActivity(2, '.session-details'))], [false, true]);
    await page.checkEqual('new names are suggested from now on', (await getSavedList(page, 'activitySuggestions')).at(-1), { name: 'Vibrato' });

    await page.click(inActivity(2, '.remove-activity-btn'));
    await page.checkEqual('an empty one is removed without a question', [await getShownNames(page), page.dialogs], [['Vibrato'], []]);
    await page.type(inActivity(1, '.activity-minutes'), '5');
    page.acceptDialogs = false;
    await page.click(inActivity(1, '.remove-activity-btn'));
    await page.checkEqual('otherwise it asks first', [await getShownNames(page), page.dialogs],
        [['Vibrato'], ['Are you sure you want to remove "Vibrato" from this session, with its time and notes?']]);
    page.acceptDialogs = true;
    await page.click(inActivity(1, '.remove-activity-btn'));
    await page.checkEqual('and then removes it', (await getSaved(page, 'currentSession')).activities, []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('removing several activities', async t => {
    const page = await openBrowser(t);
    await page.setSize(393, 400); // too small for the whole list, so the page has to scroll
    await open(page, { currentSession: createSession('1', new Date().toISOString(), ['A', 'B', 'C', 'D', 'E', 'F'].map(name => createActivity(name, 5))) });
    await page.click(inActivity(6, '.session-toggle'));
    await page.click(inActivity(4, '.remove-activity-btn'));
    const { y } = await page.run(() => ({ y: scrollY }));
    await page.check('the page doesn\'t scroll back to the top', y > 0, y);
    await page.click(inActivity(4, '.remove-activity-btn'));
    await page.checkEqual('the right ones are removed', await getShownNames(page), ['A', 'B', 'C', 'F']);
    await page.checkEqual('details of another activity stay open', await page.isShown(inActivity(4, '.session-details')), true);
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
    await page.checkEqual('they are closed at first', await page.isShown(inActivity(1, '.session-details')), false);
    await page.click(inActivity(1, '.session-toggle'));
    await page.checkEqual('clicking the name opens them, with the newest notes from before', await page.text(inActivity(1, '.last-time')),
        'Last time (Mar 5, 2025): Newest notes');
    await page.checkEqual('the name keeps the focus', await page.run(() => document.activeElement.className), 'session-toggle');
    await page.type(inActivity(1, 'textarea'), 'Today');
    await page.checkEqual('there is no preview while open', await page.isShown(inActivity(1, '.session-preview')), false);
    await page.click(inActivity(2, '.session-toggle'));
    await page.checkEqual('only one is open', [await page.isShown(inActivity(1, '.session-details')), await page.isShown(inActivity(2, '.session-details'))], [false, true]);
    await page.checkEqual('the closed one shows its notes', await page.text(inActivity(1, '.session-preview')), 'Today');
    await page.checkEqual('nothing is shown if there are no notes from before', await page.isShown(inActivity(2, '.last-time')), false);
    await page.click(inActivity(2, '.session-toggle'));
    await page.checkEqual('clicking the name again closes them', await page.isShown(inActivity(2, '.session-details')), false);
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
    for (const unrecognized of [5, {}, { ...good, start: 'yesterday' }, { ...good, notes: null }, withActivity({ name: '' }),
        withActivity({ seconds: '60' }), withActivity({ seconds: -1 }), withActivity({ plannedMinutes: 601 }), withActivity({ notes: 5 })]) {
        await open(page, { currentSession: unrecognized, sessions: [{ ...good, end: 5 }] });
        await page.checkEqual(`${JSON.stringify(unrecognized)} isn't used, but kept`, [await isInSession(page), await getSaved(page, 'currentSession.unrecognized')], [false, unrecognized]);
    }
    await page.checkEqual('sessions without a good end aren\'t used either', [await page.run(() => sessions), (await getSaved(page, 'sessions.unrecognized')).sessions.length], [[], 1]);

    const html = '<img src=x onerror="window.isHacked = true">';
    await open(page, {
        sessions: [createFinished('1', '2025-03-05T12:00:00.000Z', [createActivity(html, 5, 5, html)])],
        currentSession: createSession('2', '2025-03-05T12:00:00.000Z', [createActivity(html, 5, 5, html)], html)
    });
    await page.click(inActivity(1, '.session-toggle'));
    await page.checkEqual('HTML is shown as text', await page.run(() => [document.querySelectorAll('main img').length, window.isHacked ?? false]), [0, false]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when the browser\'s storage is full', async t => {
    const page = await openBrowser(t);
    await open(page);
    await page.click(START_BUTTON);
    await page.type(inActivity(1, '.activity-minutes'), '5');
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
    await page.checkEqual('finishing it twice saves it once, and keeps the others', (await getSavedList(page, 'sessions')).map(({ id }) => id), ['0', '1']);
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
        await page.click(inActivity(2, '.session-toggle'));
        await page.checkEqual(`nothing is wider than a screen of ${width} pixels`, await page.run(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0);
    }
});
