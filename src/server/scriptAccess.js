// For the pages that only our Apps Script project calls (/api/notify, /api/translate):
// they need the header  Authorization: Bearer <NOTIFY_SECRET>  (Vercel environment variable).
import 'server-only';
import { timingSafeEqual } from 'node:crypto';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const answer = (body, status) => Response.json(body, { status: status || 200, headers: NO_STORE });

// null: NOTIFY_SECRET is not set (or too short); true / false: the right secret or not
function allowed(request) {
  const secret = String(process.env.NOTIFY_SECRET || '').trim();
  if (secret.length < 32) return null;
  const header = request.headers.get('authorization') || '';
  const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7).trim() : '');
  const wanted = Buffer.from(secret);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export function refused(request) {
  const ok = allowed(request);
  if (ok === null) return answer({ ok: false, message: 'NOT_CONFIGURED' }, 503);
  if (!ok) return answer({ ok: false, message: 'FORBIDDEN' }, 403);
  return null;
}
