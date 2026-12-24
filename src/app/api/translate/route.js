// Automatic translation. Only our Apps Script project (Translate.gs) calls this:
//   GET  /api/translate?limit=40   the texts without a translation
//   POST /api/translate            { items: [{ kind, id, field, text, TH, EN, JP }] }
// Both need the header  Authorization: Bearer <NOTIFY_SECRET>.
import 'server-only';
import { runGas } from '@/server/gasRuntime';
import { answer, refused } from '@/server/scriptAccess';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const stop = refused(request);
  if (stop) return stop;
  try {
    return answer({ ok: true, value: runGas('myTaskTranslatePending_', [new URL(request.url).searchParams.get('limit')]) });
  } catch (error) {
    console.error('translate pending', error);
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
    return answer({ ok: true, value: runGas('myTaskTranslateSave_', [body && body.items]) });
  } catch (error) {
    console.error('translate save', error);
    return answer({ ok: false, message: String((error && error.message) || error) }, 500);
  }
}
