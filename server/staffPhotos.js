// Read-only access to the single configured AppSheet staff image folder.
// Server only. No Drive secrets or access tokens are returned to the browser.
import crypto from 'node:crypto';
import { fetchAllSync } from './syncHttp.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const IMAGE_LIMIT = 1024 * 1024; // 1 MiB per image, prefer Drive thumbnail
let tokenCache;

function jsonRequest(request) {
  const [answer] = fetchAllSync([request], 12000);
  if (answer.status < 200 || answer.status >= 300) {
    throw new Error('DRIVE_HTTP_' + answer.status);
  }
  return JSON.parse(answer.text);
}

function accessToken(email, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.email === email && tokenCache.expires > now + 60) return tokenCache.token;
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const data = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: email, scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: TOKEN_URL, iat: now, exp: now + 3600
  });
  const signature = crypto.sign('RSA-SHA256', Buffer.from(data), privateKey.replace(/\\n/g, '\n')).toString('base64url');
  const result = jsonRequest({
    url: TOKEN_URL, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: data + '.' + signature }).toString()
  });
  if (!result.access_token) throw new Error('DRIVE_TOKEN_MISSING');
  tokenCache = { email, token: result.access_token, expires: now + (Number(result.expires_in) || 3600) };
  return tokenCache.token;
}

const escapeQuery = value => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const isImage = type => /^image\/(png|jpe?g|gif|webp)$/i.test(type || '');

function trustedThumbnail(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (url.hostname === 'googleusercontent.com' || url.hostname.endsWith('.googleusercontent.com'));
  } catch { return false; }
}

function imageData(answer) {
  const type = (answer?.headers?.['content-type'] || '').split(';')[0].trim();
  if (answer?.status !== 200 || !isImage(type) || !answer.base64) return null;
  return 'data:' + type + ';base64,' + answer.base64;
}

export function getStaffDrivePhotos(paths) {
  const photos = Object.create(null);
  const env = process.env;
  const folder = String(env.MYTASK_DRIVE_FOLDER_ID || '').trim();
  const email = String(env.MYTASK_DRIVE_CLIENT_EMAIL || '').trim();
  const key = env.MYTASK_DRIVE_PRIVATE_KEY || '';
  if (!folder || !email || !key) return { photos, status: 'DRIVE_NOT_CONFIGURED' };
  if (!/^[\w-]{10,}$/.test(folder)) return { photos, status: 'DRIVE_INVALID_FOLDER_ID' };

  // Exact paths from MD_Staff.Photo. No arbitrary IDs/paths supplied by clients.
  const requested = [...new Set(paths)].filter(path => typeof path === 'string' &&
    /^MD_Staff_Images\/[^/\\\x00-\x1f]+$/.test(path) && !/\/\.{1,2}$/.test(path)).slice(0, 5);
  if (!requested.length) return { photos, status: 'DRIVE_INVALID_PHOTO_PATH' };
  let status = requested.length === paths.length ? 'OK' : 'DRIVE_INVALID_PHOTO_PATH';
  requested.forEach(p => { photos[p] = null; });

  try {
    const token = accessToken(email, key);
    const headers = { Authorization: 'Bearer ' + token };
    const names = requested.map(p => p.slice('MD_Staff_Images/'.length));
    const q = "'" + folder + "' in parents and trashed = false and (" +
      names.map(n => "name = '" + escapeQuery(n) + "'").join(' or ') + ')';
    const params = new URLSearchParams({
      q, fields: 'nextPageToken,files(id,name,mimeType,size,thumbnailLink)', pageSize: '100',
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
    });
    let files = [];
    let pages = 0;
    do {
      const result = jsonRequest({ url: DRIVE_FILES + '?' + params.toString(), method: 'GET', headers });
      files = files.concat(result.files || []);
      if (!result.nextPageToken) break;
      params.set('pageToken', result.nextPageToken);
    } while (++pages < 5 && files.length < 500);
    const matches = requested.map(path => {
      const name = path.slice('MD_Staff_Images/'.length);
      const found = files.filter(f => f.name === name && isImage(f.mimeType) && /^[\w-]+$/.test(f.id));
      return { path, file: found.length === 1 ? found[0] : null };
    });
    const ready = matches.filter(m => m.file);
    if (ready.length !== requested.length) status = 'DRIVE_FILE_NOT_FOUND_OR_DUPLICATE';
    // Prefer authenticated thumbnails. Only send credentials to Google endpoints.
    const thumbs = ready.filter(m => trustedThumbnail(m.file.thumbnailLink));
    if (thumbs.length) {
      const answers = fetchAllSync(thumbs.map(m => ({
        url: m.file.thumbnailLink, method: 'GET', headers, responseType: 'base64', maxBytes: IMAGE_LIMIT
      })), 12000);
      thumbs.forEach((m, i) => { photos[m.path] = imageData(answers[i]); });
    }
    const originals = ready.filter(m => !photos[m.path] && Number(m.file.size) > 0 && Number(m.file.size) <= IMAGE_LIMIT);
    if (originals.length) {
      const answers = fetchAllSync(originals.map(m => ({
        url: DRIVE_FILES + '/' + encodeURIComponent(m.file.id) + '?alt=media&supportsAllDrives=true',
        method: 'GET', headers, responseType: 'base64', maxBytes: IMAGE_LIMIT
      })), 12000);
      originals.forEach((m, i) => { photos[m.path] = imageData(answers[i]); });
    }
    if (ready.some(m => !photos[m.path])) status = 'DRIVE_IMAGE_UNREADABLE_OR_TOO_LARGE';
    return { photos, status };
  } catch (error) {
    // Only diagnostic codes, never credential strings, filenames or raw server responses.
    status = /^DRIVE_HTTP_\d+$|^DRIVE_TOKEN_MISSING$/.test(error.message) ? error.message : 'DRIVE_REQUEST_FAILED';
    return { photos, status };
  }
}
