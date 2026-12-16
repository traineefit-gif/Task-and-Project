// The sign-out button in the sidebar posts here
import 'server-only';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { siteOrigin, supabaseAuth } from '@/server/currentUser';

export async function POST(request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return new Response('FORBIDDEN', { status: 403 });
  }

  try {
    const client = await supabaseAuth();
    await client.auth.signOut({ scope: 'local' }); // this browser only
  } catch (error) {
    console.error('[MyTask] sign-out:', error.message);
  }

  // Even if Supabase could not be reached: the session cookies go
  const store = await cookies();
  store.getAll()
    .filter(cookie => /^sb-.+-auth-token/.test(cookie.name))
    .forEach(cookie => store.delete(cookie.name));

  return NextResponse.redirect(siteOrigin(request) + '/login?signed_out=1', {
    status: 303,
    headers: { 'Cache-Control': 'private, no-store' }
  });
}
