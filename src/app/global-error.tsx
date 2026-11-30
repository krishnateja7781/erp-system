'use client';

/**
 * Last-resort boundary for errors in the root layout itself. It replaces the
 * whole document, so it renders its own <html>/<body> and uses no app styles
 * or providers that might be what failed.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0, padding: 24 }}>
        <div role="alert" style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>The app failed to load</h1>
          <p style={{ color: '#555', fontSize: 14 }}>
            Please try again. If it keeps happening, contact the administrator
            {error.digest ? ` with reference ${error.digest}` : ''}.
          </p>
          <button onClick={reset} style={{ marginTop: 16, padding: '8px 16px', borderRadius: 6, border: '1px solid #ccc', cursor: 'pointer' }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
