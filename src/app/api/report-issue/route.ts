import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sendIssueReportEmail } from '@/lib/mailer';
import { ISSUE_CATEGORIES } from '@/lib/issue-report';
import { checkSharedRateLimit, rateLimitKey, type RateLimitPolicy } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Tighter than the general public limit: each report sends two emails. This
 * limit plus the validation below is the spam protection; a hidden honeypot
 * field was tried and removed because browser autofill filled it, silently
 * dropping real reports.
 */
const REPORT_POLICY: RateLimitPolicy = { limit: 5, windowMs: 10 * 60 * 1000 };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined);

const reportSchema = z.object({
  category: z.enum(ISSUE_CATEGORIES),
  description: z.string().trim().min(10, 'Please describe the problem in a little more detail.').max(3000),
  name: optionalText(100),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => value || undefined)
    .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Please enter a valid email address.'),
  phone: optionalText(20).refine((value) => !value || /^[+\d][\d\s-]{5,19}$/.test(value), 'Please enter a valid phone number.'),
  pagePath: optionalText(300).refine((value) => !value || value.startsWith('/'), 'Invalid page.'),
  quoteItems: z.array(z.string().trim().max(200)).max(30).optional(),
});

export async function POST(request: Request) {
  const limited = await checkSharedRateLimit(rateLimitKey(request, 'report-issue'), REPORT_POLICY);
  if (!limited.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many reports from this connection. Please try again in a few minutes.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((limited.resetAt - Date.now()) / 1000)) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = reportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Please check the form and try again.' },
      { status: 400 }
    );
  }

  const report = parsed.data;

  try {
    const sent = await sendIssueReportEmail({
      ...report,
      userAgent: (request.headers.get('user-agent') || '').slice(0, 300) || undefined,
    });
    if (!sent) throw new Error('No copy was accepted');
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Issue report failed:', error);
    return NextResponse.json(
      { success: false, error: 'Your report could not be sent right now. Please try again, or call us.' },
      { status: 503 }
    );
  }
}
