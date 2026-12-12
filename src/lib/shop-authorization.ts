import { serverDb, serverAuth } from './server-db';

export const denied = (status = 403) => Response.json({ error: status === 401 ? 'Sign in to access your shop.' :
  status === 503 ? 'Shop authorization unavailable.' : 'Shop access denied.' }, { status, headers: { 'Cache-Control': 'no-store' } });
export function documentId(value: unknown): value is string {
  return typeof value === 'string' && !!value && value.length <= 256 && !value.includes('/') && !['.', '..'].includes(value);
}

export async function shopIdentity(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([^ ]{1,8192})$/)?.[1];
  if (!token) return denied(401);
  try {
    const claims = await serverAuth().verifyIdToken(token, true);
    if (!documentId(claims.uid) || claims.firebase?.sign_in_provider === 'anonymous' || claims.retlexBackend) return denied();
    // Older shops have random document IDs. Only a verified UID can select
    // an existing mapping. Never let a URL or form field select the owner.
    let shopId = claims.shopId;
    if (shopId === undefined) {
      const store = await serverDb();
      const owned = await store.collection('shops').where('ownerUid', '==', claims.uid).limit(2).get();
      if (owned.docs.length > 1) return denied();
      shopId = owned.docs[0]?.id ?? claims.uid;
    }
    if (!documentId(shopId)) return denied();
    return { shopId, uid: claims.uid, assigned: shopId !== claims.uid || !!claims.shopId };
  } catch (error) {
    const code = (error as { code?: string }).code || '';
    const invalidToken = ['auth/argument-error', 'auth/invalid-id-token', 'auth/id-token-expired',
      'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found'].includes(code);
    return denied(invalidToken ? 401 : 503);
  }
}

export async function authorize(request: Request, requested?: unknown, resource?: { collection: 'products' | 'bills'; id: string }) {
  const identity = await shopIdentity(request);
  if (identity instanceof Response) return identity;
  if (requested !== undefined && requested !== identity.shopId) return denied();
  if (resource && !documentId(resource.id)) return denied();
  const store = await serverDb();
  const shop = await store.collection('shops').doc(identity.shopId).get();
  if (shop.data()?.ownerUid !== identity.uid) return denied();
  if (resource) {
    const item = await store.collection(resource.collection).doc(resource.id).get();
    if (item.data()?.shopId !== identity.shopId) return denied();
  }
  return identity;
}
