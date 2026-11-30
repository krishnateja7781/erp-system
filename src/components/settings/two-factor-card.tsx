'use client';

import * as React from 'react';
import { Smartphone, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { syncTwoFactorStatus } from '@/actions/two-factor-actions';

type Setup = { factorId: string; qr: string; secret: string };

/** Settings → Two-factor sign-in: authenticator-app codes on top of the password. */
export function TwoFactorCard() {
  const { toast } = useToast();
  const [verifiedId, setVerifiedId] = React.useState<string | null | undefined>(undefined);
  const [setup, setSetup] = React.useState<Setup | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const refresh = React.useCallback(async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    setVerifiedId(data?.totp?.find((f: { id: string; status: string }) => f.status === 'verified')?.id ?? null);
  }, []);
  React.useEffect(() => { refresh(); }, [refresh]);

  const start = async () => {
    setBusy(true);
    try {
      // Clear any half-finished setup from an earlier attempt.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of existing?.all || []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
      if (error || !data) throw new Error(error?.message);
      setSetup({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setCode('');
    } catch {
      toast({ variant: 'destructive', title: 'Could not start setup', description: 'Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setup || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.factorId, code });
      if (error) { toast({ variant: 'destructive', title: 'Code not accepted', description: 'Enter the current 6-digit code from the app.' }); setCode(''); return; }
      const res = await syncTwoFactorStatus();
      if (!res.success) { toast({ variant: 'destructive', title: 'Not saved', description: res.error }); return; }
      toast({ title: 'Two-factor sign-in is on', description: 'You will be asked for a code each time you sign in.' });
      setSetup(null);
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (!verifiedId || !window.confirm('Turn off two-factor sign-in? Your account will be protected by your password only.')) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: verifiedId });
      if (error) { toast({ variant: 'destructive', title: 'Could not turn off', description: 'Sign in again with your code, then retry.' }); return; }
      await syncTwoFactorStatus();
      toast({ title: 'Two-factor sign-in is off' });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="card-elevated">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2.5 text-base">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md shadow-sky-500/20">
            <Smartphone className="h-4 w-4" aria-hidden="true" />
          </div>
          Two-factor sign-in
          {verifiedId ? <Badge className="bg-emerald-600 hover:bg-emerald-600">On</Badge> : verifiedId === null ? <Badge variant="outline">Off</Badge> : null}
        </CardTitle>
        <CardDescription className="text-xs">
          Ask for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator…) in addition to your
          password. Strongly recommended for administrators and staff.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {verifiedId === undefined ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : setup ? (
          <form onSubmit={confirm} className="space-y-4 rounded-xl border border-border/40 bg-muted/20 p-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>Open your authenticator app and add an account by scanning this code.</li>
              <li>Enter the 6-digit code the app shows.</li>
            </ol>
            {/* Supabase returns the QR code as an SVG data URL. */}
            <img src={setup.qr} alt="QR code for your authenticator app" className="mx-auto h-44 w-44 rounded-lg bg-white p-2" />
            <p className="text-center text-xs text-muted-foreground break-all">Can’t scan? Enter this key: <span className="font-mono">{setup.secret}</span></p>
            <div className="space-y-1.5">
              <Label htmlFor="mfa-code">Code from the app</Label>
              <Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="font-mono tracking-[0.4em]" />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSetup(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || code.length !== 6} className="gap-2">
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Turn on
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/40 bg-muted/20 p-4">
            <p className="text-sm text-muted-foreground">
              {verifiedId ? 'Your account asks for a code at every sign-in.' : 'Your account is protected by your password only.'}
            </p>
            {verifiedId ? (
              <Button variant="outline" onClick={turnOff} disabled={busy} className="gap-2"><ShieldOff className="h-4 w-4" aria-hidden="true" />Turn off</Button>
            ) : (
              <Button onClick={start} disabled={busy} className="gap-2">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}Set up
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
