// Runs the Apps Script server code (the files in /gas) on Node.js, unchanged.
//
// Every call starts a fresh copy of the script globals, like one Apps Script
// execution, and gets these Google services:
//   UrlFetchApp       real HTTP (waits for the answer, like in Apps Script)
//   PropertiesService SUPABASE_* from .env.local
//   CacheService      in memory, shared by all calls of this server process
//   Session           the signed-in user's email (given by the caller)
//   Utilities         getUuid, formatDate, computeDigest, base64Encode, newBlob, sleep
//   Logger / console  this terminal (Logger only with MYTASK_LOG=1)
//   DriveApp          not available here (staff photos come from Supabase Storage)

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fetchAllSync } from './syncHttp.js';

export const GAS_DIR = path.join(process.cwd(), 'gas');

// The Apps Script project runs in Asia/Bangkok (appsscript.json)
if (!process.env.TZ) process.env.TZ = 'Asia/Bangkok';


// ==========================================
// 1. SCRIPT FILES (compiled once, again when a file changes)
// ==========================================

let compiled = { key: '', scripts: [] };

function loadScripts() {
  const files = fs.readdirSync(GAS_DIR).filter((name) => name.endsWith('.js')).sort();
  const key = files.map((name) => name + ':' + fs.statSync(path.join(GAS_DIR, name)).mtimeMs).join('|');
  if (compiled.key !== key) {
    compiled = {
      key,
      scripts: files.map((name) => new vm.Script(fs.readFileSync(path.join(GAS_DIR, name), 'utf8'), { filename: 'gas/' + name }))
    };
  }
  return compiled.scripts;
}

export function readGasFile(name) {
  if (!/^[A-Za-z0-9_-]+\.(html|js|json)$/.test(name)) throw new Error('INVALID_FILE_NAME');
  return fs.readFileSync(path.join(GAS_DIR, name), 'utf8');
}


// ==========================================
// 2. GOOGLE SERVICES
// ==========================================

function scriptProperties() {
  const env = process.env;
  const values = {
    SUPABASE_URL: env.SUPABASE_URL || '',
    SUPABASE_SERVER_KEY: env.SUPABASE_SECRET_KEY || '',
    // The public key is only used for code tables; the secret key also works here (server only)
    SUPABASE_KEY: env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_SECRET_KEY || '',
    // Shown on the Administration page (who may sign in); not a secret
    ALLOWED_EMAIL_DOMAIN: env.ALLOWED_EMAIL_DOMAIN || 'fitthai.net'
  };
  return {
    getProperty: (name) => (values[name] === undefined || values[name] === '' ? null : values[name]),
    getProperties: () => Object.assign({}, values),
    getKeys: () => Object.keys(values)
  };
}

// CacheService: one store per server process
const cacheStore = globalThis.__mytaskCache || (globalThis.__mytaskCache = new Map());

const scriptCache = {
  get(key) {
    const entry = cacheStore.get(String(key));
    if (!entry) return null;
    if (entry.expires <= Date.now()) { cacheStore.delete(String(key)); return null; }
    return entry.value;
  },
  put(key, value, seconds) {
    const ttl = Math.min(21600, Math.max(1, Number(seconds) || 600));
    cacheStore.set(String(key), { value: String(value), expires: Date.now() + ttl * 1000 });
  },
  remove(key) { cacheStore.delete(String(key)); },
  getAll(keys) {
    const out = {};
    (keys || []).forEach((key) => { const value = scriptCache.get(key); if (value !== null) out[key] = value; });
    return out;
  },
  putAll(values, seconds) { Object.keys(values || {}).forEach((key) => scriptCache.put(key, values[key], seconds)); },
  removeAll(keys) { (keys || []).forEach((key) => scriptCache.remove(key)); }
};

function httpResponse(answer) {
  const bytes = () => (answer.bytes ? Buffer.from(answer.bytes) : Buffer.from(String(answer.text || ''), 'utf8'));
  return {
    getResponseCode: () => answer.status,
    getContentText: () => (answer.bytes ? bytes().toString('utf8') : answer.text),
    // A picture as bytes, like Apps Script's HTTPResponse.getContent()
    getContent: () => signedBytes(bytes()),
    getBlob: () => Utilities.newBlob(signedBytes(bytes()), answer.headers['content-type'] || null),
    getHeaders: () => Object.assign({}, answer.headers),
    getAllHeaders: () => Object.assign({}, answer.headers)
  };
}

function httpRequest(url, params) {
  const options = params || {};
  const method = String(options.method || 'get').toUpperCase();
  const headers = Object.assign({}, options.headers || {});
  let body;
  if (options.payload !== undefined && options.payload !== null && method !== 'GET') {
    if (typeof options.payload === 'string') {
      body = options.payload;
      if (!options.contentType) headers['Content-Type'] = headers['Content-Type'] || 'application/x-www-form-urlencoded';
    } else if (Array.isArray(options.payload) || ArrayBuffer.isView(options.payload) ||
        typeof options.payload.getBytes === 'function') {
      // Bytes (a byte array or a blob), e.g. a staff photo uploaded to Storage
      const data = typeof options.payload.getBytes === 'function' ? options.payload.getBytes() : options.payload;
      body = Uint8Array.from(data, (byte) => byte & 0xff);
      if (!options.contentType) headers['Content-Type'] = headers['Content-Type'] || 'application/octet-stream';
    } else {
      body = new URLSearchParams(options.payload).toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  }
  if (options.contentType) headers['Content-Type'] = options.contentType;
  return { url: String(url), method, headers, body, mute: options.muteHttpExceptions === true };
}

function checked(request, answer) {
  if (!request.mute && answer.status >= 400) {
    throw new Error('Request failed for ' + request.url.split('?')[0] + ' returned code ' + answer.status +
      '. Truncated server response: ' + String(answer.text).slice(0, 200));
  }
  return httpResponse(answer);
}

const UrlFetchApp = {
  fetch(url, params) {
    const request = httpRequest(url, params);
    return checked(request, fetchAllSync([request])[0]);
  },
  fetchAll(list) {
    const requests = (list || []).map((item) => (typeof item === 'string' ? httpRequest(item, {}) : httpRequest(item.url, item)));
    const answers = fetchAllSync(requests);
    return requests.map((request, index) => checked(request, answers[index]));
  }
};

function toBytes(value) {
  if (Array.isArray(value)) return Buffer.from(value.map((byte) => byte & 0xff));
  return Buffer.from(String(value), 'utf8');
}

function signedBytes(buffer) {
  return Array.from(buffer, (byte) => (byte > 127 ? byte - 256 : byte));
}

// Apps Script date patterns: yyyy yy MM M dd d HH H mm ss SSS and 'quoted text'
function formatDate(date, timeZone, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: timeZone || 'Asia/Bangkok', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(date).forEach((part) => { parts[part.type] = part.value; });
  const tokens = {
    yyyy: parts.year, yy: parts.year.slice(-2), MM: parts.month, M: String(Number(parts.month)),
    dd: parts.day, d: String(Number(parts.day)), HH: parts.hour, H: String(Number(parts.hour)),
    mm: parts.minute, ss: parts.second, SSS: String(date.getMilliseconds()).padStart(3, '0')
  };
  return String(pattern).replace(/'([^']*)'|yyyy|yy|SSS|MM|M|dd|d|HH|H|mm|ss/g,
    (match, quoted) => (quoted !== undefined ? quoted : tokens[match]));
}

const Utilities = {
  DigestAlgorithm: { MD2: 'md2', MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_384: 'sha384', SHA_512: 'sha512' },
  Charset: { UTF_8: 'utf8', US_ASCII: 'ascii' },
  getUuid: () => crypto.randomUUID(),
  formatDate,
  computeDigest: (algorithm, value) => signedBytes(crypto.createHash(algorithm).update(toBytes(value)).digest()),
  base64Encode: (value) => toBytes(value).toString('base64'),
  base64EncodeWebSafe: (value) => toBytes(value).toString('base64url'),
  base64Decode: (text) => signedBytes(Buffer.from(String(text), 'base64')),
  newBlob: (data, contentType) => ({
    getBytes: () => signedBytes(toBytes(data)),
    getDataAsString: () => toBytes(data).toString('utf8'),
    getContentType: () => contentType || null
  }),
  sleep: (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Number(ms) || 0)); }
};

function notHere(name) {
  return () => { throw new Error(name + ' is not available outside Google Apps Script'); };
}


// ==========================================
// 3. RUN ONE CALL
// ==========================================

// Like one Apps Script execution: fresh globals, the given user, then the function.
// Arguments and the answer go through JSON, like google.script.run.
export function runGas(functionName, args, { email } = {}) {
  const scripts = loadScripts();
  const userEmail = String(email || '');

  const context = vm.createContext({
    console,
    Logger: { log: (...values) => { if (process.env.MYTASK_LOG === '1') console.log('[Logger]', ...values); } },
    UrlFetchApp,
    PropertiesService: { getScriptProperties: scriptProperties },
    CacheService: { getScriptCache: () => scriptCache },
    Session: {
      getActiveUser: () => ({ getEmail: () => userEmail }),
      getEffectiveUser: () => ({ getEmail: () => userEmail }),
      getScriptTimeZone: () => 'Asia/Bangkok'
    },
    Utilities,
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, hasLock: () => true, releaseLock() {} }) },
    DriveApp: { searchFiles: notHere('DriveApp'), getFilesByName: notHere('DriveApp'), getFileById: notHere('DriveApp') },
    HtmlService: { createHtmlOutputFromFile: (name) => ({ getContent: () => readGasFile(name + '.html') }) }
  });

  scripts.forEach((script) => script.runInContext(context));

  const target = context[functionName];
  if (typeof target !== 'function') throw new Error('Script function not found: ' + functionName);

  // Copy the arguments into the script's own world (its Array, Object, …)
  const parse = vm.runInContext('JSON.parse', context);
  const value = target(...parse(JSON.stringify(args || [])));

  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}
