// Sign-in page: /login  (also shows why the last sign-in did not work)
import { redirect } from 'next/navigation';
import LoginCard from './LoginCard';
import { allowedDomains, authConfigured, devUserEmail } from '@/server/currentUser';

export const metadata = { title: 'Task & Project · Sign in' };

export default async function LoginPage({ searchParams }) {
  // DEV_USER_EMAIL is in use (npm run dev): no sign-in needed
  if (devUserEmail()) redirect('/');

  const params = await searchParams;

  let message = '';
  if (!authConfigured()) message = 'config';
  else if (params.signed_out) message = 'signed_out';
  else if (typeof params.error === 'string') message = params.error;

  return <LoginCard message={message} domain={allowedDomains()[0] || ''} />;
}
