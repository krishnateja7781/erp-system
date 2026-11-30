import { NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase';

/**
 * GET /api/health — liveness + database readiness for uptime monitors, Docker
 * HEALTHCHECK or a load balancer. 200 when the app can reach the database,
 * 503 otherwise. Reports only up/down and timing, never configuration or errors.
 */
export const dynamic = 'force-dynamic';

const DB_TIMEOUT_MS = 3000;

export async function GET() {
  const started = Date.now();
  let database: 'up' | 'down' = 'down';
  try {
    const admin = await createServiceRoleClient();
    const { error } = await admin
      .from('academic_terms')
      .select('id', { head: true, count: 'exact' })
      .limit(1)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    database = error ? 'down' : 'up';
    if (error) console.error('[health] database check failed:', error.message);
  } catch (e) {
    console.error('[health] database check failed:', e instanceof Error ? e.message : e);
  }

  const ok = database === 'up';
  return NextResponse.json(
    { status: ok ? 'ok' : 'degraded', database, latencyMs: Date.now() - started, time: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
