// The timers in a session, and the bell

import { test } from 'node:test';
import { openBrowser, sleep } from './helpers.mjs';

const ROUTINE = { id: 'a', name: 'Short', activities: [{ name: 'Scales', minutes: 5 }, { name: 'Etudes', minutes: 10 }, { name: 'Songs', minutes: 20 }] };

const createActivity = (name, plannedMinutes, seconds = 0, other = {}) => ({ name, plannedMinutes, seconds, notes: '', ...other });
const getAgo = seconds => new Date(Date.now() - seconds * 1000).toISOString();

const getSaved = page => page.run(() => JSON.parse(localStorage.getItem('practiceLog.currentSession')));
const getRowTime = (page, number) => page.text(`#sessionActivities > li:nth-child(${number}) .session-time`);
const getOpenName = page => page.text('.session-step .session-name');
const getTotal = async page => (await page.text('#sessionInfo')).split(' · ')[1];
const getBellCount = page => page.run(() => window.bellCount);

// whether a clock like "4:00" shows this time, or up to 3 seconds more, as the test itself takes some time too
const isAbout = (clock, seconds) => {
    const [minutes, rest] = clock.split(':').map(part => parseInt(part));
    const difference = minutes * 60 + rest - seconds;
    return difference >= 0 && difference <= 3;
};

// Opens the page, with a clock that can be changed by passTime(), and counting how often the bell rings
async function open(page, savedData) {
    await page.openWith(Object.fromEntries(Object.entries(savedData).map(([key, value]) => [key, JSON.stringify(value)])));
    await prepare(page);
}
const prepare = page => page.run(() => {
    const RealDate = Date;
    window.skippedTime = 0;
    window.Date = class extends RealDate {
        constructor(...args) {
            super(...(args.length ? args : [Date.now()]));
        }
        static now() {
            return RealDate.now() + skippedTime;
        }
    };
    window.bellCount = 0;
    bellSound.play = async () => bellCount++;
});
async function passTime(page, seconds) {
    await page.run(seconds => skippedTime += seconds * 1000, seconds);
    await sleep(600); // the page looks at the clock a few times per second
}

test('a timer', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: { routines: [ROUTINE] } });
    await page.click('#routineList .solid-btn');
    await page.click('.timer-btn');
    await page.type('.session-step textarea', 'Typing');
    await passTime(page, 240);
    await page.check('it counts', isAbout(await page.text('.step-time'), 240), await page.text('.step-time'));
    await page.checkEqual('so does the total', await getTotal(page), '4 min practiced');
    await page.checkEqual('the notes keep the focus', await page.run(() => document.activeElement.value), 'Typing');
    await page.checkEqual('the button says Pause', await page.text('.timer-btn'), 'Pause');

    await page.click('.timer-btn');
    await passTime(page, 1000);
    await page.check('it can be paused', isAbout(await page.text('.step-time'), 240), await page.text('.step-time'));
    await page.click('.timer-btn');
    await passTime(page, 30);
    await page.check('and resumed', isAbout(await page.text('.step-time'), 270), await page.text('.step-time'));

    await page.click('.edit-time-btn');
    await passTime(page, 1000);
    await page.checkEqual('Edit time stops it', [await page.run(() => document.querySelector('.session-step .activity-minutes').value),
        (await getSaved(page)).activities.some(({ timerStart }) => timerStart)], ['5', false]);
    await page.type('.session-step .activity-minutes', '3');
    await page.pressEnter();
    await passTime(page, 1000);
    await page.checkEqual('and it stays stopped', [await page.text('.step-time'), await page.text('.timer-btn')], ['3:00', 'Resume']);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the bell', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: { routines: [ROUTINE] } });
    await page.click('#routineList .solid-btn');
    await page.click('.timer-btn');
    await passTime(page, 290);
    await page.checkEqual('it doesn\'t ring too early', [await getBellCount(page), await page.run(() => document.querySelector('.step-clock').classList.contains('reached'))], [0, false]);
    await passTime(page, 10);
    await page.checkEqual('it rings when the planned time is reached', [await getBellCount(page), await page.run(() => document.querySelector('.step-clock').classList.contains('reached'))], [1, true]);
    await passTime(page, 60);
    await page.checkEqual('but only once', await getBellCount(page), 1);
    await page.check('and the timer keeps counting', isAbout(await page.text('.step-time'), 360), await page.text('.step-time'));
    await page.click('.timer-btn');
    await page.click('.timer-btn');
    await passTime(page, 60);
    await page.checkEqual('also not after a pause', await getBellCount(page), 1);
    await page.click('.done-btn');
    await passTime(page, 601);
    await page.checkEqual('it rings again for the next activity', await getBellCount(page), 2);
    await page.checkEqual('the real sound can be loaded', await page.run(() => fetch(bellSound.src).then(({ ok }) => ok)), true);
});

test('going on with the next activity', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: { routines: [ROUTINE] } });
    await page.click('#routineList .solid-btn');
    await page.click('.timer-btn');
    await passTime(page, 300);
    await page.click('.done-btn');
    await passTime(page, 60);
    await page.checkEqual('Done keeps the time', await getRowTime(page, 1), '5 min');
    await page.check('and the timer goes on for the next one', await getOpenName(page) === 'Etudes' && isAbout(await page.text('.step-time'), 60), await page.text('.step-time'));
    await page.click('.skip-btn');
    await passTime(page, 120);
    await page.check('also after Skip', await getOpenName(page) === 'Songs' && isAbout(await page.text('.step-time'), 120), await page.text('.step-time'));

    await page.click('#sessionActivities > li:nth-child(1) .session-row');
    await passTime(page, 60);
    await page.check('opening another activity doesn\'t stop it', isAbout(await getRowTime(page, 3), 180), await getRowTime(page, 3));
    await page.click('.done-btn');
    await page.checkEqual('Done goes back to the one that is running', await getOpenName(page), 'Songs');
    await page.click('#sessionActivities > li:nth-child(1) .session-row');
    await page.click('.timer-btn');
    await passTime(page, 60);
    await page.check('starting another timer stops it', isAbout(await page.text('.step-time'), 360) && isAbout(await getRowTime(page, 3), 180),
        [await page.text('.step-time'), await getRowTime(page, 3)]);

    await page.click('.done-btn');
    await page.click('.done-btn');
    await page.checkEqual('it stops after the last one', [(await getSaved(page)).activities.some(({ timerStart }) => timerStart), await page.isShown('#allDone')], [false, true]);
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('closing the page while a timer is running', async t => {
    const page = await openBrowser(t);
    const createSession = activities => ({ currentSession: { id: '1', start: getAgo(9000), notes: '', activities } });
    await open(page, createSession([createActivity('Scales', 5), createActivity('Etudes', 10, 60, { timerStart: getAgo(120) })]));
    await sleep(300);
    await page.check('it goes on when the page opens again', await getOpenName(page) === 'Etudes' && isAbout(await page.text('.step-time'), 180), await page.text('.step-time'));
    await passTime(page, 480);
    await page.checkEqual('and the bell still rings', await getBellCount(page), 1);

    await page.click('#finishSessionBtn');
    const [{ activities }] = await page.run(() => JSON.parse(localStorage.getItem('practiceLog.sessions')).sessions);
    await page.check('Finish includes the time of the running timer', activities[1].seconds >= 660 && activities[1].seconds <= 665, activities);
    await page.checkEqual('and saves nothing about the timer', activities.map(activity => Object.keys(activity).join()), Array(2).fill('name,plannedMinutes,seconds,notes'));

    await open(page, createSession([createActivity('Scales', 5, 0, { timerStart: getAgo(3 * 86400) })]));
    await page.checkEqual('a forgotten timer stops at 24 hours', await page.text('.step-time'), '1440:00');
    await sleep(600);
    await page.checkEqual('and doesn\'t ring the bell', await getBellCount(page), 0);
    await open(page, createSession([createActivity('Scales', 5, 60, { timerStart: getAgo(-3600) })]));
    await page.checkEqual('it\'s never below 0 if the computer\'s clock was changed', await page.text('.step-time'), '1:00');
});

test('keeping the screen on', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: { routines: [ROUTINE] } });
    const isScreenKeptOn = async () => {
        await sleep(200);
        return page.run(() => wakeLock !== null);
    };
    await page.click('#routineList .solid-btn');
    await page.checkEqual('not without a timer', await isScreenKeptOn(), false);
    await page.click('.timer-btn');
    await page.checkEqual('while a timer is running', await isScreenKeptOn(), true);
    await page.click('.done-btn');
    await page.checkEqual('also when it goes on with the next activity', await isScreenKeptOn(), true);
    await page.click('.timer-btn');
    await page.checkEqual('not when it\'s paused', await isScreenKeptOn(), false);
    await page.click('.timer-btn');
    await page.click('#discardSessionBtn');
    await page.checkEqual('not after the session', await isScreenKeptOn(), false);
});

test('a running timer in two browser tabs', async t => {
    const page = await openBrowser(t);
    await open(page, { routines: { routines: [ROUTINE] } });
    await page.click('#newRoutineBtn');
    await page.saveInOtherTab('currentSession', { id: '1', start: getAgo(60), notes: '', activities: [createActivity('Scales', 5, 0, { timerStart: getAgo(60) })] });
    await sleep(400);
    await page.checkEqual('it causes no errors while a routine is being edited', page.errors, []);
    await page.click('#cancelRoutineBtn');
    await page.check('and is shown after that', isAbout(await page.text('.step-time'), 60), await page.text('.step-time'));
});
