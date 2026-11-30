'use client';

import * as React from 'react';
import Link from 'next/link';
import { ShieldCheck, Loader2, LogOut, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { acceptPrivacyNotice, getConsentScreenState, type ConsentScreenState } from '@/actions/privacy-actions';
import { DATA_INVENTORY, NEVER_DONE, PRIVACY_CONTACT, AGE_OF_MAJORITY } from '@/lib/privacy/policy';

/**
 * Shown once per privacy-notice version, before the user can use the app
 * (src/proxy.ts sends them here). Consent is a clear affirmative act: an
 * unticked checkbox plus a button, never pre-selected.
 */
export default function ConsentPage() {
  const { toast } = useToast();
  const [state, setState] = React.useState<ConsentScreenState | null | undefined>(undefined);
  const [understood, setUnderstood] = React.useState(false);
  const [ageConfirmed, setAgeConfirmed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    getConsentScreenState().then(setState).catch(() => setState(null));
  }, []);

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  };

  const accept = async () => {
    setSaving(true);
    try {
      const res = await acceptPrivacyNotice({ understood, ageConfirmed });
      if (!res.success) {
        toast({ variant: 'destructive', title: 'Could not continue', description: res.error });
        return;
      }
      window.location.href = '/'; // full navigation so the proxy sees the refreshed session
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  if (state === undefined) {
    return <Centered><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="Loading" /></Centered>;
  }
  if (state === null) {
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">Your session has expired.</p>
        <Button asChild className="mt-4"><Link href="/login">Sign in</Link></Button>
      </Centered>
    );
  }

  const blockedMinor = state.isMinor && !state.guardianConsentOnRecord;
  const canAccept = understood && (!state.needsAgeConfirmation || ageConfirmed) && !blockedMinor;

  return (
    <Centered>
      <Card className="w-full max-w-2xl shadow-elevated border-0 bg-card/90 backdrop-blur-xl">
        <CardHeader>
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <CardTitle>Your privacy</CardTitle>
          <CardDescription>
            {state.alreadyAccepted
              ? 'You have accepted the current privacy notice.'
              : 'Before you continue, please read how your personal data is used. You only need to do this once for each version of the notice.'}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5 text-sm">
          <section>
            <h2 className="mb-2 font-semibold">What the portal uses</h2>
            <ul className="space-y-1.5">
              {DATA_INVENTORY.map((c) => (
                <li key={c.id}><span className="font-medium">{c.name}:</span> <span className="text-muted-foreground">{c.purpose}</span></li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="mb-2 font-semibold">What we never do</h2>
            <ul className="list-disc pl-5 text-muted-foreground">{NEVER_DONE.map((n) => <li key={n}>{n}</li>)}</ul>
          </section>

          <p className="text-muted-foreground">
            You can download your data, ask for corrections, withdraw consent or complain at any time from Settings → Privacy &amp; your
            data, or by contacting {PRIVACY_CONTACT.officerName}{PRIVACY_CONTACT.officerEmail ? ` (${PRIVACY_CONTACT.officerEmail})` : ''}.
            Read the <Link href="/privacy" target="_blank" className="text-primary underline">full privacy notice</Link>.
          </p>

          {blockedMinor ? (
            <div role="alert" className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
              <Users className="h-5 w-5 flex-shrink-0 text-amber-600" aria-hidden="true" />
              <p>
                Our records show you are under {AGE_OF_MAJORITY}. Under the DPDP Act a parent or guardian must give consent for you.
                Please ask them to contact the institution office; once their consent is recorded you can sign in normally.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
                <span>I have read the privacy notice and agree to my personal data being used for these purposes.</span>
              </label>
              {state.needsAgeConfirmation && (
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} />
                  <span>I confirm I am {AGE_OF_MAJORITY} or older.</span>
                </label>
              )}
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button variant="ghost" onClick={signOut} className="gap-2"><LogOut className="h-4 w-4" aria-hidden="true" />Not now, sign out</Button>
          {!blockedMinor && (
            <Button onClick={accept} disabled={!canAccept || saving} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Agree and continue
            </Button>
          )}
        </CardFooter>
      </Card>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-background via-background to-muted/50 p-4">
      {children}
    </main>
  );
}
