// The title bar with its buttons, and the tabs

import { test } from 'node:test';
import { openBrowser } from './helpers.mjs';

test('the tabs', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    const getState = async () => ({
        selected: await page.run(() => [...document.querySelectorAll('.tab-btn.selected, .tab-btn[aria-current="page"]')].map(button => button.textContent)),
        practice: await page.isShown('#practiceSection'),
        review: await page.isShown('#reviewSection')
    });
    await page.checkEqual('the page opens with Practice', await getState(), { selected: ['Practice'], practice: true, review: false });
    await page.openTab('Review');
    await page.checkEqual('Review can be opened', await getState(), { selected: ['Review'], practice: false, review: true });
    await page.openTab('Practice');
    await page.checkEqual('and Practice again', await getState(), { selected: ['Practice'], practice: true, review: false });
    await page.checkEqual('there are no errors in the page', page.errors, []);
});

test('the icon', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    // loads each image, and returns their sizes
    const sizes = await page.run(() => Promise.all([...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map(async ({ href }) => {
        const image = new Image();
        image.src = href;
        await image.decode();
        return `${image.naturalWidth}x${image.naturalHeight}`;
    })));
    await page.checkEqual('it is there for browser tabs and for iPhones', sizes, ['192x192', '180x180']);
});

test('the footer', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    const links = await page.run(() => [...document.querySelectorAll('footer a')].map(link => link.getAttribute('href')));
    await page.checkEqual('it has the privacy policy, which Google asks for, and the terms', links, ['/privacy-practicelog.html', '/tos-practicelog.html']);
    for (const tab of ['Practice', 'Review']) {
        await page.openTab(tab);
        await page.checkEqual(`and is shown below ${tab}`, await page.isShown('footer'), true);
    }
});

test('the instructions', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    await page.checkEqual('they are hidden at first', await page.isShown('#instructions'), false);
    await page.click('#helpBtn');
    await page.checkEqual('the ? button shows them', await page.isShown('#instructions'), true);
    // everything in quotes is the name of a button, except for e.g. "Did 10 min", which depends on the planned time
    const unknownNames = await page.run(() => {
        const templates = [...document.querySelectorAll('template')].map(({ content }) => content);
        const buttonNames = [document, ...templates].flatMap(root => [...root.querySelectorAll('button')]).map(({ textContent }) => textContent.trim());
        return [...document.getElementById('instructions').textContent.matchAll(/"([^"]+)"/g)].map(([, name]) => name)
            .filter(name => !buttonNames.includes(name) && !/^Did \d+ min$/.test(name));
    });
    await page.checkEqual('they use the names of the buttons', unknownNames, []);
    await page.click('#helpBtn');
    await page.checkEqual('and hides them again', await page.isShown('#instructions'), false);
});

test('the settings dialog', async t => {
    const page = await openBrowser(t);
    await page.openWith();
    await page.click('#settingsBtn');
    await page.checkEqual('the gear button opens it', await page.isShown('#settingsDialog'), true);
    await page.click('#settingsHeading');
    await page.checkEqual('clicking inside it doesn\'t close it', await page.isShown('#settingsDialog'), true);
    await page.click('#closeSettingsBtn');
    await page.checkEqual('Done closes it', await page.isShown('#settingsDialog'), false);

    await page.click('#settingsBtn');
    await page.pressMouse({ x: 5, y: 5 });
    await page.releaseMouse({ x: 5, y: 5 });
    await page.waitFor(() => !document.getElementById('settingsDialog').open);
    await page.check('clicking outside it does too', true);
});

test('the title bar on a phone', async t => {
    const page = await openBrowser(t);
    await page.setSize(320, 640);
    await page.openWith();
    const layout = await page.run(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        gapLeft: document.querySelector('h1').getBoundingClientRect().left - document.getElementById('backupBtn').getBoundingClientRect().right,
        gapRight: document.getElementById('settingsBtn').getBoundingClientRect().left - document.getElementById('helpBtn').getBoundingClientRect().right,
        headingLines: document.querySelector('h1').getClientRects().length && Math.round(document.querySelector('h1').offsetHeight / parseFloat(getComputedStyle(document.querySelector('h1')).fontSize))
    }));
    await page.check('nothing is wider than the screen', layout.overflow <= 0, layout);
    await page.check('the buttons and the heading don\'t touch each other', layout.gapLeft > 0 && layout.gapRight > 0, layout);
    await page.check('the heading is on one line', layout.headingLines === 1, layout);
});
