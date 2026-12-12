import { createBill } from '@/lib/create-bill';
import { authorize, denied, documentId } from '@/lib/shop-authorization';
import { NextResponse } from 'next/server';

import { serverDb } from '@/lib/server-db';

export async function POST(request: Request) {
  const data = await request.json().catch(() => null);
  const access = await authorize(request, data?.shopId);
  if (access instanceof Response) return access;
  const invalid = () => NextResponse.json({ error: 'Choose valid products and quantities.' }, { status: 400 });
  if (!Array.isArray(data?.items) || !data.items.length) return invalid();
  const db = await serverDb();
  const items = [];
  for (const item of data.items) {
    if (!item || typeof item !== 'object' || typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) ||
        item.quantity <= 0 || typeof item.unit !== 'string' || !item.unit.trim()) return invalid();
    if (item.productId == null) {
      if (typeof item.name !== 'string' || !item.name.trim()) return invalid();
      items.push(item);
      continue;
    }
    if (!documentId(item.productId)) return invalid();
    const product = (await db.collection('products').doc(item.productId).get()).data();
    if (product?.shopId !== access.shopId) return denied();
    // Only the authenticated merchant can override a price for this bill.
    // The catalog always supplies the cost and conversion factors.
    items.push({ ...product, productId: item.productId, quantity: item.quantity,
      unit: item.unit, price: item.price ?? product.price });
  }
  return createBill({ ...data, shopId: access.shopId, items }, request.headers.get('Idempotency-Key'));
}

export async function GET(request: Request) {
  try {
    const access = await authorize(request, new URL(request.url).searchParams.get('shopId'));
    if (access instanceof Response) return access;
    const db = await serverDb();
    const { searchParams } = new URL(request.url);
    const shopId = searchParams.get('shopId');
    if (!shopId) return NextResponse.json({ error: 'Shop ID required' }, { status: 400 });

    try {
      // Try with orderBy first (requires Firestore index)
      const q = db.collection("bills").where("shopId", "==", shopId).orderBy("date", "desc");
      const querySnapshot = await q.get();
      const bills = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      return NextResponse.json(bills);
    } catch (indexError) {
      const failure = indexError as { code?: string; message?: string };
      // If index error, fall back to client-side sorting
      if (failure.code === 'failed-precondition' || failure.message?.includes('index')) {
        const q = db.collection("bills").where("shopId", "==", shopId);
        const querySnapshot = await q.get();
        const bills = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as (import('firebase-admin/firestore').DocumentData & { id: string })[];
        
        // Sort by createdAt (ISO string) in descending order
        bills.sort((a, b) => {
          const dateA = new Date(a.createdAt || 0).getTime();
          const dateB = new Date(b.createdAt || 0).getTime();
          return dateB - dateA;
        });
        
        return NextResponse.json(bills);
      }
      throw indexError;
    }
  } catch (error) {
    console.error('Bills fetch error:', error);
    return NextResponse.json({ error: 'Failed to fetch bills' }, { status: 500 });
  }
}
