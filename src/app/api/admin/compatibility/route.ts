import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { deleteDoc, listDocs, mergeDoc, putDoc } from '@/lib/db/store';
import { readFailureResponse, writeFailureResponse } from '@/lib/db/responses';
import { verifyAdminRequest, unauthorizedResponse } from '@/lib/auth/admin';
import { compatibilityRuleInputSchema } from '@/lib/db/schemas';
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

    try {
      await mergeDoc('compatibility_rules', id, rest);
    } catch (error) {
      return writeFailureResponse('the rule', error);
    }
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

  try {
    await deleteDoc('compatibility_rules', id);
  } catch (error) {
    return writeFailureResponse('the rule deletion', error);
  }
  try { revalidateTag('catalog'); } catch {}
  return NextResponse.json({ success: true });
}
