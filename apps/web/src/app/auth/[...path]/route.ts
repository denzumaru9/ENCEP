import { NextRequest } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';

export const dynamic = 'force-dynamic';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

async function getOrchestratorOrigin(): Promise<URL | null> {
  let configured = process.env.ENCEP_ORCHESTRATOR_URL;
  if (!configured) {
    try {
      configured = (getCloudflareContext().env as unknown as { ENCEP_ORCHESTRATOR_URL?: string }).ENCEP_ORCHESTRATOR_URL;
    } catch {
      // Local Next.js development uses .env.local / .env.development.
    }
  }
  if (!configured) return null;

  try {
    const url = new URL(configured);
    const localDevelopment =
      process.env.NODE_ENV === 'development' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if ((!localDevelopment && url.protocol !== 'https:') ||
        url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

async function proxyAuth(request: NextRequest): Promise<Response> {
  const origin = await getOrchestratorOrigin();
  if (!origin) {
    return Response.json(
      { error: 'ENCEP authentication service is not configured' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, origin);
  if (!target.pathname.startsWith('/auth/')) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.set('x-forwarded-host', request.nextUrl.host);
  headers.set('x-forwarded-proto', request.nextUrl.protocol.replace(':', ''));

  const method = request.method.toUpperCase();
  const body = method === 'GET' || method === 'HEAD'
    ? undefined
    : await request.arrayBuffer();

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: 'manual',
      cache: 'no-store',
    });

    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie' &&
          !HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    });

    // Preserve each cookie separately so HttpOnly session cookies are not merged.
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append('Set-Cookie', cookie);
    }

    return new Response(
      upstream.status === 204 || upstream.status === 304 ? null : upstream.body,
      {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      },
    );
  } catch {
    return Response.json(
      { error: 'ENCEP authentication service is unavailable' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

export const GET = proxyAuth;
export const POST = proxyAuth;
export const OPTIONS = proxyAuth;
