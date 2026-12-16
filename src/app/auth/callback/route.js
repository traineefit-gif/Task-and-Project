// Google (through Supabase Auth) comes back here with ?code=…
// The code becomes a session in the cookies, if the account may use MyTask.
import 'server-only';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { checkClaims, siteOrigin, supabaseAuth } from '@/server/currentUser';
import { runGas } from '@/server/gasRuntime';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

// The one-time code verifier cookies are not needed after this page
async function dropVerifiers() {
  const store = await cookies();
  store.getAll()
    .filter(cookie => /^sb-.+-code-verifier$/.test(cookie.name))
    .forEach(cookie => store.delete(cookie.name));
}

export async function GET(request) {
  const origin = siteOrigin(request);
  const params = request.nextUrl.searchParams;
  const toLogin = async code => {
    await dropVerifiers();
    return NextResponse.redirect(origin + '/login?error=' + code, { status: 303, headers: NO_STORE });
  };

  const code = params.get('code');
  if (!code) return toLogin(params.get('error') ? 'cancelled' : 'failed');

  let client;
  try {
    client = await supabaseAuth();
  } catch {
    return toLogin('config');
  }

  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data || !data.session) {
    console.error('[MyTask] sign-in code not accepted:', error && error.message);
    return toLogin('failed');
  }

  const verified = await client.auth.getClaims(data.session.access_token);
  const checked = verified.error || !verified.data ? { error: 'failed' } : checkClaims(verified.data.claims);

  // Must be in MD_Staff and in use (the same check the app makes on every call)
  if (!checked.error) {
    try {
      const user = runGas('getMyTaskCurrentUser', [], { email: checked.email });
      if (!user || !user.authenticated) checked.error = 'not_staff';
    } catch (staffError) {
      console.error('[MyTask] staff check failed:', staffError.message);
      checked.error = 'failed';
    }
  }

  if (checked.error) {
    await client.auth.signOut({ scope: 'local' });
    return toLogin(checked.error);
  }

  await dropVerifiers();
  return NextResponse.redirect(origin + '/', { status: 303, headers: NO_STORE });
}
