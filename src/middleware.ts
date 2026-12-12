import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from './lib/auth';

export async function middleware(request: NextRequest) {
  // API handlers enforce their own authentication, including narrow cron scopes.
  if (request.nextUrl.pathname.startsWith('/api/')) return NextResponse.next();
  return await requireAuth(request) ?? NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|favicon.svg|apple-touch-icon.png|icon-192.png).*)'],
};
