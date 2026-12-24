// Daily email alerts. Only the Apps Script project "Task and Project - Email Alerts" calls this:
//   GET  /api/notify            today's emails (records nothing)
//   POST /api/notify            { date, sent: [{ taskId, recipient, key }] } after sending them
// Both need the header  Authorization: Bearer <NOTIFY_SECRET>  (Vercel environment variable).
// Answer: { ok: true, value } or { ok: false, message }
import 'server-only';
import { runGas } from '@/server/gasRuntime';
import { answer, refused } from '@/server/scriptAccess';

export const dynamic = 'force-dynamic';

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
