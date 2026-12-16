// Who is calling: Google sign-in with Supabase Auth.
//
// The session lives in httpOnly cookies (the page script cannot read them).
// A session counts only if
//   - it was made by signing in with Google (not a password), and
//   - the email ends with an allowed domain (ALLOWED_EMAIL_DOMAIN, default fitthai.net).
// Being in MD_Staff is checked by the script code (Auth.js), as on Apps Script.
//
// Until Google sign-in is set up: with `npm run dev` only, DEV_USER_EMAIL in .env.local
// is the user (as in phase 1). Remove that line to use Google sign-in.
import 'server-only';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';

// A token that passed the check is trusted again for up to 60 s (or until it expires),
// so each call does not have to ask Supabase again
const VERIFIED = globalThis.__mytaskVerified || (globalThis.__mytaskVerified = new Map());
const VERIFIED_MS = 60 * 1000;

// The stand-in user for `npm run dev` (never used by `npm start` or on a server)
export function devUserEmail() {
  if (process.env.NODE_ENV !== 'development') return '';
  return String(process.env.DEV_USER_EMAIL || '').trim().toLowerCase();
}

export function authConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY);
}

export function allowedDomains() {
  return String(process.env.ALLOWED_EMAIL_DOMAIN || 'fitthai.net')
    .toLowerCase()
    .split(',')
    .map(domain => domain.trim().replace(/^@/, ''))
    .filter(Boolean);
}

// The address of this site, for Google's way back (SITE_URL if set, e.g. behind a proxy)
export function siteOrigin(request) {
  const fixed = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  return fixed || request.nextUrl.origin;
}

// Supabase Auth for this request; new tokens are written back to the cookies
export async function supabaseAuth() {
  if (!authConfigured()) throw new Error('AUTH_NOT_CONFIGURED');
  const store = await cookies();
  return createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return store.getAll();
      },
      setAll(list) {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Pages cannot set cookies; only route handlers call this
        }
      }
    },
    cookieOptions: {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production'
    }
  });
}

// Checks the claims of a verified token. Answer { email } or { error }
export function checkClaims(claims) {
  const email = String((claims && claims.email) || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return { error: 'failed' };

  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (!allowedDomains().includes(domain)) return { error: 'domain', email };

  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  if (!amr.some(item => item && item.method === 'oauth')) return { error: 'provider', email };

  return { email };
}

// The signed-in email, or '' when nobody (allowed) is signed in
export async function currentEmail() {
  const devUser = devUserEmail();
  if (devUser) return devUser;

  if (!authConfigured()) return '';

  const client = await supabaseAuth();
  const { data, error } = await client.auth.getSession(); // also renews an old token
  const token = !error && data && data.session && data.session.access_token;
  if (!token) return '';

  const id = createHash('sha256').update(token).digest('hex');
  const now = Date.now();
  const known = VERIFIED.get(id);
  if (known && known.until > now) return known.email;

  // Checks the signature (or asks Supabase), so a made-up cookie does not pass
  const result = await client.auth.getClaims(token);
  if (result.error || !result.data) return '';

  const checked = checkClaims(result.data.claims);
  if (checked.error) return '';

  if (VERIFIED.size > 1000) VERIFIED.clear();
  const expires = Number(result.data.claims.exp) * 1000 || now;
  VERIFIED.set(id, { email: checked.email, until: Math.min(expires, now + VERIFIED_MS) });
  return checked.email;
}
