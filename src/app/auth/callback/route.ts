import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createServerSupabaseClient } from '@/lib/supabase';
import { safeNextPath } from '@/lib/safe-redirect';

const OTP_TYPES: EmailOtpType[] = ['recovery', 'magiclink', 'email', 'invite', 'email_change', 'signup'];

/**
 * Supabase email-link landing (password recovery, magic link, invite, email change).
 * Accepts both link styles Supabase can send:
 *   - PKCE:       ?code=...                      -> exchangeCodeForSession
 *   - token hash: ?token_hash=...&type=recovery  -> verifyOtp (used by custom email templates)
 * then continues to `next` (same-site paths only).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const next = safeNextPath(url.searchParams.get('next'), url.origin);

  const supabase = await createServerSupabaseClient();
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(type === 'recovery' ? '/update-password' : next, url.origin));
  }
  return NextResponse.redirect(new URL('/login?error=link_expired', url.origin));
}
