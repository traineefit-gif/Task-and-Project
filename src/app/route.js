// The MyTask page: gas/Index.html with its includes, like Apps Script's doGet()
import 'server-only';
import { readGasFile, runGas } from '@/server/gasRuntime';
import { currentEmail, devUserEmail, siteOrigin } from '@/server/currentUser';
import { GAS_BRIDGE } from '@/server/gasBridge';
import { SIGN_OUT_UI } from '@/server/signOutUi';
import { connection, NextResponse } from 'next/server';

export async function GET(request) {
  // Built for each visit, never ahead of time (the script code waits for Supabase)
  await connection();

  const origin = siteOrigin(request);
  const noStore = { 'Cache-Control': 'private, no-store' };

  // Google came back to the site root (callback URL missing in Supabase's list): finish here
  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    return NextResponse.redirect(origin + '/auth/callback?code=' + encodeURIComponent(code), { headers: noStore });
  }

  // Not signed in (or the session ended) → the sign-in page
  const email = await currentEmail();
  if (!email) {
    return NextResponse.redirect(origin + '/login', { headers: noStore });
  }

  // <?!= myTaskUiInclude_('CSS'); ?> → contents of gas/CSS.html, …
  let html = readGasFile('Index.html').replace(
    /<\?!=\s*myTaskUiInclude_\('([A-Za-z]+)'\);\s*\?>/g,
    (match, name) => readGasFile(name + '.html')
  );

  // <?!= myTaskBootUserJson_(); ?> → the signed-in user, sent with the page
  let boot = 'null';
  try {
    boot = runGas('myTaskBootUserJson_', [], { email });
  } catch (error) {
    console.error('[MyTask] sign-in check failed:', error.message);
  }
  html = html.replace('<?!= myTaskBootUserJson_(); ?>', () => boot);

  // doGet() also set the title and viewport; google.script.run comes from the bridge
  html = html.replace('<head>', () => '<head>\n  <title>Task &amp; Project</title>\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1">' + GAS_BRIDGE);

  // Sign-out button in the sidebar (Next.js only; Apps Script has no sign-out).
  // Not with DEV_USER_EMAIL: there is nothing to sign out of.
  if (!devUserEmail()) html = html.replace('</body>', () => SIGN_OUT_UI + '\n</body>');

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' }
  });
}
