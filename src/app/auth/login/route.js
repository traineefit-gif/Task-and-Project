// The "Sign in with Google" button posts here: off to Google (through Supabase Auth)
import 'server-only';
import { NextResponse } from 'next/server';
import { allowedDomains, siteOrigin, supabaseAuth } from '@/server/currentUser';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return new Response('FORBIDDEN', { status: 403 });
  }

  const origin = siteOrigin(request);
  const back = code => NextResponse.redirect(origin + '/login?error=' + code, { status: 303, headers: NO_STORE });

  let client;
  try {
    client = await supabaseAuth();
  } catch {
    return back('config');
  }

  const domains = allowedDomains();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: origin + '/auth/callback',
      skipBrowserRedirect: true,
      // Google shows the account list every time; with one domain, company accounts only
      queryParams: Object.assign({ prompt: 'select_account' }, domains.length === 1 ? { hd: domains[0] } : {})
    }
  });

  if (error || !data || !data.url) {
    console.error('[MyTask] Google sign-in could not start:', error && error.message);
    return back('failed');
  }

  return NextResponse.redirect(data.url, { status: 303, headers: NO_STORE });
}
