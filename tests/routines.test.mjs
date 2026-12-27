// The list of routines, adding, editing and deleting them, and renaming activities in them

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const SHORT = { id: 'a', name: 'Short', activities: [{ name: 'Scales', minutes: 5 }, { name: 'Etudes', minutes: 10 }, { name: 'New Songs', minutes: 50 }] };
const LONG = { id: 'b', name: 'Long', activities: [{ name: 'scales', minutes: 20 }] };

const openWithRoutines = (page, ...routines) => page.openWith({ routines: JSON.stringify({ routines }) });
const editButton = number => `#routineList li:nth-child(${number}) .outlined-btn`;
const inRow = (number, selector) => `#activityRows li:nth-child(${number}) ${selector}`;

// without the time they were changed, which backup.test.mjs checks
const getSaved = page => page.run(() => JSON.parse(localStorage.getItem('practiceLog.routines')).routines.map(({ changedAt, ...routine }) => routine));
const getSuggestions = page => page.run(() => activitySuggestions.map(({ name }) => name));

// What the list shows, e.g. "Short 1 h 5 min Scales 5 · Etudes 10 · New Songs 50"
const getList = page => page.run(() => [...document.querySelectorAll('.routine-text')].map(({ innerText }) => innerText.replace(/\s+/g, ' ')));

// The rows of the form, e.g. "Scales 5"
const getRows = page => page.run(() => [...document.querySelectorAll('.activity-row')].map(row =>
    [...row.querySelectorAll('input')].map(({ value }) => value).join(' ')));

test('the sample routine', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    const sample = 'Daily Practice 1 h Warm-up 5 · Scales 10 · Etudes 15 · New Songs 20 · Review Songs 10';
    await page.checkEqual('it is there the first time', await getList(page), [sample]);
    await page.click(editButton(1));
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('it can be deleted, after a question', page.dialogs,
        ['Are you sure you want to delete the routine "Daily Practice"? This cannot be undone.']);
    await page.reload();
    await page.checkEqual('it doesn\'t come back', await getList(page), []);
    await page.checkEqual('and there is an explanation instead', await page.isShown('#noRoutines'), true);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('adding a routine', async t => {
    const page = await openBrowser(t);
    await openWithRoutines(page, SHORT);
    await page.click('#newRoutineBtn');
    await page.checkEqual('the form replaces the list', [await page.isShown('#routinesView'), await page.isShown('#routineEditor')], [false, true]);
    await page.checkEqual('it can\'t be deleted yet', await page.isShown('#deleteRoutineBtn'), false);

    await page.click('#saveRoutineBtn');
    await page.checkEqual('it needs a name', await page.run(() => document.activeElement.id), 'routineName');
    await page.type('#routineName', '  Before a   lesson ');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('and an activity', await page.isShown('#routineError'), true);

    await page.type(inRow(1, '.activity-name'), 'etudes');
    await page.pressEnter();
    await page.checkEqual('Enter doesn\'t save it', await page.isShown('#routineEditor'), true);
    await page.type(inRow(1, '.activity-minutes'), '45');
    await page.click('#addActivityBtn');
    await page.checkEqual('the new row has the focus', await page.run(() =>
        document.activeElement === document.querySelector('#activityRows li:last-child .activity-name')), true);
    await page.type(inRow(2, '.activity-name'), ' Shifting ');
    await page.type(inRow(2, '.activity-minutes'), '30');
    await page.click('#addActivityBtn');
    await page.checkEqual('the total leaves out rows without a name', await page.text('#routineTotal'), 'Total: 1 h 15 min');
    await page.click('#saveRoutineBtn');

    await page.checkEqual('it is added to the list', await getList(page),
        ['Short 1 h 5 min Scales 5 · Etudes 10 · New Songs 50', 'Before a lesson 1 h 15 min etudes 45 · Shifting 30']);
    const [, { id, ...saved }] = await getSaved(page);
    await page.checkEqual('it is saved, without the empty row', saved,
        { name: 'Before a lesson', activities: [{ name: 'etudes', minutes: 45 }, { name: 'Shifting', minutes: 30 }] });
    await page.check('it has an id', id.length > 10, id);
    await page.checkEqual('only the new name is added to the suggestions', (await getSuggestions(page)).slice(-2), ['Sight Reading', 'Shifting']);
    await page.click('#newRoutineBtn');
    await page.checkEqual('and suggested in the text boxes', await page.run(() =>
        document.querySelector('.activity-row .activity-name').list.lastElementChild.value), 'Shifting');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('starting a new routine from an existing one', async t => {
    const page = await openBrowser(t);
    await page.openWith({ routines: JSON.stringify({ routines: [SHORT, LONG] }), activitySuggestions: '{"activitySuggestions":[{"name":"Etudes"}]}' });
    const shortRows = ['Scales 5', 'Etudes 10', 'New Songs 50'];
    const getStartFrom = () => page.run(() => document.getElementById('startFrom').selectedOptions[0].text);

    await page.click('#newRoutineBtn');
    await page.checkEqual('all routines can be chosen', await page.run(() =>
        [...document.getElementById('startFrom').options].map(({ text }) => text)), ['An empty routine', 'Short', 'Long']);
    await page.checkEqual('it starts empty', [await getStartFrom(), await getRows(page)], ['An empty routine', [' 10']]);
    await page.checkEqual('no text box has the focus, as that would open the keyboard on phones',
        await page.run(() => document.activeElement.tagName), 'H2');

    await page.choose('#startFrom', 'a');
    await page.checkEqual('choosing one fills in its activities', await getRows(page), shortRows);
    await page.checkEqual('and the total', await page.text('#routineTotal'), 'Total: 1 h 5 min');
    await page.checkEqual('but not the name', await page.run(() => document.getElementById('routineName').value), '');
    await page.choose('#startFrom', 'b');
    await page.checkEqual('another one replaces them', await getRows(page), ['scales 20']);
    await page.choose('#startFrom', '');
    await page.checkEqual('it can be empty again', await getRows(page), [' 10']);
    await page.checkEqual('without a question, as nothing was typed', page.dialogs, []);

    await page.type('#routineName', 'Copy');
    await page.choose('#startFrom', 'a');
    await page.type(inRow(1, '.activity-minutes'), '15');
    page.acceptDialogs = false;
    await page.choose('#startFrom', 'b');
    await page.checkEqual('it asks before replacing changes', page.dialogs, ['Replace the activities you have entered?']);
    await page.checkEqual('Cancel keeps them', [await getStartFrom(), await getRows(page)], ['Short', ['Scales 15', ...shortRows.slice(1)]]);
    page.acceptDialogs = true;
    await page.choose('#startFrom', 'b');
    await page.checkEqual('OK replaces them, but not the name', [await getRows(page), await page.run(() => document.getElementById('routineName').value)],
        [['scales 20'], 'Copy']);

    await page.choose('#startFrom', 'a');
    await page.click(inRow(3, '.delete-btn'));
    await page.click('#addActivityBtn');
    await page.type(inRow(3, '.activity-name'), 'Trills');
    await page.click('#saveRoutineBtn');
    const [first, second, { id, ...copy }] = await getSaved(page);
    await page.checkEqual('the original isn\'t changed', [first, second], [SHORT, LONG]);
    await page.checkEqual('the new one is saved', copy,
        { name: 'Copy', activities: [...SHORT.activities.slice(0, 2), { name: 'Trills', minutes: 10 }] });
    await page.check('with its own id', !['a', 'b', ''].includes(id), id);
    await page.checkEqual('only the typed name is added to the suggestions', await getSuggestions(page), ['Etudes', 'Trills']);

    await page.click(editButton(1));
    await page.checkEqual('the dropdown isn\'t there when editing', await page.isShown('#startFrom'), false);
    await openWithRoutines(page);
    await page.click('#newRoutineBtn');
    await page.checkEqual('or if there are no routines', await page.isShown('#startFrom'), false);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('editing a routine', async t => {
    const page = await openBrowser(t);
    await openWithRoutines(page, SHORT, LONG);
    await page.click(editButton(1));
    await page.checkEqual('the form shows it', [await page.run(() => document.getElementById('routineName').value), await getRows(page)],
        ['Short', ['Scales 5', 'Etudes 10', 'New Songs 50']]);

    const getDisabled = () => page.run(() => [...document.querySelectorAll('.activity-buttons button')].map(({ disabled }) => disabled ? 'x' : '-').join(''));
    await page.checkEqual('the first can\'t move up, and the last not down', await getDisabled(), 'x-----' + '-x-');
    await page.click(inRow(1, '.down-btn'));
    await page.checkEqual('the down button', await getRows(page), ['Etudes 10', 'Scales 5', 'New Songs 50']);
    await page.click(inRow(3, '.up-btn'));
    await page.click(inRow(2, '.up-btn'));
    await page.checkEqual('the up button', await getRows(page), ['New Songs 50', 'Etudes 10', 'Scales 5']);
    await page.checkEqual('the right ones are disabled again', await getDisabled(), 'x-----' + '-x-');
    await page.checkEqual('the focus stays in the row', await page.run(() =>
        document.activeElement.closest('.activity-row') === document.querySelector('.activity-row')), true);
    await page.click(inRow(2, '.delete-btn'));
    await page.checkEqual('the total is updated', await page.text('#routineTotal'), 'Total: 55 min');

    await page.click('#cancelRoutineBtn');
    await page.checkEqual('Cancel changes nothing', await getSaved(page), [SHORT, LONG]);

    await page.click(editButton(1));
    await page.type('#routineName', 'Quick');
    await page.click(inRow(3, '.delete-btn'));
    await page.click(inRow(2, '.up-btn'));
    await page.openTab('Review');
    await page.openTab('Practice');
    await page.checkEqual('the form is still open after looking at Review', await getRows(page), ['Etudes 10', 'Scales 5']);
    for (const minutes of ['', '0', '601', '2.5']) {
        await page.type(inRow(1, '.activity-minutes'), minutes);
        await page.click('#saveRoutineBtn');
        await page.checkEqual(`"${minutes}" minutes isn't accepted`, await page.isShown('#routineEditor'), true);
    }
    await page.type(inRow(1, '.activity-minutes'), '600');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('Save replaces it', await getSaved(page),
        [{ id: 'a', name: 'Quick', activities: [{ name: 'Etudes', minutes: 600 }, { name: 'Scales', minutes: 5 }] }, LONG]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('notes for the activities', async t => {
    const page = await openBrowser(t);
    const withNote = { ...SHORT, activities: [{ ...SHORT.activities[0], notes: 'G major\nSlowly' }, ...SHORT.activities.slice(1)] };
    const getNotes = () => page.run(() => [...document.querySelectorAll('.activity-notes')].map(input => input.checkVisibility() ? input.value : null));
    await openWithRoutines(page, SHORT);
    await page.click(editButton(1));
    await page.checkEqual('there are only links at first', [await getNotes(), await page.isShown(inRow(1, '.add-note-btn'))], [[null, null, null], true]);
    await page.click(inRow(1, '.add-note-btn'));
    await page.checkEqual('clicking one shows a text box with the focus', [await getNotes(), await page.isShown(inRow(1, '.add-note-btn')),
        await page.run(() => document.activeElement.className)], [['', null, null], false, 'activity-notes']);
    await page.type(inRow(1, '.activity-notes'), ' G major\nSlowly ');
    await page.click(inRow(2, '.add-note-btn'));
    await page.click('#saveRoutineBtn');
    await page.checkEqual('it is saved, but not an empty one', await getSaved(page), [withNote]);
    await page.reload();
    await page.click(editButton(1));
    await page.checkEqual('it is there when editing again', await getNotes(), ['G major\nSlowly', null, null]);
    await page.click(inRow(1, '.down-btn'));
    await page.checkEqual('it moves with the activity', await getNotes(), [null, 'G major\nSlowly', null]);
    await page.click('#cancelRoutineBtn');

    await page.click('#newRoutineBtn');
    await page.type('#routineName', 'Copy');
    await page.choose('#startFrom', 'a');
    await page.checkEqual('it is copied to a new routine', await getNotes(), ['G major\nSlowly', null, null]);
    await page.choose('#startFrom', '');
    await page.checkEqual('without a question if nothing was changed', page.dialogs, []);
    await page.choose('#startFrom', 'a');
    await page.type(inRow(1, '.activity-notes'), 'D major');
    await page.choose('#startFrom', '');
    await page.checkEqual('but with one if the note was', page.dialogs, ['Replace the activities you have entered?']);
    await page.click(inRow(1, '.add-note-btn'));
    await page.type(inRow(1, '.activity-notes'), 'No name');
    await page.click('#addActivityBtn');
    await page.type(inRow(2, '.activity-name'), 'Trills');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('a note without a name isn\'t lost', [await page.isShown('#routineEditor'), await page.run(() =>
        document.activeElement === document.querySelector('.activity-name:required'))], [true, true]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('deleting a routine', async t => {
    const page = await openBrowser(t);
    await openWithRoutines(page, SHORT, LONG);
    await page.click(editButton(1));
    page.acceptDialogs = false;
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('not if the user cancels', [await getSaved(page), await page.isShown('#routineEditor')], [[SHORT, LONG], true]);
    page.acceptDialogs = true;
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('only that one is deleted', [await getSaved(page), await page.isShown('#routinesView')], [[LONG], true]);
});

test('suggestions that were deleted', async t => {
    const page = await openBrowser(t);
    await page.openWith({ routines: JSON.stringify({ routines: [SHORT] }), activitySuggestions: '{"activitySuggestions":[{"name":"Etudes"}]}' });
    await page.click(editButton(1));
    await page.type('#routineName', 'Other name');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('they don\'t come back when saving a routine that uses them', await getSuggestions(page), ['Etudes']);
});

test('renaming an activity', async t => {
    const page = await openBrowser(t);
    const renameFirstSuggestion = async name => {
        await page.click('#settingsBtn');
        await page.type('#suggestionList li:nth-child(1) input', name);
        await page.pressEnter();
        await page.click('#closeSettingsBtn');
    };
    const getNames = async () => (await getSaved(page)).map(({ activities }) => activities.map(({ name }) => name).join());
    const open = () => page.openWith({
        routines: JSON.stringify({ routines: [SHORT, LONG] }),
        activitySuggestions: '{"activitySuggestions":[{"name":"Scales"},{"name":"Etudes"},{"name":"Trills"}]}'
    });

    await open();
    page.acceptDialogs = false;
    await renameFirstSuggestion('Major scales');
    await page.checkEqual('asks first', page.dialogs, ['Also rename "Scales" to "Major scales" in 2 routines?']);
    await page.checkEqual('Cancel only renames the suggestion', [await getNames(), await getSuggestions(page)],
        [['Scales,Etudes,New Songs', 'scales'], ['Major scales', 'Etudes', 'Trills']]);

    await open();
    page.acceptDialogs = true;
    await page.click(editButton(1));
    await renameFirstSuggestion('Major scales');
    await page.checkEqual('OK renames it in all routines', await getNames(), ['Major scales,Etudes,New Songs', 'Major scales']);
    await page.checkEqual('and in the one being edited', await getRows(page), ['Major scales 5', 'Etudes 10', 'New Songs 50']);
    await page.click('#cancelRoutineBtn');
    await page.checkEqual('the list shows it', (await getList(page))[1], 'Long 20 min Major scales 20');

    await open();
    await renameFirstSuggestion('etudes');
    await page.checkEqual('it also works when merging two suggestions', [await getNames(), await getSuggestions(page)],
        [['etudes,Etudes,New Songs', 'etudes'], ['Etudes', 'Trills']]);

    await openWithRoutines(page, LONG);
    page.dialogs.length = 0;
    await renameFirstSuggestion('Stretching');
    await page.checkEqual('there is no question if no routine uses it', page.dialogs, []);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('saved data', async t => {
    const page = await openBrowser(t);
    const withActivity = activity => JSON.stringify({ routines: [{ ...SHORT, activities: [activity] }] });
    for (const unrecognized of ['{}', JSON.stringify([SHORT]), '{"routines":[null]}', '{"routines":[{"id":"a","name":"No activities"}]}', withActivity({ name: 5, minutes: 5 }),
        withActivity({ name: 'Scales', minutes: '5' }), withActivity({ name: 'Scales', minutes: -5 })]) {
        await page.openWith({ routines: unrecognized });
        await page.checkEqual(`the sample is used instead of ${unrecognized}, which is kept`, [
            (await getList(page)).length, await page.text('.routine-name'),
            await page.run(() => localStorage.getItem('practiceLog.routines.unrecognized'))
        ], [1, 'Daily Practice', unrecognized]);
    }

    const html = '<img src=x onerror="window.isHacked = true">';
    await openWithRoutines(page, { id: html, name: html, activities: [{ name: html, minutes: 5 }] });
    await page.click(editButton(1));
    await page.checkEqual('HTML in names is shown as text', await page.run(() =>
        [document.querySelectorAll('main img').length, window.isHacked ?? false]), [0, false]);
});

test('using two browser tabs', async t => {
    const page = await openBrowser(t);
    await openWithRoutines(page, SHORT);
    await page.click(editButton(1));
    await page.saveInOtherTab('routines', { routines: [SHORT, LONG], other: 5 });
    await page.saveInOtherTab('activitySuggestions', { activitySuggestions: [{ name: 'Trills' }] });
    await page.type('#routineName', 'Quick');
    await page.type(inRow(1, '.activity-name'), 'Bowing');
    await page.click('#saveRoutineBtn');
    await page.checkEqual('a routine added there is kept', (await getSaved(page)).map(({ name }) => name), ['Quick', 'Long']);
    await page.checkEqual('with anything else saved next to the routines', await page.run(() => JSON.parse(localStorage.getItem('practiceLog.routines')).other), 5);
    await page.checkEqual('and so are the suggestions', await getSuggestions(page), ['Trills', 'Bowing']);
});

test('the buttons below the routines', async t => {
    const page = await openBrowser(t);
    for (const [width, expected] of [[360, 'New routine / Start without a routine, Log an earlier session'], [393, 'New routine / Start without a routine, Log an earlier session'],
        [900, 'New routine, Start without a routine, Log an earlier session']]) {
        await page.setSize(width, 700);
        await openWithRoutines(page, SHORT);
        const lines = await page.run(() => [...Map.groupBy(document.querySelectorAll('.start-buttons button'), button => button.getBoundingClientRect().top).values()]
            .map(buttons => buttons.map(({ textContent }) => textContent).join(', ')).join(' / '));
        await page.checkEqual(`the lines on a screen of ${width} pixels`, lines, expected);
    }
});

test('routines on a phone', async t => {
    const page = await openBrowser(t);
    const long = 'Averyveryveryveryverylongnamewithoutanyspacesinitatallreally';
    for (const width of [320, 393]) {
        await page.setSize(width, 700);
        await openWithRoutines(page, SHORT, { id: 'c', name: long, activities: [{ name: long, minutes: 600 }] });
        const getOverflow = () => page.run(() => document.documentElement.scrollWidth - innerWidth);
        await page.check(`the list fits on a screen of ${width} pixels`, await getOverflow() <= 0);
        await page.click(editButton(1));
        await page.check('and so does the form', await getOverflow() <= 0);
        await page.click('#cancelRoutineBtn');
        await page.click('#newRoutineBtn');
        await page.check('and the one for a new routine', await getOverflow() <= 0);
    }

    await page.setSize(360, 700);
    await page.openWith();
    await page.click(editButton(1));
    await page.checkEqual('the names in the sample routine aren\'t cut off', await page.run(() =>
        [...document.querySelectorAll('.activity-row input')].filter(input => input.scrollWidth > input.clientWidth).map(({ value }) => value)), []);
});
