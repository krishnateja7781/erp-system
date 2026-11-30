import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

/**
 * POST /api/auth/logout
 * Signs out the current user and clears the session cookies.
 */
export async function POST() {
    try {
        const supabase = await createServerSupabaseClient();
        await supabase.auth.signOut();
        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('[Logout Error]', error);
        return NextResponse.json({ success: false, error: 'Sign-out failed. Please try again.' }, { status: 500 });
    }
}
