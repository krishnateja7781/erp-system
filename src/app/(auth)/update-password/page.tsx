'use client';

import * as React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, KeyRound } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { changePasswordAction } from '@/actions/auth-actions';
import { MIN_PASSWORD_LENGTH } from '@/lib/utils';

export default function UpdatePasswordPage() {
  const { toast } = useToast();
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [isSaving, setIsSaving] = React.useState(false);
  const [firstLogin, setFirstLogin] = React.useState(false);

  React.useEffect(() => {
    setFirstLogin(new URLSearchParams(window.location.search).get('reason') === 'first_login');
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      toast({ variant: 'destructive', title: 'Password too short', description: `Use at least ${MIN_PASSWORD_LENGTH} characters.` });
      return;
    }
    if (password !== confirm) {
      toast({ variant: 'destructive', title: 'Passwords do not match' });
      return;
    }
    setIsSaving(true);
    const result = await changePasswordAction(password);
    setIsSaving(false);
    if (!result.success) {
      toast({ variant: 'destructive', title: 'Could not update password', description: result.error || undefined });
      return;
    }
    toast({ title: 'Password updated', description: 'You can continue with your new password.' });
    // Full navigation so the proxy sees the refreshed session cookie.
    window.location.href = '/';
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/50 p-4">
      <Card className="w-full max-w-md shadow-elevated border-0 bg-card/90 backdrop-blur-xl">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <KeyRound className="h-6 w-6" />
          </div>
          <CardTitle>Set a new password</CardTitle>
          <CardDescription>
            {firstLogin
              ? 'Your account was created with a temporary password. Choose your own password to continue.'
              : 'Choose a strong password you haven’t used before.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="password">New password</Label>
              <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="confirm">Confirm password</Label>
              <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <Button type="submit" className="w-full" disabled={isSaving}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Update password
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
