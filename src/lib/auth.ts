/** Shared by Edge middleware and Node route handlers; no client-side secrets. */
export async function requireAuth(
  request: Request,
  options: { allowCron?: boolean } = {}
): Promise<Response | null> {
  const apiSecret = configured(process.env.API_SECRET);
  const cronSecret = options.allowCron ? configured(process.env.CRON_SECRET) : undefined;
  if (!apiSecret && !cronSecret) return denied('Authentication is not configured', 503);

  const authorization = request.headers.get('authorization') || '';
  const [scheme, credentials] = authorization.split(' ');
  let authenticated = false;
  let browserCredentials = false;
  if (scheme?.toLowerCase() === 'bearer' && credentials) {
    authenticated = Boolean(
      (apiSecret && await equalSecret(credentials, apiSecret)) ||
      (cronSecret && await equalSecret(credentials, cronSecret))
    );
  } else if (scheme?.toLowerCase() === 'basic' && credentials && apiSecret) {
    try {
      const decoded = atob(credentials);
      const separator = decoded.indexOf(':');
      authenticated = separator >= 0 && decoded.slice(0, separator) === 'queue' &&
        await equalSecret(decoded.slice(separator + 1), apiSecret);
      browserCredentials = authenticated;
    } catch { /* malformed credentials are unauthorized */ }
  }
  if (!authenticated) return denied('Unauthorized', 401);

  // Browsers cache Basic credentials. Reject cross-origin writes to prevent CSRF.
  if (browserCredentials && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if ((origin && origin !== new URL(request.url).origin) ||
        request.headers.get('sec-fetch-site') === 'cross-site') {
      return denied('Cross-origin request rejected', 403);
    }
  }
  return null;
}

function configured(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

async function equalSecret(actual: string, expected: string): Promise<boolean> {
  // Compare fixed-length digests, without returning at the first differing byte.
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([actual, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
  ));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function denied(error: string, status: number): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(status === 401 ? { 'WWW-Authenticate': 'Basic realm="ClipWeave", charset="UTF-8"' } : {}),
    },
  });
}
