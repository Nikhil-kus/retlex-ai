import { NextResponse, type NextRequest } from 'next/server';

const previewBranch = 'retlex-intelligence-v2';
const shopReadOrigin = 'https://retlex.shop';
const shopReadRoute = /^\/api\/(?:shops(?:\/[A-Za-z0-9_-]{1,256})?|products|bills)$/;

export async function proxy(request: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== previewBranch) {
    return NextResponse.next();
  }

  const headers = { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' };
  if (request.method !== 'GET') {
    return NextResponse.json({ error: 'This preview uses read-only access to your existing shop.' },
      { status: 405, headers });
  }

  const { pathname, search } = request.nextUrl;
  if (!shopReadRoute.test(pathname)) return NextResponse.next();
  const token = request.headers.get('authorization');
  if (!token || !/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(token)) {
    return NextResponse.json({ error: 'Sign in to access your shop.' }, { status: 401, headers });
  }

  try {
    // The existing Retlex API verifies the Firebase token, owner and requested shop.
    const upstream = await fetch(new URL(pathname + search, shopReadOrigin), {
      headers: { Authorization: token, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (upstream.headers.get('content-type')?.startsWith('application/json') && upstream.status >= 200 &&
        (upstream.status < 300 || upstream.status >= 400)) {
      return new Response(upstream.body, { status: upstream.status, headers });
    }
  } catch {
    // Use an application-owned error without upstream details or credentials.
  }
  return NextResponse.json({ error: 'Could not load the shop from Retlex.' }, { status: 502, headers });
}

export const config = { matcher: '/api/:path*' };
