import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { appendAudit, deleteDoc, getDoc, listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { compatibilityRuleInputSchema, compatibilityRuleUpdateSchema } from '@/lib/db/schemas';
import type { CompatibilityRule } from '@/lib/db/types';
import { evaluateProductCompatibility } from '@/lib/compat/engine';

export async function GET(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    return NextResponse.json({ rules: await listDocs<CompatibilityRule>('compatibility_rules') });
  } catch (error) {
    return readFailureResponse('compatibility rules', error);
  }
}

export async function POST(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const body = await request.json();

    // A "test_pair" sandbox call evaluates rules without saving anything.
    if (body.action === 'test_pair') {
      const { sourceProduct, candidateProduct, rules } = body;
      const res = evaluateProductCompatibility({
        cart: [{ product: sourceProduct, qty: 1 }],
        candidate: candidateProduct,
        categories: [],
        attributes: [],
        rules: rules || [],
      });
      return NextResponse.json({ testResult: res });
    }

    const parsed = compatibilityRuleInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }

    const newId = body.id || `rule-${Date.now()}`;
    const nowSec = Math.floor(Date.now() / 1000);
    const ruleDoc: CompatibilityRule = {
      ...parsed.data,
      id: newId,
      createdAt: { seconds: nowSec, nanoseconds: 0 },
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    };

    try {
      await putDoc('compatibility_rules', newId, ruleDoc as unknown as Record<string, unknown>);
    } catch (error) {
      return writeFailureResponse('the rule', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'create',
      collection: 'compatibility_rules',
      docId: newId,
      after: ruleDoc,
      timestamp: ruleDoc.createdAt,
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true, rule: ruleDoc });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  try {
    const { id, ...rest } = await request.json();
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    // Validated before merging, so a malformed rule can never reach the
    // compatibility checks the quote page and quotation submission run.
    const parsed = compatibilityRuleUpdateSchema.safeParse(rest);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const timestamp = { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
    let before: CompatibilityRule | null;
    try {
      before = await getDoc<CompatibilityRule>('compatibility_rules', id);
      if (!before) return NextResponse.json({ error: 'Rule not found' }, { status: 404 });
      await mergeDoc('compatibility_rules', id, { ...parsed.data, updatedAt: timestamp });
    } catch (error) {
      return writeFailureResponse('the rule', error);
    }
    await appendAudit({
      who: user.email || 'admin',
      action: 'update',
      collection: 'compatibility_rules',
      docId: id,
      before,
      after: parsed.data,
      timestamp,
    });
    try { revalidateTag('catalog'); } catch {}
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await verifyAdminRequest(request);
  if (!user) return unauthorizedResponse();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

  let before: CompatibilityRule | null;
  try {
    before = await getDoc<CompatibilityRule>('compatibility_rules', id);
    if (!before) return NextResponse.json({ error: 'Rule not found' }, { status: 404 });
    await deleteDoc('compatibility_rules', id);
  } catch (error) {
    return writeFailureResponse('the rule deletion', error);
  }
  await appendAudit({
    who: user.email || 'admin',
    action: 'delete',
    collection: 'compatibility_rules',
    docId: id,
    before,
    timestamp: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
  });
  try { revalidateTag('catalog'); } catch {}
  return NextResponse.json({ success: true });
}
