'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';
import { getSession, signOutAction } from '@/actions/auth-actions';

export interface AppUser {
  name: string;
  initials: string;
  avatarUrl?: string;
  id: string; // Consistent, internal document ID (studentDocId or staffDocId)
  uid: string;
  email: string | null;
  role: 'student' | 'super_admin' | 'employee' | 'teacher';
  program?: string;
  branch?: string;
  year?: number;
  semester?: number;
  staffDocId?: string | null;
  studentDocId?: string | null;
  collegeId?: string | null;
  staffId?: string | null;
  type?: string | null;
  /** Active backlogs (students only) — the Backlogs page is shown only when > 0. */
  backlogCount?: number;
}

// Global cache to prevent multiple parallel or redundant server action POSTs across components
let cachedSessionPromise: Promise<any> | null = null;
let lastSessionFetchTime = 0;

export function useAuthProtection(expectedRoles?: string | string[]) {
  const [currentUser, setCurrentUser] = React.useState<AppUser | null>(null);
  const [authIsLoading, setAuthIsLoading] = React.useState(true);
  const [layoutError, setLayoutError] = React.useState<string | null>(null);

  const router = useRouter();
  const { toast } = useToast();

  const handleLogout = React.useCallback(async () => {
    try {
      cachedSessionPromise = null;
      await signOutAction();
    } catch (error) {
      console.error('Error signing out: ', error);
      toast({ variant: 'destructive', title: 'Logout Failed', description: 'Could not log out.' });
    }
  }, [toast]);

  const rolesKey = React.useMemo(() => JSON.stringify(expectedRoles), [expectedRoles]);

  React.useEffect(() => {
    let mounted = true;
    
    async function checkAuth() {
      try {
        const now = Date.now();
        // One session fetch per minute is shared by every component (layout, pages, settings).
        if (!cachedSessionPromise || now - lastSessionFetchTime > 60000) {
           cachedSessionPromise = getSession();
           lastSessionFetchTime = now;
        }
        
        const { data, error } = await cachedSessionPromise;
        
        if (error || !data?.session || !data?.profile) {
            if (mounted) {
              setAuthIsLoading(false);
              if (!data?.session) {
                // Session expired or signed out elsewhere → back to login.
                cachedSessionPromise = null;
                router.replace('/login');
              } else {
                // Signed in but no profile row: show the reason instead of looping on /login.
                setLayoutError(error || 'Your account has no profile. Please contact the administrator.');
              }
            }
            return;
        }

        const profile = data.profile;
        const role = profile.role;

        // Verify role — super_admin always bypasses role checks (unrestricted access)
        if (expectedRoles && role !== 'super_admin') {
          const rolesArray = Array.isArray(expectedRoles) ? expectedRoles : [expectedRoles];
          if (!rolesArray.includes(role)) {
            if (mounted) {
               setLayoutError(`Access Denied: You are logged in as a ${role}, but this module requires: ${rolesArray.join(', ')}.`);
               setAuthIsLoading(false);
            }
            return;
          }
        }

        const appUser: AppUser = {
          uid: profile.id,
          email: profile.email || null,
          name: profile.full_name || 'User',
          initials: profile.full_name ? profile.full_name.substring(0, 2).toUpperCase() : 'U',
          role: role as any,
          avatarUrl: profile.avatar_url || undefined,
          id: profile.id,
          type: (data as any).userType || null,
          backlogCount: (data as any).backlogCount || 0,
        };

        if (mounted) {
          setCurrentUser(appUser);
          setAuthIsLoading(false);
        }
        
      } catch (err: any) {
        if (mounted) {
           setLayoutError(err.message || 'An authentication error occurred. Please try logging in again.');
           setAuthIsLoading(false);
           router.push('/login');
        }
      }
    }
    
    checkAuth();
    
    return () => { mounted = false; };
  }, [rolesKey, router]);

  return {
    currentUser,
    authIsLoading,
    layoutError,
    showEmailVerificationPrompt: false,
    userEmail: currentUser?.email ?? null,
    handleLogout,
    handleSendVerificationEmail: async () => {},
  };
}
