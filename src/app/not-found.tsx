import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main id="main-content" className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <SearchX className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">The page you’re looking for doesn’t exist or has moved.</p>
        <Button asChild><Link href="/">Go to your dashboard</Link></Button>
      </div>
    </main>
  );
}
