'use client';

import * as React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Catches errors thrown while rendering any page below the root layout, so a
 * crash shows a recoverable screen instead of a blank page. In production Next.js
 * replaces server error messages with a `digest`, which is shown as a reference
 * that matches the server log entry.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error('[route error]', error);
  }, [error]);

  return (
    <main id="main-content" className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4" role="alert">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <AlertTriangle className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">
          This page hit an unexpected error. Try again, and if it keeps happening, contact the administrator
          {error.digest ? <> with reference <code className="font-mono text-xs">{error.digest}</code></> : null}.
        </p>
        <div className="flex justify-center gap-2">
          <Button onClick={reset} className="gap-2"><RefreshCw className="h-4 w-4" aria-hidden="true" />Try again</Button>
          <Button variant="outline" className="gap-2" onClick={() => { window.location.href = '/'; }}>
            <Home className="h-4 w-4" aria-hidden="true" />Home
          </Button>
        </div>
      </div>
    </main>
  );
}
