'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { db } from '@/lib/firebase';
import { shopCache, catalogCache, persistentCatalogCache } from '@/lib/session-cache';

function signInMessage(code: string) {
  switch (code) {
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return 'Open this link in Chrome or Safari and allow pop-ups and cookies for Retlex.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in closed before it finished. Try again and choose your shop account.';
    case 'auth/network-request-failed':
      return 'Check your internet connection and try again.';
    case 'auth/unauthorized-domain':
    case 'auth/operation-not-allowed':
      return 'Google sign-in needs to be enabled for this site. Contact Retlex support.';
    default:
      return 'Could not sign in. Try again in Chrome or Safari.';
  }
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09z"/>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23z"/>
      <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.15a11 11 0 0 0 0 9.9z"/>
      <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.05l3.69 2.84C6.71 7.29 9.14 5.36 12 5.36z"/>
    </svg>
  );
}

export default function MerchantAuth({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const billingPage = /^\/(?:[^/]+\/)?billing\/?$/.test(path);
  const publicPage = /^\/qr\//.test(path) || /^\/[^/]+\/customer(?:\/|$)/.test(path) || path === '/customer' || path === '/discover' || path === '/offline';
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => onAuthStateChanged(getAuth(db.app), user => {
    shopCache.clear(); catalogCache.clear(); persistentCatalogCache.clear();
    setUid(user?.uid ?? null);
  }), []);
  if (publicPage) return children;
  async function login() {
    if (busy) return;
    setBusy(true);
    setError('');
    setCopyStatus('');
    try {
      await signInWithPopup(getAuth(db.app), new GoogleAuthProvider());
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        && /^auth\/[a-z-]+$/.test(err.code) ? err.code : '';
      setError(signInMessage(code) + (code ? ` (${code})` : ''));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const link = location.origin + location.pathname;
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus('Link copied. Paste it into Chrome or Safari.');
    } catch {
      setCopyStatus(link);
    }
  }

  if (!uid) return (
    <main className="fixed inset-0 z-50 flex h-dvh overflow-y-auto bg-linear-to-br from-blue-100 via-slate-50 to-teal-100 px-4 py-8 text-center text-slate-950">
      <section className="m-auto w-full max-w-sm rounded-[2rem] border border-white bg-white px-6 pb-9 pt-4 shadow-xl shadow-blue-950/10">
        <Image src="/icon-192.png" alt="Retlex AI" width={148} height={148} unoptimized priority className="mx-auto" />
        <h1 className="mt-3 text-2xl font-bold tracking-tight">Sign in to your shop</h1>
        <p className="mx-auto mt-2 max-w-72 text-sm leading-6 text-slate-600">
          Use your shop’s Google account to access voice billing and inventory.
        </p>
        <button type="button" onClick={login} disabled={busy || uid === undefined}
          className="mt-7 flex min-h-14 w-full cursor-pointer items-center justify-center gap-3 rounded-full border border-slate-400 bg-white px-3 py-3 font-medium text-slate-900 shadow-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 disabled:cursor-wait">
          {busy || uid === undefined
            ? <span aria-hidden="true" className="size-5 rounded-full border-2 border-blue-200 border-t-blue-600 motion-safe:animate-spin" />
            : <GoogleIcon />}
          <span aria-live="polite">{uid === undefined ? 'Checking sign-in…' : busy ? 'Signing in…' : 'Continue with Google'}</span>
        </button>
        {error && (
          <div className="mt-5 text-sm leading-5 [overflow-wrap:anywhere]">
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>
            <button type="button" className="mt-2 min-h-11 cursor-pointer font-semibold text-blue-700 underline" onClick={copyLink}>Copy link for browser</button>
            <p role="status">{copyStatus}</p>
          </div>
        )}
      </section>
    </main>
  );
  return <div className="contents" key={uid}>
    {children}
    <button type="button" className={billingPage
      ? 'fixed right-2 top-2.5 z-50 min-h-11 rounded-lg px-2 text-xs font-medium text-slate-700 hover:bg-slate-100'
      : 'fixed right-2 top-2 z-50 rounded bg-white px-2 text-xs shadow'}
      onClick={() => void signOut(getAuth(db.app))}>Sign out</button>
  </div>;
}
