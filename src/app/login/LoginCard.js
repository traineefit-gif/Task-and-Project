'use client';
// The sign-in card. Language: the one saved by MyTask in this browser
// (Settings → display language), otherwise the browser's language.
import { useSyncExternalStore } from 'react';
import styles from './login.module.css';

const TEXT = {
  TH: {
    title: 'เข้าสู่ระบบ Task & Project',
    sub: 'ใช้บัญชี Google ของบริษัท',
    button: 'เข้าสู่ระบบด้วย Google',
    note: 'เมลต้องอยู่ในรายชื่อพนักงานของระบบ',
    domain: 'บัญชีนี้ไม่ใช่บัญชีบริษัท กรุณาเลือกบัญชี @{domain}',
    not_staff: 'ไม่พบเมลนี้ในรายชื่อพนักงาน (MD_Staff) หรือถูกปิดการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
    provider: 'กรุณาเข้าสู่ระบบด้วย Google',
    cancelled: 'ยกเลิกการเข้าสู่ระบบแล้ว',
    failed: 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง',
    expired: 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบอีกครั้ง',
    signed_out: 'ออกจากระบบแล้ว',
    config: 'ยังตั้งค่าไม่ครบ: ใส่ SUPABASE_URL และ SUPABASE_PUBLISHABLE_KEY ใน .env.local'
  },
  EN: {
    title: 'Sign in to Task & Project',
    sub: 'Use your company Google account',
    button: 'Sign in with Google',
    note: 'Your email must be in the staff list.',
    domain: 'This is not a company account. Please choose an @{domain} account.',
    not_staff: 'This email is not in the staff list (MD_Staff) or is not active. Please contact the admin.',
    provider: 'Please sign in with Google.',
    cancelled: 'Sign-in was cancelled.',
    failed: 'Sign-in did not work. Please try again.',
    expired: 'Your session has ended. Please sign in again.',
    signed_out: 'You have signed out.',
    config: 'Setup not finished: add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to .env.local.'
  },
  JP: {
    title: 'Task & Project にログイン',
    sub: '会社の Google アカウントを使用します',
    button: 'Google でログイン',
    note: 'メールアドレスがスタッフ一覧に登録されている必要があります。',
    domain: '会社のアカウントではありません。@{domain} のアカウントを選択してください。',
    not_staff: 'このメールはスタッフ一覧（MD_Staff）にないか、利用停止中です。管理者に連絡してください。',
    provider: 'Google でログインしてください。',
    cancelled: 'ログインがキャンセルされました。',
    failed: 'ログインできませんでした。もう一度お試しください。',
    expired: 'セッションが終了しました。もう一度ログインしてください。',
    signed_out: 'ログアウトしました。',
    config: '設定が未完了です：.env.local に SUPABASE_URL と SUPABASE_PUBLISHABLE_KEY を追加してください。'
  }
};
const MESSAGES = ['domain', 'not_staff', 'provider', 'cancelled', 'failed', 'expired', 'signed_out', 'config'];
const LANGS = [['TH', 'ไทย'], ['EN', 'English'], ['JP', '日本語']];
const KEY = 'mytask.language';

// Language store (localStorage, shared with the app)
const listeners = new Set();
let picked = '';

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function readLanguage() {
  if (TEXT[picked]) return picked;
  try {
    const saved = window.localStorage.getItem(KEY);
    if (TEXT[saved]) return saved;
  } catch {
    // storage blocked: use the browser language
  }
  const browser = String(navigator.language || '').toLowerCase();
  return browser.startsWith('ja') ? 'JP' : browser.startsWith('en') ? 'EN' : 'TH';
}

function chooseLanguage(language) {
  picked = language;
  try {
    window.localStorage.setItem(KEY, language);
  } catch {
    // kept for this page only
  }
  listeners.forEach(listener => listener());
}

export default function LoginCard({ message, domain }) {
  const language = useSyncExternalStore(subscribe, readLanguage, () => 'TH');
  const text = TEXT[language];
  const code = MESSAGES.includes(message) ? message : message ? 'failed' : '';
  const lang = { TH: 'th', EN: 'en', JP: 'ja' }[language];

  return (
    <main className={styles.page} lang={lang}>
      <section className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          Task &amp; Project
        </div>

        <h1 className={styles.title}>{text.title}</h1>
        <p className={styles.sub}>
          {text.sub}
          {domain ? <> · <span className={styles.domain}>@{domain}</span></> : null}
        </p>

        {code ? (
          <p className={`${styles.message} ${code === 'signed_out' ? styles.info : styles.error}`} role="status">
            {text[code].replace('{domain}', domain)}
          </p>
        ) : null}

        <form method="post" action="/auth/login">
          <button type="submit" className={styles.button} disabled={code === 'config'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" />
            </svg>
            {text.button}
          </button>
        </form>
        <p className={styles.note}>{text.note}</p>

        <div className={styles.langs} role="group" aria-label="Language">
          {LANGS.map(([value, name]) => (
            <button key={value} type="button" onClick={() => chooseLanguage(value)}
              className={`${styles.lang} ${value === language ? styles.langOn : ''}`}
              aria-pressed={value === language}>
              {name}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
