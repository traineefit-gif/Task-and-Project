// Translates one short name at once, through our Apps Script web app (TranslateNow.gs).
//   TRANSLATE_URL   https://script.google.com/.../exec   (.env.local and Vercel)
//   NOTIFY_SECRET   the same one as for the email alerts
// Not set up, or Google does not answer: { success: false }. The name is then translated
// after saving, like the task names (Translate.gs, every 5 minutes).
import 'server-only';

const known = new Map(); // text -> { TH, EN, JP }

export async function translateNow(value) {
  const text = String(value || '').trim();
  const url = String(process.env.TRANSLATE_URL || '').trim();
  const secret = String(process.env.NOTIFY_SECRET || '').trim();

  if (!text || text.length > 200) return { success: false, error: 'INVALID_TEXT' };
  if (!/^https:\/\/script\.google\.com\/[^?#]+\/exec$/.test(url) || secret.length < 32) return { success: false, error: 'NOT_CONFIGURED' };
  if (known.has(text)) return { success: true, names: known.get(text) };

  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, text }),
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.json(); // a Google sign-in page here = the access is not "Anyone"
    if (!body.ok) throw new Error(body.error || 'FAILED');
    const names = { TH: String(body.TH || ''), EN: String(body.EN || ''), JP: String(body.JP || '') };
    if (known.size >= 500) known.clear();
    known.set(text, names);
    return { success: true, names };
  } catch (error) {
    console.error('translate now:', String((error && error.message) || error).slice(0, 200));
    return { success: false, error: 'TRANSLATE_FAILED' };
  }
}
