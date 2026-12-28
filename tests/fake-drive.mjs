// A small stand-in for Google Drive, so that the tests never touch a real account. It runs in Node rather than in the page, so
// that several browsers can use it at the same time. It started as a copy of the one in practice-roulette.

import { createHash } from 'node:crypto';
import http from 'node:http';

// Starts the fake Drive, and returns an object for looking at its files and for making it misbehave
export async function startFakeDrive() {
    let nextId = 1;
    const uploads = new Map(); // uploads that were started but not finished: { fileId, name, parents } by upload id

    const drive = {
        files: new Map(), // each { name, parents, contents, createdTime }, by Drive file id
        requests: [],     // what was asked for so far, e.g. 'download test-practice-log.json'
        isFull: false,    // when true, uploads fail because there's no space left
        status: 200,      // anything else makes every request fail with it
        isBreakingOff: false, // when true, the connection is lost while uploading the contents
        onRequest: null,  // an async function that is called with every request before it's answered, e.g. to wait or change something

        addFile(name, contents, id = `file${nextId++}`) {
            drive.files.set(id, { name, contents: Buffer.from(contents), createdTime: new Date(1.7e12 + nextId * 1000).toISOString() });
            return id;
        },
        // the text of the files with a name
        getContents: name => [...drive.files.values()].filter(file => file.name === name).map(({ contents }) => contents.toString())
    };

    const getDetails = id => ({
        id, md5Checksum: createHash('md5').update(drive.files.get(id).contents).digest('hex'), createdTime: drive.files.get(id).createdTime
    });

    const server = http.createServer(async (request, response) => {
        // like the real Drive, allow requests from other sites, and let them read the Location header
        response.setHeader('Access-Control-Allow-Origin', '*');
        response.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
        response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
        response.setHeader('Access-Control-Expose-Headers', 'Location');
        if (request.method === 'OPTIONS') {
            response.end();
            return;
        }
        const chunks = [];
        for await (const chunk of request) {
            chunks.push(chunk);
        }
        const { action, answer } = findAction(request, response, Buffer.concat(chunks));
        await drive.onRequest?.(action);
        drive.requests.push(action);
        const { status = 200, body = '' } = drive.status === 200 ? answer() : { status: drive.status };
        if (status === null) {
            request.socket.destroy(); // the connection is lost
            return;
        }
        response.statusCode = status;
        response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    drive.url = `http://localhost:${server.address().port}`;
    drive.stop = () => {
        server.closeAllConnections();
        server.close();
    };

    // Returns a description of what is asked for, and a function that does it and returns the answer
    function findAction(request, response, body) {
        const url = new URL(request.url, drive.url);
        const fileId = url.pathname.split('/files/')[1];
        const file = drive.files.get(fileId);

        if (url.pathname === '/upload-contents') {
            // second half of a resumable upload. Like the real Drive, this needs no access token.
            const { fileId: oldId, name, parents } = uploads.get(url.searchParams.get('id'));
            return { action: `${oldId ? 'update' : 'create'} ${name}`, answer: () => {
                if (drive.isBreakingOff) {
                    return { status: null };
                }
                if (oldId) {
                    if (!drive.files.has(oldId)) {
                        return { status: 404 };
                    }
                    drive.files.get(oldId).contents = body;
                    return { body: getDetails(oldId) };
                }
                const id = drive.addFile(name, body);
                drive.files.get(id).parents = parents;
                return { body: getDetails(id) };
            } };
        }
        if (!request.headers.authorization?.startsWith('Bearer test-token')) { // the fake Google adds a number
            return { action: 'refused', answer: () => ({ status: 401 }) };
        }
        if (fileId && !file) {
            return { action: 'missing file', answer: () => ({ status: 404 }) };
        }
        if (url.searchParams.get('uploadType') === 'resumable') {
            return { action: 'start upload', answer: () => {
                if (drive.isFull) {
                    return { status: 403, body: { error: { errors: [{ reason: 'storageQuotaExceeded' }] } } };
                }
                const id = String(nextId++);
                uploads.set(id, fileId ? { fileId, name: file.name } : JSON.parse(body));
                response.setHeader('Location', `${drive.url}/upload-contents?id=${id}`);
                return {};
            } };
        }
        if (!fileId) {
            const name = url.searchParams.get('q').match(/name='(.*?)'/)[1];
            return { action: 'list', answer: () => ({ body: { files: [...drive.files.keys()].filter(id => drive.files.get(id).name === name).map(getDetails) } }) };
        }
        if (request.method === 'DELETE') {
            return { action: `delete ${file.name}`, answer: () => {
                drive.files.delete(fileId);
                return { status: 204 };
            } };
        }
        return { action: `download ${file.name}`, answer: () => ({ body: file.contents }) };
    }

    return drive;
}
