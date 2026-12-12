import { NextResponse } from 'next/server';
import { StoreError } from './store';

/**
 * Response for a failed admin read.
 *
 * Routes used to swallow read failures and return `200` with an empty list,
 * so an outage looked exactly like an empty database: the admin saw
 * "All Categories (0)" and could start re-creating data that still existed.
 */
export function readFailureResponse(what: string, error?: unknown): NextResponse {
  if (error) console.error(`Could not read ${what}:`, error);
  const notConfigured = !error || (error instanceof StoreError && error.code === 'NOT_CONFIGURED');
  return NextResponse.json(
    {
      error: notConfigured
        ? `Could not load ${what}: the database is not configured.`
        : `Could not load ${what}: the database is temporarily unavailable.`,
      code: 'DATABASE_UNAVAILABLE',
    },
    { status: 503 }
  );
}

/** Response for a failed admin write. The change was not saved. */
export function writeFailureResponse(what: string, error: unknown): NextResponse {
  console.error(`Could not save ${what}:`, error);
  return NextResponse.json(
    { error: `Could not save ${what}: the database is temporarily unavailable. Nothing was changed.`, code: 'DATABASE_UNAVAILABLE' },
    { status: 503 }
  );
}
