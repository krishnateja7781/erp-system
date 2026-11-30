import { NextRequest, NextResponse, after } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { withinRateLimit, clientIp } from '@/lib/rate-limit'

// One message for every failure, so a response never reveals whether an account exists.
const INVALID = 'Invalid email or password.'

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = body?.email
  const password = body?.password

  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 })
  }
  // 254 = longest valid email address; 72 = bcrypt's input limit.
  if (email.length > 254 || password.length > 72) {
    return NextResponse.json({ error: INVALID }, { status: 401 })
  }

  // Brute-force protection: per network and per account.
  const normalizedEmail = email.trim().toLowerCase()
  const ip = await clientIp()
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 300)
  // Both limits are checked at the same time: one database round trip instead of two.
  const [networkOk, accountOk] = await Promise.all([
    withinRateLimit('login', 30, 600),
    withinRateLimit('login-email', 10, 600, normalizedEmail),
  ])
  if (!networkOk || !accountOk) {
    return NextResponse.json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }, { status: 429 })
  }

  const response = NextResponse.json({ success: true }) // temporary — will rebuild below

  // Build a Supabase client that reads/writes cookies on this exact response object
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          // Ignore incoming cookies during login to prevent SSR from attempting
          // to refresh a dead or stale session token before generating the new one.
          return []
        },
        setAll(cookiesToSet) {
          // We set cookies on the response — this is what makes them available immediately
          // in the browser once the response is received (before any JS runs)
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
    }
  )

  // Sign in
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  })

  if (authError || !authData?.user) {
    // Supabase's own messages (e.g. "Email not confirmed") would confirm the account exists.
    if (authError && authError.code !== 'invalid_credentials') console.warn('[login] sign-in refused:', authError.code || authError.message)
    return NextResponse.json({ error: INVALID }, { status: 401 })
  }

  // Read the profile to get the role for client-side redirect decision
  // We use the service_role key here because the `supabase` instance
  // above doesn't internally register the new session immediately for the next query.
  // We MUST use the raw @supabase/supabase-js client, NOT createServerClient from SSR,
  // because the SSR client will read old cookies and override the Service Role Key!
  const adminSupabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    }
  )

  const { data: profile, error: profileError } = await adminSupabase
    .from('profiles')
    .select('role, full_name')
    .eq('id', authData.user.id)
    .single()

  if (profileError || !profile) {
    // Auth succeeded but no profile — likely a Supabase auth user with no corresponding profile row
    return NextResponse.json(
      { 
        error: 'Your account was found but no profile exists. Please contact the administrator to set up your account.' 
      },
      { status: 403 }
    )
  }

  // Record the sign-in (admin dashboard "recent logins") AFTER the response is sent:
  // it must never slow down or block the login itself.
  after(async () => {
    const { error } = await adminSupabase.from('login_events').insert({
      user_id: authData.user.id,
      role: profile.role,
      ip_address: ip === 'unknown' ? null : ip,
      user_agent: userAgent || null,
    })
    if (error) console.error('[login] could not record login event:', error.message)
  })

  // Return the role so the client can decide where to redirect
  // The session cookies are already set in `response.cookies` above
  const finalResponse = NextResponse.json({
    success: true,
    role: profile.role,
    name: profile.full_name,
  })

  // Copy the session cookies from the intermediate response to the final response
  response.cookies.getAll().forEach(cookie => {
    finalResponse.cookies.set(cookie.name, cookie.value, {
      httpOnly: cookie.httpOnly ?? true,
      secure: cookie.secure ?? process.env.NODE_ENV === 'production',
      sameSite: (cookie.sameSite as any) ?? 'lax',
      path: cookie.path ?? '/',
      maxAge: cookie.maxAge,
    })
  })

  return finalResponse
}
