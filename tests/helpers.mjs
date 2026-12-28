// Shared code for the tests: opens the page in a hidden copy of Chrome, and clicks, types and looks around in it like a
// user would. It controls Chrome through its built-in DevTools protocol, so no test libraries are needed.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const REPO_FOLDER = path.join(import.meta.dirname, '..');

const CHROME_PATHS = [
    process.env.CHROME_PATH, // set this if Chrome isn't found
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
];

const CONTENT_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.png': 'image/png',
    '.wav': 'audio/wav',
    '.webmanifest': 'application/manifest+json'
};

// Runs in every page before its own script: reads and writes the finished sessions in the database without using the code that
// is tested, also if a test makes that fail
const TEST_DATABASE_SCRIPT = `{
    const { indexedDB } = window;
    const openDatabase = indexedDB.open.bind(indexedDB);
    const { put, clear, getAll } = IDBObjectStore.prototype;
    const useStore = (mode, action) => new Promise((resolve, reject) => {
        const openRequest = openDatabase('practiceLog', 1);
        openRequest.onupgradeneeded = () => openRequest.result.createObjectStore('sessions', { keyPath: 'id' });
        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
            const transaction = openRequest.result.transaction('sessions', mode);
            const request = action(transaction.objectStore('sessions'));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
            openRequest.result.close();
        };
    });
    window.testDatabase = {
        read: () => useStore('readonly', store => getAll.call(store)),
        replace: sessions => useStore('readwrite', store => {
            const request = clear.call(store);
            sessions.forEach(session => put.call(store, session));
            return request;
        })
    };
}`;

// How long Chrome may take to answer, in milliseconds. Very rarely it gets stuck when it starts, because of a problem in
// macOS, and the tests would otherwise wait forever.
const COMMAND_TIMEOUT = 20000;

export const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

// Serves the files in this repo, as GitHub Pages would. Also has an empty page at /blank, used to set up saved data
// before the real page opens.
export async function startWebServer() {
    const server = http.createServer((request, response) => {
        const urlPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
        if (urlPath === '/blank') {
            response.setHeader('Content-Type', 'text/html');
            response.end('<!DOCTYPE html>');
            return;
        }
        const filePath = path.join(REPO_FOLDER, urlPath === '/' ? 'index.html' : urlPath);
        if (!filePath.startsWith(REPO_FOLDER) || !fs.existsSync(filePath)) {
            response.statusCode = 404;
            response.end();
            return;
        }
        response.setHeader('Content-Type', CONTENT_TYPES[path.extname(filePath)] ?? 'application/octet-stream');
        response.end(fs.readFileSync(filePath));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://localhost:${server.address().port}`;
    return { url, stop: () => { server.closeAllConnections(); server.close(); } };
}

// Starts Chrome with a new, empty profile that is deleted afterwards, so your own Chrome isn't affected
async function startChrome() {
    const chromePath = CHROME_PATHS.find(chromePath => chromePath && fs.existsSync(chromePath));
    assert.ok(chromePath, 'Chrome was not found. Set the CHROME_PATH environment variable to where it is.');

    const profileFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-log-test-'));
    const chrome = spawn(chromePath, [
        '--headless=new',
        '--remote-debugging-port=0', // picks any free port
        '--no-first-run',
        // Use a pretend speaker. With --mute-audio instead, running the tests many times can leave the Mac's audio service
        // (coreaudiod) with hundreds of open sessions, which keep it very busy until it's restarted.
        '--disable-audio-output',
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost', // no access to the internet
        `--user-data-dir=${profileFolder}`,
        'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });

    // Chrome prints the address for controlling it when it's ready
    const host = await new Promise((resolve, reject) => {
        let output = '';
        chrome.stderr.on('data', data => {
            output += data;
            const match = output.match(/ws:\/\/([^/]+)\//);
            if (match) {
                resolve(match[1]);
            }
        });
        setTimeout(() => {
            reject(new Error(`Chrome did not start. Run the test again. ${output}`));
            if (!/ws:\/\//.test(output)) {
                chrome.kill('SIGKILL'); // otherwise the test would wait for it forever
            }
        }, 20000).unref();
    });

    const stop = async () => {
        const hasExited = new Promise(resolve => chrome.once('exit', resolve));
        chrome.kill();
        const forceExit = setTimeout(() => chrome.kill('SIGKILL'), 5000); // in case Chrome is stuck
        await hasExited;
        clearTimeout(forceExit);
        fs.rmSync(profileFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    };
    return { host, stop };
}

// Opens a browser for a test, and closes it when the test ends. Returns an object with everything a test needs to use
// the page and to check what it did. With a drive from startFakeDrive(), the page uses that and the fake Google.
export async function openBrowser(test, { drive = null } = {}) {
    const webServer = await startWebServer();
    test.after(webServer.stop);
    const chrome = await startChrome();
    test.after(chrome.stop);
    const downloadFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-log-test-'));
    test.after(() => fs.rmSync(downloadFolder, { recursive: true }));

    const tabs = await (await fetch(`http://${chrome.host}/json`, { signal: AbortSignal.timeout(COMMAND_TIMEOUT) })).json();
    const socket = new WebSocket(tabs.find(({ type }) => type === 'page').webSocketDebuggerUrl);
    await new Promise(resolve => socket.onopen = resolve);
    test.after(() => socket.close());

    let lastCommandId = 0;
    const waitingCommands = new Map();
    let onPageLoaded = null;
    let finishedDownloads = 0; // not read by a test yet
    let googleScript = null; // what is loaded instead of Google's script, or null if Google can't be reached

    // Sends a DevTools protocol command to Chrome, see https://chromedevtools.github.io/devtools-protocol/
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        lastCommandId++;
        const timer = setTimeout(() => reject(new Error(`Chrome is stuck (no answer to ${method}). Run the test again.`)), COMMAND_TIMEOUT);
        waitingCommands.set(lastCommandId, {
            resolve: result => { clearTimeout(timer); resolve(result); },
            reject: error => { clearTimeout(timer); reject(error); }
        });
        socket.send(JSON.stringify({ id: lastCommandId, method, params }));
    });

    const importFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-log-test-'));
    test.after(() => fs.rmSync(importFolder, { recursive: true }));

    const page = {
        errors: [], // every JavaScript error in the page so far
        dialogs: [],         // the text of every alert and confirm dialog shown so far
        acceptDialogs: true, // whether to click OK or Cancel in them

        // Runs a function inside the page and returns its result. It can use everything in index.html's script, but
        // nothing from the test, except for any arguments passed after it.
        async run(pageFunction, ...args) {
            const expression = `(${pageFunction})(...${JSON.stringify(args)})`;
            const { result, exceptionDetails } =
                await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (exceptionDetails) {
                throw new Error(`Error in page: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
            }
            return result.value;
        },

        // Waits until a function inside the page returns something true
        async waitFor(pageFunction, ...args) {
            for (let i = 0; i < 100; i++) {
                if (await page.run(pageFunction, ...args)) {
                    return;
                }
                await sleep(50);
            }
            throw new Error(`Waited 5 seconds in vain for: ${pageFunction} ${JSON.stringify(args)}`);
        },

        async goTo(urlPath) {
            const isLoaded = new Promise(resolve => onPageLoaded = resolve);
            await send('Page.navigate', { url: webServer.url + urlPath });
            await isLoaded;
            if (urlPath === '/') {
                await page.waitFor(() => !document.querySelector('main').hidden); // until the saved sessions are loaded
            }
        },

        reload: () => page.goTo('/'),

        // Lets every page that is opened from now on think that it's another day and time, e.g. "2025-03-07T14:00"
        setNow: now => page.runBeforeOpening(`{
            const RealDate = Date;
            const difference = new RealDate('${now}') - RealDate.now();
            window.Date = class extends RealDate {
                constructor(...args) {
                    super(...(args.length ? args : [Date.now()]));
                }
                static now() {
                    return RealDate.now() + difference;
                }
            };
        }`),

        // From now on, Google can be reached, but it's the fake one from fake-google.js. Without this, it's as if the browser is
        // offline. With { isReachable: false }, it's offline again.
        async setUpFakeGoogle({ isReachable = true } = {}) {
            googleScript = isReachable ? fs.readFileSync(path.join(import.meta.dirname, 'fake-google.js')) : null;
            await send('Fetch.enable', { patterns: [{ urlPattern: 'https://accounts.google.com/*' }] });
        },

        // Stops the web server. After this, only what the service worker has saved can still be opened.
        goOffline: () => webServer.stop(),

        // What Chrome thinks is missing before the page can be installed as an app
        getInstallProblems: async () => (await send('Page.getInstallabilityErrors')).installabilityErrors,

        // Runs some JavaScript code in every page that is opened from now on, before the page's own script
        runBeforeOpening: source => send('Page.addScriptToEvaluateOnNewDocument', { source }),

        // Opens the page as a browser that only has the given data, as JSON. The names are those in the local storage without the
        // "practiceLog." at the start, or "sessions" for the finished sessions, e.g. '{ "sessions": [] }'.
        async openWith(savedData = {}) {
            await page.goTo('/blank');
            await page.run(async ({ sessions, ...savedData }) => {
                localStorage.clear();
                Object.entries(savedData).forEach(([key, value]) => localStorage.setItem('practiceLog.' + key, value));
                await testDatabase.replace(sessions ? JSON.parse(sessions).sessions : []);
            }, savedData);
            await page.goTo('/');
        },

        // The finished sessions in the database, in the order of their ids
        getSavedSessions: () => page.run(() => testDatabase.read()),

        // Waits until the page has saved its changes in the database and loaded them again
        waitForDatabase: () => page.run(async () => {
            for (let i = 0; i < 3; i++) {
                await testDatabase.read(); // the database does everything in turn, so what the page is doing comes first
                await new Promise(resolve => setTimeout(resolve));
            }
        }),

        // Saves something as if the page was open in another browser tab too, which is a frame here
        saveInOtherTab: (key, value) => page.run(async (key, value) => {
            const frame = document.createElement('iframe');
            frame.src = '/blank';
            document.body.append(frame);
            await new Promise(resolve => frame.onload = resolve);
            if (key === 'sessions') {
                await testDatabase.replace(value.sessions);
                new frame.contentWindow.BroadcastChannel('practiceLog.sessions').postMessage('changed');
            } else {
                frame.contentWindow.localStorage.setItem('practiceLog.' + key, JSON.stringify(value));
            }
            await new Promise(resolve => setTimeout(resolve, 200));
            frame.remove();
        }, key, value),

        // Clicks the middle of an element. With holdFor, the mouse button is held down for that many milliseconds.
        async click(selector, { holdFor = 0 } = {}) {
            // wait until everything that is growing or shrinking has stopped, as the click could otherwise miss the element
            await page.run(() => Promise.all(document.getAnimations()
                .filter(({ effect }) => effect.getKeyframes().some(({ height }) => height))
                .map(({ finished }) => finished)).then(() => null));
            const position = await page.run(async selector => {
                const element = document.querySelector(selector);
                if (!element?.checkVisibility()) {
                    throw new Error(`Nothing to click for ${selector}`);
                }
                // the page may still be scrolling smoothly, so try again until it stays where it is
                let lastTop = null;
                for (let i = 0; i < 40 && element.getBoundingClientRect().top !== lastTop; i++) {
                    element.scrollIntoView({ block: 'center', behavior: 'instant' });
                    lastTop = element.getBoundingClientRect().top;
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
                const { x, y, width, height } = element.getBoundingClientRect();
                return { x: x + width / 2, y: y + height / 2 };
            }, selector);
            await page.pressMouse(position);
            await sleep(holdFor);
            await page.releaseMouse(position);
            await sleep(50);
            await page.waitForDatabase();
        },
        pressMouse: ({ x, y }) =>
            send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }),
        releaseMouse: ({ x, y }) =>
            send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }),

        // Replaces the text in a text box by typing. Like for a user, the page only gets a change event when the text box
        // loses the focus, e.g. by clicking something else or with pressEnter().
        async type(selector, text) {
            await page.click(selector);
            await page.run(selector => document.querySelector(selector).select(), selector);
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', windowsVirtualKeyCode: 8 });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', windowsVirtualKeyCode: 8 });
            await send('Input.insertText', { text });
        },
        async pressEnter() {
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', windowsVirtualKeyCode: 13 });
            await sleep(50);
            await page.waitForDatabase();
        },

        // Picks an option in a dropdown, moves a slider, or fills in a text box
        async choose(selector, value) {
            await page.run((selector, value) => {
                const element = document.querySelector(selector);
                element.value = value;
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
            }, selector, value);
        },

        openTab: name => page.click(`.tab-btn[data-tab="${name.toLowerCase()}"]`),

        text: selector => page.run(selector => document.querySelector(selector).textContent.trim(), selector),
        isShown: selector => page.run(selector => document.querySelector(selector).checkVisibility(), selector),

        // Waits until the page has downloaded a file, and returns its { name, contents }. The file is then deleted, so that
        // this can be used again for the next download.
        async waitForDownload() {
            for (let i = 0; i < 100; i++) {
                // only look for the file when Chrome says that it's complete, as there is an empty one with its name before that
                if (finishedDownloads > 0) {
                    finishedDownloads--;
                    const [name] = fs.readdirSync(downloadFolder).filter(name => !name.startsWith('.'));
                    const filePath = path.join(downloadFolder, name);
                    const contents = fs.readFileSync(filePath, 'utf8');
                    fs.rmSync(filePath);
                    return { name, contents };
                }
                await sleep(50);
            }
            throw new Error('Waited 5 seconds in vain for a download');
        },

        // Chooses a file with the given text in the Backup dialog, and waits until it was imported or refused
        async importFile(contents, name = 'practice-log.json') {
            const filePath = path.join(importFolder, name);
            fs.writeFileSync(filePath, contents);
            const { root } = await send('DOM.getDocument');
            const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#importPicker' });
            await send('DOM.setFileInputFiles', { nodeId, files: [filePath] });
            await page.waitFor(() => document.getElementById('importPicker').files.length === 0 && !document.getElementById('importBackupBtn').disabled);
        },

        // Changes the size of the window, e.g. to that of a phone
        setSize: (width, height) =>
            send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 }),

        // Saves a picture of the page, for looking at it yourself while working on a test
        async saveScreenshot(filePath) {
            const { data } = await send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
        },

        // Checks are reported one by one, and the test carries on after a failed one
        check: (name, isOk, details = '') =>
            test.test(name, () => assert.ok(isOk, `This is not true. ${details && JSON.stringify(details, null, 4)}`)),
        checkEqual: (name, actual, expected) =>
            test.test(name, () => assert.deepEqual(actual, expected))
    };

    socket.onmessage = event => {
        const { id, method, params, result, error } = JSON.parse(event.data);
        if (id) {
            const { resolve, reject } = waitingCommands.get(id);
            error ? reject(new Error(error.message)) : resolve(result);
        } else if (method === 'Page.loadEventFired') {
            onPageLoaded?.();
        } else if (method === 'Page.javascriptDialogOpening') {
            page.dialogs.push(params.message);
            send('Page.handleJavaScriptDialog', { accept: page.acceptDialogs });
        } else if (method === 'Runtime.exceptionThrown') {
            page.errors.push(params.exceptionDetails.exception?.description);
        } else if (method === 'Fetch.requestPaused') {
            const { requestId } = params;
            if (googleScript) {
                send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: googleScript.toString('base64'),
                    responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }] });
            } else {
                send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
            }
        } else if (method === 'Browser.downloadProgress' && params.state === 'completed') {
            finishedDownloads++;
        }
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await page.setSize(900, 900);
    await page.runBeforeOpening(TEST_DATABASE_SCRIPT);
    if (drive) {
        await page.setUpFakeGoogle();
        // sends requests for Google Drive to the fake one. A test can set isOffline to make them fail.
        await page.runBeforeOpening(`{
            const realFetch = window.fetch;
            window.isOffline = false;
            window.fetch = async (url, options) => {
                if (isOffline) {
                    throw new TypeError('Failed to fetch');
                }
                return realFetch(String(url).replace('https://www.googleapis.com', '${drive.url}'), options);
            };
        }`);
    }
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadFolder, eventsEnabled: true });
    return page;
}
