// Vercel only switches production traffic after a successful build. Verify
// the real runtime credential here without printing credentials or user IDs.
async function verifyProduction() {
  if (process.env.FIREBASE_ADMIN_PROJECT_ID !== 'retlex-ai' ||
      !process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON ||
      process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Unexpected Firebase environment');
  }
  const { serverDb, serverAuth } = await import('../src/lib/server-db');
  const db = await serverDb();
  try {
    const mapped = await db.collection('shops').where('ownerUid', '>', '').select('ownerUid').limit(1).get();
    const shop = mapped.docs[0];
    if (!shop) throw new Error('No merchant mapping');
    const account = await serverAuth().getUser(shop.get('ownerUid'));
    if (account.disabled || (account.customClaims?.shopId && account.customClaims.shopId !== shop.id)) {
      throw new Error('Invalid merchant mapping');
    }
    const owned = await db.collection('shops').where('ownerUid', '==', account.uid).select().limit(2).get();
    if (owned.size !== 1 && !account.customClaims?.shopId) throw new Error('Ambiguous ownership');
    await db.collection('products').where('shopId', '==', shop.id).select().limit(1).get();
    console.log('Firebase Admin authentication, merchant mapping and catalog access verified.');
  } finally {
    await db.terminate();
  }
}

if (process.env.VERCEL_ENV === 'production') {
  try {
    await verifyProduction();
  } catch {
    console.error('Firebase production verification failed. Check the runtime credential and shop ownership.');
    process.exitCode = 1;
  }
}
