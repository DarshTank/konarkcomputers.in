import { NextRequest, NextResponse } from 'next/server';
import { listAudit } from '@/lib/db/store';
import { readFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import type { AdminAuditEntry } from '@/lib/db/types';

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    return NextResponse.json({ auditLogs: await listAudit<AdminAuditEntry>(100) });
  } catch (error) {
    return readFailureResponse('the audit log', error);
  }
}
