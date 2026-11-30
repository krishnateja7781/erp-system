import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";
import Link from '@/components/app-link';

export default function UnauthorizedPage() {
  return (
    <main id="main-content" className="flex min-h-screen w-full flex-col items-center justify-center bg-background px-6 py-10">
      <div className="flex max-w-md flex-col items-center space-y-4 text-center">
        <div className="rounded-full bg-destructive/10 p-4 text-destructive">
          <AlertCircle className="h-10 w-10" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight">Access Denied</h1>
        <p className="text-muted-foreground">
          You do not have the required permissions or module access to view this page. If you believe this is an error, please contact the administrator.
        </p>
        <div className="pt-4">
          <Button asChild>
            <Link href="/">Return to Dashboard</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
