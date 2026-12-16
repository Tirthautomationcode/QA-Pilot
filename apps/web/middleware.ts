import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE_NAME, readSessionToken } from '@/lib/session';

/** Everything except the login page, the login API and static files needs a valid session. */
const PUBLIC = ['/login', '/api/auth/login', '/api/health'];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.includes(pathname)) return NextResponse.next();
  const session = await readSessionToken(req.cookies.get(COOKIE_NAME)?.value);
  if (session) return NextResponse.next();
  if (pathname.startsWith('/api/'))
    return Response.json({ error: 'Please log in first.' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
