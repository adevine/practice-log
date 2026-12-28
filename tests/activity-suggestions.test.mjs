// The list of activity suggestions in the settings, and how it's saved

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const DEFAULTS = ['Warm-up', 'Scales', 'Etudes', 'New Songs', 'Review Songs', 'Ear Training', 'Sight Reading'];

const nameBox = number => `#suggestionList li:nth-child(${number}) input`;
const deleteButton = number => `#suggestionList li:nth-child(${number}) button`;

// How a list of names is saved
const toSaved = names => ({ activitySuggestions: names.map(name => ({ name })) });

// Opens the page with the given names as suggestions, or none saved yet, and then the settings
async function openSettingsWith(page, suggestions) {
    await page.openWith(suggestions ? { activitySuggestions: JSON.stringify(toSaved(suggestions)) } : {});
    await page.click('#settingsBtn');
}

const getShown = page => page.run(() => [...document.querySelectorAll('#suggestionList input')].map(({ value }) => value));
// What is saved, without when the suggestions were added or renamed, as that has its own test
const getSaved = page => page.run(() => {
    const saved = JSON.parse(localStorage.getItem('practiceLog.activitySuggestions'));
    return { ...saved, activitySuggestions: saved.activitySuggestions.map(({ changedAt, ...suggestion }) => suggestion) };
});

// Checks both what is shown and what is saved
async function checkSuggestions(page, name, expected) {
    await page.checkEqual(name, { shown: await getShown(page), saved: await getSaved(page) }, { shown: expected, saved: toSaved(expected) });
}

test('the default suggestions', async t => {
    const page = await openBrowser(t);
    await openSettingsWith(page);
    await page.checkEqual('they are shown the first time', await getShown(page), DEFAULTS);
    await page.checkEqual('no text box has the focus, as that would open the keyboard on phones',
        await page.run(() => document.activeElement.tagName), 'H2');
    await page.click(deleteButton(1));
    await page.reload();
    await page.click('#settingsBtn');
    await checkSuggestions(page, 'a deleted one doesn\'t come back', DEFAULTS.slice(1));
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('adding suggestions', async t => {
    const page = await openBrowser(t);
    await openSettingsWith(page, ['Scales']);
    await page.type('#newSuggestion', '  Shifting   exercises ');
    await page.click('#addSuggestionBtn');
    await checkSuggestions(page, 'the Add button adds one, without extra spaces', ['Scales', 'Shifting exercises']);
    await page.type('#newSuggestion', 'Vibrato');
    await page.pressEnter();
    await checkSuggestions(page, 'Enter does too', ['Scales', 'Shifting exercises', 'Vibrato']);
    await page.checkEqual('the text box is empty again', await page.run(() => document.getElementById('newSuggestion').value), '');
    await page.type('#newSuggestion', 'scales');
    await page.pressEnter();
    await page.type('#newSuggestion', '   ');
    await page.pressEnter();
    await checkSuggestions(page, 'existing and blank names aren\'t added', ['Scales', 'Shifting exercises', 'Vibrato']);

    await page.type('#newSuggestion', 'Bowing');
    await page.click('#closeSettingsBtn');
    await page.checkEqual('Done closes the settings', await page.isShown('#settingsDialog'), false);
    await page.checkEqual('and adds what was typed', await getSaved(page), toSaved(['Scales', 'Shifting exercises', 'Vibrato', 'Bowing']));

    await page.run(() => addActivitySuggestion('<img src=x onerror="window.isHacked = true">'));
    await page.click('#settingsBtn');
    await page.checkEqual('HTML in a name is shown as text', await page.run(() =>
        [document.querySelectorAll('#settingsDialog img').length, window.isHacked ?? false]), [0, false]);
});

test('renaming suggestions', async t => {
    const page = await openBrowser(t);
    await openSettingsWith(page, ['Scales', 'Etude', 'Etudes']);
    await page.type(nameBox(1), 'Major scales');
    await page.pressEnter();
    await checkSuggestions(page, 'Enter saves the new name', ['Major scales', 'Etude', 'Etudes']);
    await page.type(nameBox(1), 'major scales');
    await page.click('#settingsHeading');
    await checkSuggestions(page, 'clicking elsewhere too, also if only the case changed', ['major scales', 'Etude', 'Etudes']);
    await page.type(nameBox(1), ' ');
    await page.pressEnter();
    await checkSuggestions(page, 'a blank name is ignored', ['major scales', 'Etude', 'Etudes']);
    await page.type(nameBox(2), 'etudes');
    await page.pressEnter();
    await checkSuggestions(page, 'using the name of another one merges them', ['major scales', 'Etudes']);
    await page.type(nameBox(1), 'Arpeggios');
    await page.click(deleteButton(2));
    await checkSuggestions(page, 'a delete button works right after typing', ['Arpeggios']);
    await page.type(nameBox(1), 'Trills');
    await page.click('#closeSettingsBtn');
    await page.checkEqual('and so does Done', [await page.isShown('#settingsDialog'), await getSaved(page)], [false, toSaved(['Trills'])]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('deleting suggestions', async t => {
    const page = await openBrowser(t);
    await openSettingsWith(page, ['Scales', 'Etudes']);
    await page.click(deleteButton(1));
    await checkSuggestions(page, 'only that one is deleted', ['Etudes']);
    await page.click(deleteButton(1));
    await page.reload();
    await page.click('#settingsBtn');
    await checkSuggestions(page, 'the list can be empty', []);
});

test('saved data', async t => {
    const page = await openBrowser(t);
    for (const unrecognized of ['not JSON', 'null', '{"some":"thing"}', '[{"name":"Scales"}]', '{"activitySuggestions":["Scales"]}',
        '{"activitySuggestions":[{"name":"Scales"},null]}', '{"activitySuggestions":[{"name":"  "}]}',
        '{"activitySuggestions":[{"name":"Scales","changedAt":"now"}]}']) {
        await page.openWith({ activitySuggestions: unrecognized });
        await page.click('#settingsBtn');
        await page.checkEqual(`the defaults are used instead of ${unrecognized}`, await getShown(page), DEFAULTS);
        await page.click(deleteButton(1));
        await page.checkEqual('but it is kept', await page.run(() => localStorage.getItem('practiceLog.activitySuggestions.unrecognized')), unrecognized);
    }

    await page.goTo('/blank');
    const otherApps = { activitySuggestions: 'something', songLists: '[]', 'violinTuner.key': '1' };
    await page.run(data => {
        localStorage.clear();
        Object.entries(data).forEach(([name, value]) => localStorage.setItem(name, value));
    }, otherApps);
    await page.reload();
    await page.click('#settingsBtn');
    await page.click(deleteButton(1));
    const { 'practiceLog.activitySuggestions': ours, 'practiceLog.deleted': deleted, ...others } = await page.run(() => ({ ...localStorage }));
    await page.checkEqual('ours is saved', JSON.parse(ours), toSaved(DEFAULTS.slice(1)));
    await page.checkEqual('the data of the other apps isn\'t changed', others, otherApps);
});

test('attributes saved by a newer version of the page', async t => {
    const page = await openBrowser(t);
    await page.openWith({ activitySuggestions: '{"activitySuggestions":[{"name":"Scales","color":"red"},{"name":"Etudes"}],"other":5}' });
    await page.click('#settingsBtn');
    await page.type(nameBox(1), 'Major scales');
    await page.click(deleteButton(2));
    await page.checkEqual('they are kept', await getSaved(page), { activitySuggestions: [{ name: 'Major scales', color: 'red' }], other: 5 });
});

test('the settings on a small phone', async t => {
    const page = await openBrowser(t);
    await page.setSize(320, 568);
    await openSettingsWith(page, [...DEFAULTS, 'A very long name for an activity that does not fit in its text box']);
    const { overflow, height } = await page.run(() => {
        const dialog = document.getElementById('settingsDialog');
        return { overflow: dialog.scrollWidth - dialog.clientWidth, height: dialog.offsetHeight };
    });
    await page.check('nothing is wider than the dialog', overflow <= 0, overflow);
    await page.check('the dialog fits on the screen', height <= 568, height);
    await page.click('#closeSettingsBtn');
    await page.checkEqual('Done can be reached by scrolling', await page.isShown('#settingsDialog'), false);
});
