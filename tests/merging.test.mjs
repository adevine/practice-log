// Remembering what was deleted and when something was changed, and merging what is in two browsers with that

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

const NOW = '2025-03-07T14:00'; // in the time zone of this computer
// The times in these tests, in the order of their numbers. All of them are before NOW.
const time = number => `2025-03-0${number}T08:00:00.000Z`;
const FUTURE = '2025-04-01T08:00:00.000Z';

const createRoutine = (id, name, changedAt) => ({ id, name, changedAt, activities: [{ name: 'Scales', minutes: 10 }] });
const createSession = (id, notes, changedAt) => ({
    id, start: '2025-03-04T16:30:00.000Z', end: '2025-03-04T17:00:00.000Z', changedAt, routine: null, notes,
    activities: [{ name: 'Scales', plannedMinutes: 0, seconds: 600, notes: '' }]
});
const createSuggestion = (name, changedAt) => ({ name, changedAt });
const createDeleted = (list, id, deletedAt) => ({ list, id, deletedAt });
const createFile = lists => JSON.stringify({ app: 'practiceLog', version: 1, activitySuggestions: [], routines: [], sessions: [], ...lists });

async function open(page, savedLists = {}) {
    await page.setNow(NOW);
    await page.openWith(Object.fromEntries(Object.entries(savedLists).map(([name, list]) => [name, JSON.stringify({ [name]: list })])));
    page.dialogs.length = 0;
}

const getSaved = (page, listName) => page.run(listName => JSON.parse(localStorage.getItem('practiceLog.' + listName))?.[listName] ?? [], listName);

// What is remembered as deleted, e.g. "routines a", with "now" if that was in the last minute, or else the time
const getDeleted = async page => (await page.run(() => loadDeletionsFromLocalStorage().map(item => ({ ...item, isNow: Math.abs(Date.now() - Date.parse(item.deletedAt)) < 60000 }))))
    .map(({ list, id, deletedAt, isNow }) => `${list} ${id} ${isNow ? 'now' : deletedAt}`);

// Merges two versions as a sync will do it, and returns the names, or the notes of sessions, e.g. { routines: ['Morning'] }. The
// result must be the same if the other browser does it.
async function merge(page, name, first, second, expected) {
    const empty = { activitySuggestions: [], routines: [], sessions: [], deleted: [] };
    const [result, reverse] = await page.run((first, second) => {
        const summarize = ({ activitySuggestions, routines, sessions, deleted }) => ({
            activitySuggestions: activitySuggestions.map(({ name }) => name).sort(),
            routines: routines.map(({ name }) => name).sort(),
            sessions: sessions.map(({ notes }) => notes).sort(),
            deleted: deleted.map(({ list, id, deletedAt }) => `${list} ${id} ${deletedAt}`).sort()
        });
        return [summarize(mergePracticeData(first, second)), summarize(mergePracticeData(second, first))];
    }, { ...empty, ...first }, { ...empty, ...second });
    const { deleted, ...lists } = result;
    await page.checkEqual(name, Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length > 0)), expected);
    await page.checkEqual(`${name}: the same in the other browser`, reverse, result);
}

test('remembering what was deleted', async t => {
    const page = await openBrowser(t);
    await open(page, {
        activitySuggestions: ['Scales', 'Etude', 'Etudes', 'Songs'].map(name => createSuggestion(name)),
        routines: [createRoutine('a', 'Morning'), createRoutine('b', 'Evening')], sessions: [createSession('1', ''), createSession('2', '')]
    });
    await page.run(() => openRoutineEditor(routines[0]));
    page.acceptDialogs = false;
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('nothing if the user clicks Cancel', await getDeleted(page), []);
    page.acceptDialogs = true;
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('a routine', await getDeleted(page), ['routines a now']);
    await page.openTab('Review');
    await page.run(() => openSessionForm(finishedSessions[1]));
    await page.click('#deleteSessionBtn');
    await page.checkEqual('a session', await getDeleted(page), ['routines a now', 'sessions 2 now']);

    await page.click('#settingsBtn');
    await page.click('#suggestionList li:nth-child(1) button');
    await page.type('#suggestionList li:nth-child(1) input', 'etudes'); // it was "Etude"
    await page.pressEnter();
    await page.type('#suggestionList li:nth-child(2) input', 'SONGS');
    await page.pressEnter();
    await page.checkEqual('a suggestion, also if it became the same as another one, but not if only the case changed', (await getDeleted(page)).slice(2),
        ['activitySuggestions scales now', 'activitySuggestions etude now']);
    await page.type('#suggestionList li:nth-child(2) input', 'New Songs');
    await page.pressEnter();
    await page.checkEqual('the old name after renaming one', (await getDeleted(page)).slice(4), ['activitySuggestions songs now']);
    await page.reload();
    await page.checkEqual('it\'s still there after reloading', (await getDeleted(page)).length, 5);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when suggestions were changed', async t => {
    const page = await openBrowser(t);
    await open(page, { activitySuggestions: [createSuggestion('Scales'), createSuggestion('Etudes'), createSuggestion('Songs', FUTURE)],
        deleted: [createDeleted('activitySuggestions', 'trills', FUTURE)] });
    await page.click('#settingsBtn');
    await page.type('#suggestionList li:nth-child(1) input', 'Major scales');
    await page.pressEnter();
    await page.type('#suggestionList li:nth-child(2) input', '  Etudes ');
    await page.pressEnter();
    await page.type('#suggestionList li:nth-child(3) input', 'songs');
    await page.pressEnter();
    await page.type('#newSuggestion', 'Vibrato');
    await page.pressEnter();
    await page.type('#newSuggestion', 'Trills');
    await page.pressEnter();
    const saved = await page.run(future => JSON.parse(localStorage.getItem('practiceLog.activitySuggestions')).activitySuggestions.map(({ name, changedAt }) =>
        [name, !changedAt ? 'never' : changedAt > future ? 'after that' : Math.abs(Date.now() - Date.parse(changedAt)) < 60000 ? 'now' : changedAt]), FUTURE);
    await page.checkEqual('when they were added or renamed, but later than the last change if another clock was ahead', saved,
        [['Major scales', 'now'], ['Etudes', 'never'], ['songs', 'after that'], ['Vibrato', 'now'], ['Trills', 'after that']]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when another clock was ahead', async t => {
    const page = await openBrowser(t);
    const latest = new Date(8.64e15).toISOString(); // JavaScript has no later date
    await open(page, { routines: [createRoutine('a', 'Morning', FUTURE), createRoutine('b', 'Evening', latest)], sessions: [createSession('1', '', FUTURE)] });
    await page.run(() => openRoutineEditor(routines[0]));
    await page.type('#routineName', 'Changed');
    await page.click('#saveRoutineBtn');
    await page.check('a change is later than the one before', (await getSaved(page, 'routines'))[0].changedAt > FUTURE);
    for (let i = 0; i < 2; i++) {
        await page.run(() => openRoutineEditor(routines[0]));
        await page.click('#deleteRoutineBtn');
    }
    await page.openTab('Review');
    await page.run(() => openSessionForm(finishedSessions[0]));
    await page.click('#deleteSessionBtn');
    const deleted = await getSaved(page, 'deleted');
    await page.check('and so is deleting something', deleted[0].deletedAt > FUTURE && deleted[2].deletedAt > FUTURE, deleted);
    await page.checkEqual('the latest possible date is no problem', deleted[1].deletedAt, latest);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('merging two browsers', async t => {
    const page = await openBrowser(t);
    await open(page);
    await merge(page, 'what is only in one of them is kept',
        { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')], activitySuggestions: [createSuggestion('Scales')] },
        { routines: [createRoutine('b', 'Evening')], sessions: [createSession('2', 'two')], activitySuggestions: [createSuggestion('Etudes'), createSuggestion('scales', time(1))] },
        { activitySuggestions: ['Etudes', 'scales'], routines: ['Evening', 'Morning'], sessions: ['one', 'two'] });
    await merge(page, 'the last change counts',
        { routines: [createRoutine('a', 'Old', time(1))], sessions: [createSession('1', 'new', time(3)), createSession('2', 'never changed')] },
        { routines: [createRoutine('a', 'New', time(2))], sessions: [createSession('1', 'old', time(2)), createSession('2', 'changed', time(1))] },
        { routines: ['New'], sessions: ['changed', 'new'] });
    await merge(page, 'what was deleted in one of them is deleted',
        { deleted: [createDeleted('routines', 'a', time(3)), createDeleted('sessions', '1', time(3)), createDeleted('activitySuggestions', 'scales', time(3))] },
        { routines: [createRoutine('a', 'Morning', time(2)), createRoutine('b', 'Evening')], sessions: [createSession('1', 'one'), createSession('2', 'two')],
            activitySuggestions: [createSuggestion('Scales'), createSuggestion('Etudes')] },
        { activitySuggestions: ['Etudes'], routines: ['Evening'], sessions: ['two'] });
    await merge(page, 'but not if it was changed after that',
        { deleted: [createDeleted('routines', 'a', time(3)), createDeleted('sessions', '1', time(3)), createDeleted('activitySuggestions', 'scales', time(3))] },
        { routines: [createRoutine('a', 'Morning', time(4))], sessions: [createSession('1', 'one', time(4))], activitySuggestions: [createSuggestion('Scales', time(4))] },
        { activitySuggestions: ['Scales'], routines: ['Morning'], sessions: ['one'] });
    await merge(page, 'deleted and added again, while the other one still has it from before',
        { activitySuggestions: [createSuggestion('Scales', time(4))], deleted: [createDeleted('activitySuggestions', 'scales', time(3))] },
        { activitySuggestions: [createSuggestion('Scales', time(2))] },
        { activitySuggestions: ['Scales'] });
    await merge(page, 'deleted in both, but changed in between',
        { routines: [createRoutine('a', 'Morning', time(3))], deleted: [createDeleted('routines', 'a', time(2))] },
        { deleted: [createDeleted('routines', 'a', time(4))] }, {});
    await merge(page, 'the same id in another list is something else',
        { deleted: [createDeleted('routines', 'x', time(4))] }, { sessions: [createSession('x', 'one')] }, { sessions: ['one'] });
    await merge(page, 'something deleted from a list that only a newer version knows',
        { deleted: [createDeleted('goals', 'x', time(4))] }, { deleted: [createDeleted('goals', '__proto__', time(4))] }, {});

    const result = await page.run((current, other) => {
        const { added, updated, removed, deleted } = mergePracticeData(current, other);
        const getIds = lists => lists.sessions.map(({ id }) => id).join();
        return { added: getIds(added), updated: getIds(updated), removed: getIds(removed), deleted: deleted.length };
    }, { activitySuggestions: [], routines: [], sessions: ['1', '2', '3'].map(id => createSession(id, '')), deleted: [] },
    { activitySuggestions: [], routines: [], sessions: [createSession('2', 'x', time(1)), createSession('3', ''), createSession('4', '')], deleted: [createDeleted('sessions', '1', time(1))] });
    await page.checkEqual('it says what is different from this browser', result, { added: '4', updated: '2', removed: '1', deleted: 1 });
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

// Everything that can happen to one item: each browser has it or not, changed never or at one of three times, and remembers
// deleting it never or at one of these times. Some of these can't really happen, but must not do any harm either.
test('every combination of changes and deletions', async t => {
    const page = await openBrowser(t);
    await open(page, { activitySuggestions: [], routines: [] });
    const results = await page.run(() => {
        const TIMES = [undefined, '2025-03-01T08:00:00.000Z', '2025-03-02T08:00:00.000Z', '2025-03-03T08:00:00.000Z'];
        const createItem = {
            // the text says which version it is
            activitySuggestions: number => ({ name: ['scales', 'Scales', 'SCales', 'SCAles'][number], changedAt: TIMES[number] }),
            routines: number => ({ id: 'x', name: `Version ${number}`, changedAt: TIMES[number], activities: [] }),
            sessions: number => ({ id: 'x', start: TIMES[1], end: TIMES[1], changedAt: TIMES[number], routine: null, notes: `Version ${number}`, activities: [] })
        };
        const numbers = [0, 1, 2, 3];
        const states = [null, ...numbers].flatMap(changed => numbers.map(deleted => ({ changed, deleted })));
        const problems = [];
        const counts = {};
        for (const list of Object.keys(createItem)) {
            const id = list === 'activitySuggestions' ? 'scales' : 'x';
            const create = ({ changed, deleted }) => ({
                activitySuggestions: [], routines: [], sessions: [],
                [list]: changed === null ? [] : [createItem[list](changed)],
                deleted: deleted === 0 ? [] : [{ list, id, deletedAt: TIMES[deleted] }]
            });
            const toText = data => JSON.stringify([data[list], data.deleted]);
            const check = (name, actual, expected, ...from) => {
                counts[name] = (counts[name] ?? 0) + 1;
                if (actual !== expected) {
                    problems.push({ name, list, from, actual, expected });
                }
            };
            for (const a of states) {
                for (const b of states) {
                    // the rule, written as simply as possible: the last change counts, unless it was deleted at that time or later
                    const lastChange = Math.max(a.changed ?? -1, b.changed ?? -1);
                    const lastDeletion = Math.max(a.deleted, b.deleted);
                    const isKept = lastChange >= 0 && (lastDeletion === 0 || lastChange > lastDeletion);
                    const expected = toText(create({ changed: isKept ? lastChange : null, deleted: lastDeletion }));
                    const merged = mergePracticeData(create(a), create(b));
                    check('the last one counts', toText(merged), expected, a, b);
                    check('the other browser gets the same', toText(mergePracticeData(create(b), create(a))), expected, a, b);
                    check('merging again changes nothing', toText(mergePracticeData(merged, create(b))), expected, a, b);

                    // what is different from this browser, which decides what is saved
                    const before = a.changed;
                    const after = isKept ? lastChange : null;
                    const difference = before === after ? '' : before === null ? 'added' : after === null ? 'removed' : 'updated';
                    check('it says what is different', ['added', 'updated', 'removed'].filter(part => merged[part][list].length > 0).join(), difference, a, b);

                    for (const c of states) {
                        check('three browsers get the same in any order',
                            toText(mergePracticeData(mergePracticeData(create(a), create(b)), create(c))), toText(mergePracticeData(create(a), mergePracticeData(create(c), create(b)))), a, b, c);
                    }
                }
            }
        }
        return { problems: problems.slice(0, 5), counts };
    });
    for (const [name, count] of Object.entries(results.counts)) {
        await page.checkEqual(`${name} (${count} cases)`, results.problems.filter(problem => problem.name === name), []);
    }
    await page.checkEqual('all combinations were tested', results.counts, { 'the last one counts': 1200, 'the other browser gets the same': 1200,
        'merging again changes nothing': 1200, 'it says what is different': 1200, 'three browsers get the same in any order': 24000 });
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('merging what was renamed, and other special cases', async t => {
    const page = await openBrowser(t);
    await open(page);
    await merge(page, 'a suggestion that was renamed in one of them',
        { activitySuggestions: [createSuggestion('Studies', time(3))], deleted: [createDeleted('activitySuggestions', 'etudes', time(3))] },
        { activitySuggestions: [createSuggestion('Etudes', time(1))] }, { activitySuggestions: ['Studies'] });
    await merge(page, 'renamed to different names in both, so both are kept',
        { activitySuggestions: [createSuggestion('Studies', time(3))], deleted: [createDeleted('activitySuggestions', 'etudes', time(3))] },
        { activitySuggestions: [createSuggestion('Exercises', time(4))], deleted: [createDeleted('activitySuggestions', 'etudes', time(4))] },
        { activitySuggestions: ['Exercises', 'Studies'] });
    await merge(page, 'times in another time zone or form',
        { routines: [createRoutine('a', 'Later', '2025-03-05T09:00:00+01:00')] }, // 08:00 UTC
        { routines: [createRoutine('a', 'Earlier', '2025-03-05T08:30:00+02:00')] }, { routines: ['Later'] });
    await merge(page, 'routines with the same name are different ones',
        { routines: [createRoutine('a', 'Morning')], deleted: [createDeleted('routines', 'c', time(4))] },
        { routines: [createRoutine('b', 'Morning'), createRoutine('c', 'Morning')] }, { routines: ['Morning', 'Morning'] });
    await merge(page, 'a session stays when its routine is deleted',
        { deleted: [createDeleted('routines', 'a', time(4))] },
        { routines: [createRoutine('a', 'Morning')], sessions: [{ ...createSession('1', 'one'), routine: { id: 'a', name: 'Morning' } }] }, { sessions: ['one'] });

    const unknown = createDeleted('goals', 'x', time(4));
    await page.checkEqual('what a newer version of the page deleted is remembered too', await page.run(unknown => {
        const empty = { activitySuggestions: [], routines: [], sessions: [], deleted: [] };
        return [mergePracticeData(empty, { ...empty, deleted: [unknown] }).deleted, mergePracticeData({ ...empty, deleted: [unknown] }, empty).deleted];
    }, unknown), [[unknown], [unknown]]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('merging into a new browser', async t => {
    const page = await openBrowser(t);
    await open(page);
    const mergeNames = other => page.run(other => {
        const merged = mergePracticeData(getBrowserDataForMerging(finishedSessions), other);
        return [merged.routines.map(({ name }) => name).join(), merged.activitySuggestions.map(({ name }) => name).join()];
    }, { activitySuggestions: [], routines: [], sessions: [], deleted: [], ...other });
    const defaults = 'Warm-up,Scales,Etudes,New Songs,Review Songs,Ear Training,Sight Reading';
    await page.checkEqual('the sample routine and default suggestions stay if there is nothing else', await mergeNames({}), ['Daily Practice', defaults]);
    await page.checkEqual('otherwise they are replaced',
        await mergeNames({ routines: [createRoutine('a', 'Morning')], activitySuggestions: [createSuggestion('Trills')] }), ['Morning', 'Trills']);
    await page.checkEqual('also if the user changed the sample routine on the other device', (await mergeNames({ routines: [createRoutine('sample', 'Mine', time(1))] }))[0], 'Mine');
    await page.checkEqual('they don\'t come back if the user deleted them all', await mergeNames({ deleted: [createDeleted('routines', 'sample', time(1)),
        ...defaults.split(',').map(name => createDeleted('activitySuggestions', name.toLowerCase(), time(1)))] }), ['', '']);

    // the user already added a routine here, so the sample routine was saved with it
    await open(page, { routines: [createRoutine('sample', 'Daily Practice'), createRoutine('b', 'Own')] });
    const [routinesText] = await mergeNames({ routines: [createRoutine('a', 'Morning')], deleted: [createDeleted('routines', 'sample', time(1))] });
    await page.checkEqual('the sample routine is deleted if it was on the other device', routinesText, 'Own,Morning');
    await page.checkEqual('or updated if it was changed there', (await mergeNames({ routines: [createRoutine('sample', 'Mine', time(1))] }))[0], 'Mine,Own');
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('importing what was deleted', async t => {
    const page = await openBrowser(t);
    const lists = { activitySuggestions: [createSuggestion('Scales', time(1))], routines: [createRoutine('a', 'Morning', time(1))], sessions: [createSession('1', 'one')] };
    const deleted = [createDeleted('activitySuggestions', 'scales', time(5)), createDeleted('routines', 'a', time(5)), createDeleted('sessions', '1', time(5))];
    await open(page, { activitySuggestions: [], routines: [], deleted });
    await page.click('#backupBtn');
    await page.importFile(createFile(lists));
    await page.checkEqual('it comes back', page.dialogs, ['Import "practice-log.json"?\n\nAdd: 1 session (Mar 4), 1 routine, 1 activity suggestion\n\nNothing will be deleted.']);
    const getRemaining = () => page.run(() => {
        const merged = mergePracticeData({ activitySuggestions, routines, sessions: finishedSessions, deleted: loadDeletionsFromLocalStorage() }, { activitySuggestions: [], routines: [], sessions: [], deleted: loadDeletionsFromLocalStorage() });
        return [merged.activitySuggestions.length, merged.routines.length, merged.sessions.length];
    });
    await page.checkEqual('and the next sync doesn\'t delete it again', await getRemaining(), [1, 1, 1]);

    // the file is still older than what was changed since
    await page.run(() => openRoutineEditor(routines[0]));
    await page.type('#routineName', 'Changed');
    await page.click('#saveRoutineBtn');
    await page.click('#backupBtn');
    page.dialogs.length = 0;
    await page.importFile(createFile(lists));
    await page.checkEqual('importing it again changes nothing', [page.dialogs, (await getSaved(page, 'routines'))[0].name], [[], 'Changed']);

    // an import never deletes anything, whatever is remembered
    await open(page, { ...lists, deleted });
    await page.click('#backupBtn');
    await page.importFile(createFile({ sessions: [createSession('2', 'two')] }));
    await page.checkEqual('nothing else is deleted', [(await getSaved(page, 'routines')).length, (await getSaved(page, 'activitySuggestions')).length, (await page.getSavedSessions()).length], [1, 1, 2]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('what importing does with each item', async t => {
    const page = await openBrowser(t);
    // [name, in this browser, remembered as deleted here, in the file, expected version, expected time]
    const cases = [
        ['new', null, null, 2, 'file', time(2)],
        ['new, and never changed', null, null, 0, 'file', undefined],
        ['deleted later', null, 4, 2, 'file', 'now'],
        ['deleted later, and never changed', null, 4, 0, 'file', 'now'],
        ['deleted at the same time', null, 2, 2, 'file', 'now'],
        ['deleted earlier than it was changed in the file', null, 1, 2, 'file', time(2)],
        ['older here', 1, null, 2, 'file', time(2)],
        ['newer here', 3, null, 2, 'own', time(3)],
        ['changed at the same time', 2, null, 2, 'own', time(2)],
        ['never changed here', 0, null, 2, 'file', time(2)],
        ['never changed in the file', 2, null, 0, 'own', time(2)],
        ['never changed in both', 0, null, 0, 'own', undefined],
        ['deleted and brought back here, older in the file', 4, 3, 2, 'own', time(4)],
        ['deleted and brought back here, newer in the file', 4, 3, 5, 'file', time(5)],
        ['only here', 2, null, null, 'own', time(2)],
        ['only here, and remembered as deleted later', 2, 4, null, 'own', time(2)]
    ];
    const toTime = number => number ? time(number) : undefined;
    const pickItems = (index, create) => cases.map((row, i) => row[index] === null ? null : create(String(i), index === 1 ? 'own' : 'file', toTime(row[index]))).filter(Boolean);
    await open(page, {
        activitySuggestions: [], routines: pickItems(1, createRoutine), sessions: pickItems(1, createSession),
        deleted: cases.flatMap(([, , deleted], i) => deleted ? ['routines', 'sessions'].map(list => createDeleted(list, String(i), time(deleted))) : [])
    });
    await page.click('#backupBtn');
    await page.importFile(createFile({ routines: pickItems(3, createRoutine), sessions: pickItems(3, createSession) }));
    const now = await page.run(() => Date.now());
    const lists = { routine: await getSaved(page, 'routines'), session: await page.getSavedSessions() };
    for (const [listName, list] of Object.entries(lists)) {
        for (const [i, [name, , , , version, changedAt]] of cases.entries()) {
            const item = list.find(({ id }) => id === String(i));
            const isNow = Math.abs(now - Date.parse(item?.changedAt)) < 60000;
            await page.checkEqual(`a ${listName}: ${name}`, [item?.notes ?? item?.name, isNow ? 'now' : item?.changedAt], [version, changedAt]);
        }
        await page.checkEqual(`there is nothing else in the ${listName}s`, list.length, cases.length);
    }
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('deleting and bringing back the same thing several times', async t => {
    const page = await openBrowser(t);
    await open(page, { activitySuggestions: [], routines: [createRoutine('a', 'Morning', time(1))] });
    const file = createFile({ routines: [createRoutine('a', 'Morning', time(1))] });
    const old = { activitySuggestions: [createSuggestion('Trills', time(1))], routines: [createRoutine('a', 'Morning', time(1))], sessions: [], deleted: [] };
    // what a device would have that still has the old version, after merging what is saved here now
    const getOnOtherDevice = () => page.run(old => {
        const { routines: otherRoutines, activitySuggestions: otherSuggestions } = mergePracticeData(old, { activitySuggestions, routines, sessions: finishedSessions, deleted: loadDeletionsFromLocalStorage() });
        return [otherRoutines.length, otherSuggestions.length];
    }, old);
    for (const round of [1, 2, 3]) {
        await page.run(() => openRoutineEditor(routines[0]));
        await page.click('#deleteRoutineBtn');
        await page.click('#settingsBtn');
        await page.type('#newSuggestion', 'Trills');
        await page.pressEnter();
        await page.checkEqual(`${round}: the routine is deleted and the suggestion added, also on another device`, await getOnOtherDevice(), [0, 1]);
        await page.click('#suggestionList li:nth-child(1) button');
        await page.click('#closeSettingsBtn');
        await page.click('#backupBtn');
        await page.importFile(file);
        await page.checkEqual(`${round}: and the other way around`, await getOnOtherDevice(), [1, 0]);
    }
    await page.checkEqual('each is only remembered once', await getDeleted(page), ['routines a now', 'activitySuggestions trills now']);

    await page.click('#settingsBtn');
    await page.type('#newSuggestion', 'Etude');
    await page.pressEnter();
    for (const name of ['Etudes', 'Etude']) {
        await page.type('#suggestionList li:nth-child(1) input', name);
        await page.pressEnter();
    }
    await page.checkEqual('a suggestion that got its old name back is kept', await page.run(() =>
        mergePracticeData({ activitySuggestions, routines, sessions: finishedSessions, deleted: loadDeletionsFromLocalStorage() }, { activitySuggestions: [], routines: [], sessions: [], deleted: [] })
            .activitySuggestions.map(({ name }) => name)), ['Etude']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('saving something that was deleted in another browser tab', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: [createRoutine('a', 'Morning')], sessions: [createSession('1', 'one')] });
    const deleted = [createDeleted('routines', 'a', FUTURE), createDeleted('sessions', '1', FUTURE)];
    await page.run(() => openRoutineEditor(routines[0]));
    await page.saveInOtherTab('routines', { routines: [] });
    await page.saveInOtherTab('deleted', { deleted });
    await page.click('#saveRoutineBtn');
    await page.check('a routine counts as changed after that', (await getSaved(page, 'routines'))[0].changedAt > FUTURE);
    await page.openTab('Review');
    await page.run(() => openSessionForm(finishedSessions[0]));
    await page.saveInOtherTab('sessions', { sessions: [] });
    await page.click('#saveSessionBtn');
    await page.check('and so does a session', (await page.getSavedSessions())[0].changedAt > FUTURE);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('when something goes wrong', async t => {
    const page = await openBrowser(t);
    await open(page, { sessions: [createSession('1', 'one')] });
    await page.run(() => {
        window.realDelete = IDBObjectStore.prototype.delete;
        IDBObjectStore.prototype.delete = () => { throw new DOMException('Broken'); };
    });
    await page.openTab('Review');
    await page.run(() => openSessionForm(finishedSessions[0]));
    await page.click('#deleteSessionBtn');
    await page.checkEqual('a session that couldn\'t be deleted isn\'t remembered as deleted', [await getDeleted(page), (await page.getSavedSessions()).length], [[], 1]);

    for (const unrecognized of ['not JSON', '{"deleted":[{"list":"routines","id":"a"}]}', '{"deleted":[{"list":"routines","id":"a","deletedAt":"now"}]}']) {
        await page.openWith({ deleted: unrecognized });
        await page.run(() => openRoutineEditor(routines[0]));
        await page.click('#deleteRoutineBtn');
        await page.checkEqual(`${unrecognized} is kept under another name`, [await getDeleted(page), await page.run(() => localStorage.getItem('practiceLog.deleted.unrecognized'))],
            [['routines sample now'], unrecognized]);
    }

    await open(page);
    await page.run(() => {
        const realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === 'practiceLog.deleted') {
                throw new Error('full');
            }
            realSetItem.call(this, key, value);
        };
    });
    await page.run(() => openRoutineEditor(routines[0]));
    await page.click('#deleteRoutineBtn');
    await page.checkEqual('if only that doesn\'t fit in the storage, the routine is deleted, and the page says that something couldn\'t be saved',
        [(await getSaved(page, 'routines')).length, await page.isShown('#saveError')], [0, true]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});
