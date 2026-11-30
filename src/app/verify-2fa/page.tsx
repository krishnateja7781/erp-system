'use client';

import * as React from 'react';
import { ShieldCheck, Loader2, LogOut } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase-client';

type TotpFactor = { id: string; status: string };

/**
 * Second sign-in step for accounts with two-factor sign-in on (src/proxy.ts sends
 * them here until the session is verified). The code is checked by Supabase Auth.
 */
export default function VerifyTwoFactorPage() {
  const [code, setCode] = React.useState('');
  const [factorId, setFactorId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data, error: e }: { data: { totp?: TotpFactor[] } | null; error: unknown }) => {
      const totp = data?.totp?.find((f: TotpFactor) => f.status === 'verified');
      if (e || !totp) setError('No authenticator is set up for this account. Ask the administrator to reset two-factor sign-in.');
      else { setFactorId(totp.id); inputRef.current?.focus(); }
    });
  }, []);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    setBusy(true);
    setError(null);
    const { error: e2 } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (e2) {
      setBusy(false);
      setCode('');
      setError('That code did not work. Codes change every 30 seconds; enter the current one.');
      return;
    }
    window.location.href = '/'; // full navigation so the proxy sees the upgraded session
  };

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  };

  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/50 p-4">
      <Card className="w-full max-w-sm shadow-elevated border-0 bg-card/90 backdrop-blur-xl">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <CardTitle>Two-factor sign-in</CardTitle>
          <CardDescription>Enter the 6-digit code from your authenticator app.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={verify} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="otp">Code</Label>
              <Input
                id="otp"
                ref={inputRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-center tracking-[0.5em] font-mono"
                aria-describedby={error ? 'otp-error' : undefined}
              />
            </div>
            {error && <p id="otp-error" role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full gap-2" disabled={busy || !factorId || code.length !== 6}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Verify
            </Button>
          </form>
        </CardContent>
        <CardFooter className="justify-center">
          <Button variant="ghost" size="sm" onClick={signOut} className="gap-2"><LogOut className="h-4 w-4" aria-hidden="true" />Sign out</Button>
        </CardFooter>
      </Card>
    </main>
  );
}
