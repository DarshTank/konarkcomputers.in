import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { verifyAdminRequest } from '@/lib/auth/admin';

export const dynamic = 'force-dynamic';

/** The signed-in admin's email, or 401. */
export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return NextResponse.json({ email: null }, { status: 401 });
  return NextResponse.json({ email: user.email });
}

/** Signs out: revokes the session and clears its cookies. */
export async function DELETE(request: NextRequest) {
  const response = NextResponse.json({ success: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies) => {
          for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
        },
      },
    });
    await supabase.auth.signOut().catch(() => {});
  }
  // The pre-migration Firebase session cookie, if a browser still has one.
  response.cookies.delete('__session');
  return response;
}
