// Daily email alerts. Only the Apps Script project "Task and Project - Email Alerts" calls this:
//   GET  /api/notify            today's emails (records nothing)
//   POST /api/notify            { date, sent: [{ taskId, recipient, key }] } after sending them
// Both need the header  Authorization: Bearer <NOTIFY_SECRET>  (Vercel environment variable).
// Answer: { ok: true, value } or { ok: false, message }
import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { runGas } from '@/server/gasRuntime';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const answer = (body, status) => Response.json(body, { status: status || 200, headers: NO_STORE });

// null: NOTIFY_SECRET is not set (or too short); true / false: the right secret or not
function allowed(request) {
  const secret = String(process.env.NOTIFY_SECRET || '').trim();
  if (secret.length < 32) return null;
  const header = request.headers.get('authorization') || '';
  const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7).trim() : '');
  const wanted = Buffer.from(secret);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

function refused(request) {
  const ok = allowed(request);
  if (ok === null) return answer({ ok: false, message: 'NOT_CONFIGURED' }, 503);
  if (!ok) return answer({ ok: false, message: 'FORBIDDEN' }, 403);
  return null;
}

export async function GET(request) {
  const stop = refused(request);
  if (stop) return stop;

  const url = new URL(request.url);
  const appUrl = String(process.env.APP_URL || url.origin);
  // force=1: also on Saturday / Sunday (the manual test "sendNow")
  const force = url.searchParams.get('force') === '1';

  try {
    return answer({ ok: true, value: runGas('myTaskNotifyDigest_', [{ appUrl, force }]) });
  } catch (error) {
    console.error('notify digest', error);
    return answer({ ok: false, message: String((error && error.message) || error) }, 500);
  }
}

export async function POST(request) {
  const stop = refused(request);
  if (stop) return stop;

  let body;
  try {
    body = await request.json();
  } catch {
    return answer({ ok: false, message: 'INVALID_REQUEST' }, 400);
  }

  try {
    return answer({ ok: true, value: runGas('myTaskNotifyMark_', [body && body.date, body && body.sent]) });
  } catch (error) {
    console.error('notify mark', error);
    return answer({ ok: false, message: String((error && error.message) || error) }, 500);
  }
}
