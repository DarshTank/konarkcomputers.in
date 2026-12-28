import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isAdminClaims } from '@/lib/constants/auth';

/**
 * Keeps the admin's Supabase session fresh (access tokens last an hour) and
 * sends everyone who is not an admin on /admin pages to the login page.
 *
 * Pages and API handlers that load data also verify the session themselves
 * (src/lib/auth/admin.ts), so nothing depends on this redirect alone.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  let isAdmin = false;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies) => {
          // Pass refreshed tokens both downstream (this request) and back to the browser.
          for (const { name, value } of cookies) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
        },
      },
    });
    // getClaims refreshes an expired session and verifies the token.
    const { data } = await supabase.auth.getClaims();
    isAdmin = isAdminClaims(data?.claims);
  }

  const { pathname } = request.nextUrl;
  if (!isAdmin && pathname.startsWith('/admin') && !pathname.startsWith('/admin/login')) {
    const loginUrl = new URL('/admin/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    const redirect = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*'],
};
