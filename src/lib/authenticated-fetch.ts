import { getAuth, type IdTokenResult } from 'firebase/auth';
import { db } from './firebase';

export async function hasShopAccess(identity: Pick<IdTokenResult, 'claims' | 'token'>, uid: string, shopId: string) {
  if (identity.claims.shopId !== undefined) return identity.claims.shopId === shopId;
  if (uid === shopId) return true;
  // Only the server can resolve a legacy ID. Use the same signed token for
  // this check so a change of account cannot authorize an earlier request.
  const response = await fetch('/api/shops', {
    headers: { Authorization: 'Bearer ' + identity.token },
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok) return false;
  const shops = await response.json();
  return Array.isArray(shops) && shops.length === 1 && shops[0]?.id === shopId;
}

export async function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return fetch(input, init);
  const auth = getAuth(db.app);
  await auth.authStateReady();
  if (!auth.currentUser) return Response.json({ error: 'Sign in to access your shop.' }, { status: 401 });
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  headers.set('Authorization', 'Bearer ' + await auth.currentUser.getIdToken());
  return fetch(input, { ...init, headers, cache: 'no-store' });
}
