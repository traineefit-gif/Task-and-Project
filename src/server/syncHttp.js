// Synchronous HTTP for the Apps Script code (UrlFetchApp.fetch / fetchAll wait
// for the answer, like in Google Apps Script).
//
// A worker thread does the real (asynchronous) fetch; this thread waits for it
// with Atomics.wait and then reads the answer with receiveMessageOnPort.
// While a call waits, this Node process does nothing else: each server call
// runs from start to end on its own, as one Apps Script execution does.

import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

const WORKER_CODE = `
const { workerData } = require('node:worker_threads');
const { port, signal } = workerData;

port.on('message', async ({ id, requests }) => {
  let answer;
  try {
    answer = await Promise.all(requests.map(async (request) => {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body
      });
      const headers = {};
      response.headers.forEach((value, name) => { headers[name] = value; });
      // Pictures (staff photos) come back as bytes, everything else as text
      if (String(headers['content-type'] || '').toLowerCase().startsWith('image/')) {
        return { status: response.status, text: '', bytes: new Uint8Array(await response.arrayBuffer()), headers };
      }
      return { status: response.status, text: await response.text(), headers };
    }));
  } catch (error) {
    answer = { error: String((error && error.cause && error.cause.message) || (error && error.message) || error) };
  }
  port.postMessage({ id, answer });
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
});
`;

// One worker per process (kept on globalThis so dev reloads do not add more)
function channel() {
  const store = globalThis;
  if (!store.__mytaskSyncHttp) {
    const { port1, port2 } = new MessageChannel();
    const signal = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(WORKER_CODE, {
      eval: true,
      workerData: { port: port2, signal },
      transferList: [port2]
    });
    worker.unref();
    worker.on('error', () => { store.__mytaskSyncHttp = null; });
    worker.on('exit', () => { store.__mytaskSyncHttp = null; });
    store.__mytaskSyncHttp = { worker, port: port1, signal };
  }
  return store.__mytaskSyncHttp;
}

// requests: [{ url, method, headers, body }] → [{ status, text, headers }]
// Throws on a network failure or after timeoutMs, like UrlFetchApp.
let nextId = 0;

export function fetchAllSync(requests, timeoutMs = 60000) {
  if (!requests.length) return [];
  const { port, signal } = channel();
  const id = ++nextId;
  const deadline = Date.now() + timeoutMs;
  Atomics.store(signal, 0, 0);
  port.postMessage({ id, requests });
  for (;;) {
    // Read every waiting reply; a late reply of an older (timed-out) call is dropped
    let reply;
    while ((reply = receiveMessageOnPort(port))) {
      if (reply.message.id !== id) continue;
      const answer = reply.message.answer;
      if (answer && answer.error) throw new Error('Address unavailable: ' + answer.error);
      return answer;
    }
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('Timeout: the request took too long');
    // Woken at once by the worker; the short slice only covers a missed wake-up
    Atomics.wait(signal, 0, 0, Math.min(left, 50));
    Atomics.store(signal, 0, 0);
  }
}
