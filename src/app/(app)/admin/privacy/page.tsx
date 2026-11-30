'use client';

import * as React from 'react';
import { ShieldCheck, Loader2, RefreshCw, Download, AlertTriangle, Users, ScrollText, Inbox, Eraser, KeyRound } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  listDataRequests, respondToDataRequest, eraseAccountData, recordGuardianConsentForStudent,
  getAccessLog, exportBreachContactList, requirePasswordChangeForAll, type DeskRequest, type AccessLogEntry,
} from '@/actions/privacy-actions';
import {
  REQUEST_TYPES, REQUEST_TARGET_DAYS, REQUEST_MAX_DAYS, BREACH_REPORT_HOURS, PRIVACY_CONTACT, defaultRetainUntil, AGE_OF_MAJORITY,
} from '@/lib/privacy/policy';
import { formatDate, todayInInstitution } from '@/lib/utils';
import { resetTwoFactorFor } from '@/actions/two-factor-actions';

const labelOf = (t: string) => REQUEST_TYPES.find((r) => r.id === t)?.label || t;
const DAY = 24 * 60 * 60 * 1000;

/** Days left before the 30-day target / 90-day legal limit (negative = overdue). */
function deadlines(createdAt: string) {
  const age = Math.floor((Date.now() - new Date(createdAt).getTime()) / DAY);
  return { toTarget: REQUEST_TARGET_DAYS - age, toLimit: REQUEST_MAX_DAYS - age };
}

function downloadText(text: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PrivacyDeskPage() {
  return (
    <div className="space-y-6 max-w-6xl mx-auto animate-fade-in">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 p-6 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-8 w-8" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Privacy &amp; Data Protection</h1>
            <p className="text-white/75 text-sm mt-1">DPDP Act 2023: user requests, guardian consent, access logs and breach readiness.</p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="requests">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="requests" className="gap-2"><Inbox className="h-4 w-4" aria-hidden="true" />Requests</TabsTrigger>
          <TabsTrigger value="guardian" className="gap-2"><Users className="h-4 w-4" aria-hidden="true" />Guardian consent</TabsTrigger>
          <TabsTrigger value="log" className="gap-2"><ScrollText className="h-4 w-4" aria-hidden="true" />Access log</TabsTrigger>
          <TabsTrigger value="breach" className="gap-2"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Breach readiness</TabsTrigger>
        </TabsList>
        <TabsContent value="requests"><RequestsPanel /></TabsContent>
        <TabsContent value="guardian"><GuardianPanel /></TabsContent>
        <TabsContent value="log"><AccessLogPanel /></TabsContent>
        <TabsContent value="breach"><BreachPanel /></TabsContent>
      </Tabs>
    </div>
  );
}

// ── Requests ────────────────────────────────────────────────────────────────

function RequestsPanel() {
  const { toast } = useToast();
  const [filter, setFilter] = React.useState<'open' | 'all'>('open');
  const [rows, setRows] = React.useState<DeskRequest[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState<DeskRequest | null>(null);

  const load = React.useCallback(async () => {
    setRows(null);
    const res = await listDataRequests(filter).catch(() => ({ success: false, error: 'Could not load requests.' } as const));
    if (res.success) { setRows(res.data || []); setError(null); } else { setRows([]); setError(res.error || 'Could not load requests.'); }
  }, [filter]);
  React.useEffect(() => { load(); }, [load]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>User requests and complaints</CardTitle>
          <CardDescription>Reply within {REQUEST_TARGET_DAYS} days (target); the legal limit is {REQUEST_MAX_DAYS} days.</CardDescription>
        </div>
        <div className="flex gap-2">
          <Select value={filter} onValueChange={(v) => setFilter(v as 'open' | 'all')}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="open">Open</SelectItem><SelectItem value="all">All</SelectItem></SelectContent>
          </Select>
          <Button variant="outline" size="icon" onClick={load} aria-label="Refresh"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
        {rows === null ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No {filter === 'open' ? 'open ' : ''}requests.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Request</TableHead><TableHead>From</TableHead><TableHead>Received</TableHead><TableHead>Deadline</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const d = deadlines(r.createdAt);
                  const open = r.status === 'Open' || r.status === 'In Progress';
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="max-w-[260px]">
                        <p className="font-medium">{labelOf(r.type)}</p>
                        {r.details && <p className="text-xs text-muted-foreground line-clamp-2">{r.details}</p>}
                      </TableCell>
                      <TableCell>
                        <p className="text-sm">{r.userName}</p>
                        <p className="text-xs text-muted-foreground">{[r.userCode, r.userRole].filter(Boolean).join(' · ')}</p>
                      </TableCell>
                      <TableCell className="text-sm">{formatDate(r.createdAt)}</TableCell>
                      <TableCell className="text-sm">
                        {!open ? '—' : d.toLimit < 0 ? <Badge variant="destructive">Overdue by {-d.toLimit}d</Badge>
                          : d.toTarget < 0 ? <Badge className="bg-amber-500 text-black">{d.toLimit}d to legal limit</Badge>
                          : <span>{d.toTarget}d left</span>}
                      </TableCell>
                      <TableCell><Badge variant="outline">{r.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant={open ? 'default' : 'outline'} onClick={() => setActive(r)}>{open ? 'Handle' : 'View'}</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {active && (
        <HandleRequestDialog
          request={active}
          onClose={() => setActive(null)}
          onDone={(msg) => { toast({ title: 'Saved', description: msg }); setActive(null); load(); }}
        />
      )}
    </Card>
  );
}

function HandleRequestDialog({ request, onClose, onDone }: { request: DeskRequest; onClose: () => void; onDone: (msg: string) => void }) {
  const { toast } = useToast();
  const [reply, setReply] = React.useState(request.response || '');
  const [busy, setBusy] = React.useState(false);
  const [retainUntil, setRetainUntil] = React.useState(defaultRetainUntil());
  const open = request.status === 'Open' || request.status === 'In Progress';
  const erasable = open && (request.type === 'erasure' || request.type === 'withdraw_consent') && !request.accountErased;

  const run = async (fn: () => Promise<{ success: boolean; error?: string; message?: string }>) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res.success) onDone(res.message || 'Done.');
      else toast({ variant: 'destructive', title: 'Not saved', description: res.error });
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{labelOf(request.type)}</DialogTitle>
          <DialogDescription>
            From {request.userName}{request.userEmail ? ` (${request.userEmail})` : ''} · received {formatDate(request.createdAt)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          {request.details && <p className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-3">{request.details}</p>}
          {request.type === 'access' && <p className="text-muted-foreground">The user can download everything themselves from Settings. Reply with a summary or confirm they have done so.</p>}
          {request.type === 'correction' && <p className="text-muted-foreground">Make the correction in the student / staff record, then reply.</p>}

          {erasable && (
            <section className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
              <p className="flex items-center gap-2 font-semibold"><Eraser className="h-4 w-4" aria-hidden="true" />Erase personal data</p>
              <p className="text-muted-foreground">
                Blocks sign-in and deletes contact details, address, guardian details, photo, resume, classroom posts and notifications now.
                Marks, attendance, fee and payment records are kept only until the date below (set by institution policy and the laws
                that apply to academic and tax records), then deleted automatically.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="retain-until">Delete remaining records on</Label>
                  <Input id="retain-until" type="date" min={todayInInstitution()} value={retainUntil} onChange={(e) => setRetainUntil(e.target.value)} />
                </div>
                <Button variant="destructive" disabled={busy} onClick={() => run(() => eraseAccountData(request.id, retainUntil, reply))} className="gap-2">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Erase and complete
                </Button>
              </div>
            </section>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reply">Reply to the user {open ? '(shown to them in Settings)' : ''}</Label>
            <Textarea id="reply" rows={4} maxLength={4000} value={reply} disabled={!open} onChange={(e) => setReply(e.target.value)} />
          </div>
        </div>

        {open && (
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" disabled={busy} onClick={() => run(() => respondToDataRequest(request.id, 'In Progress', reply))}>Mark in progress</Button>
            <Button variant="outline" disabled={busy} onClick={() => run(() => respondToDataRequest(request.id, 'Rejected', reply))}>Reject with reason</Button>
            <Button disabled={busy} onClick={() => run(() => respondToDataRequest(request.id, 'Completed', reply))}>Complete</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Guardian consent ────────────────────────────────────────────────────────

function GuardianPanel() {
  const { toast } = useToast();
  const empty = { collegeId: '', name: '', relation: '', contact: '', verificationNote: '' };
  const [form, setForm] = React.useState(empty);
  const [confirmed, setConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed) { toast({ variant: 'destructive', title: 'Please confirm the verification' }); return; }
    setBusy(true);
    try {
      const { collegeId, ...guardian } = form;
      const res = await recordGuardianConsentForStudent(collegeId, guardian);
      if (res.success) { toast({ title: 'Consent recorded', description: res.message }); setForm(empty); setConfirmed(false); }
      else toast({ variant: 'destructive', title: 'Not recorded', description: res.error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record a parent / guardian’s consent</CardTitle>
        <CardDescription>
          For a student under {AGE_OF_MAJORITY} (DPDP Act s.9). Until this is recorded the student cannot use the portal. New students under
          {' '}{AGE_OF_MAJORITY} can also have it recorded when they are added.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid max-w-2xl grid-cols-1 gap-4 md:grid-cols-2">
          <Field id="gc-id" label="Student college ID" value={form.collegeId} onChange={set('collegeId')} />
          <Field id="gc-name" label="Parent / guardian name" value={form.name} onChange={set('name')} />
          <Field id="gc-rel" label="Relation" value={form.relation} onChange={set('relation')} />
          <Field id="gc-contact" label="Phone or email" value={form.contact} onChange={set('contact')} />
          <div className="md:col-span-2"><Field id="gc-verify" label="How identity and consent were verified" value={form.verificationNote} onChange={set('verificationNote')} /></div>
          <label className="md:col-span-2 flex items-start gap-3 text-sm cursor-pointer">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>The parent / guardian was shown the privacy notice, gave consent, and I verified their identity.</span>
          </label>
          <div className="md:col-span-2"><Button type="submit" disabled={busy} className="gap-2">{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Record consent</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

function Field({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={onChange} maxLength={id === 'gc-verify' ? 500 : 120} required />
    </div>
  );
}

// ── Access log ──────────────────────────────────────────────────────────────

function AccessLogPanel() {
  const [rows, setRows] = React.useState<AccessLogEntry[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [userId, setUserId] = React.useState('');
  const [action, setAction] = React.useState('');

  const load = React.useCallback(async () => {
    setRows(null);
    const res = await getAccessLog({ userId: userId.trim() || undefined, action: action.trim() || undefined })
      .catch(() => ({ success: false, error: 'Could not load the log.' } as const));
    if (res.success) { setRows(res.data || []); setError(null); } else { setRows([]); setError(res.error || 'Could not load the log.'); }
  }, [userId, action]);
  React.useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <CardHeader>
        <CardTitle>Who accessed or changed personal data</CardTitle>
        <CardDescription>Latest 300 entries. Kept for 2 years (the DPDP Rules require at least one). Viewing this log is itself logged.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5"><Label htmlFor="log-user">User id (actor or subject)</Label><Input id="log-user" value={userId} onChange={(e) => setUserId(e.target.value)} className="w-80" /></div>
          <div className="space-y-1.5"><Label htmlFor="log-action">Action starts with</Label><Input id="log-action" placeholder="e.g. student_profile" value={action} onChange={(e) => setAction(e.target.value)} className="w-56" /></div>
          <Button type="submit" variant="outline">Filter</Button>
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {rows === null ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>Action</TableHead><TableHead>Subject</TableHead><TableHead>IP</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs">{new Date(r.at).toLocaleString()}</TableCell>
                    <TableCell className="text-sm">{r.actorName || (r.actorId ? r.actorId.slice(0, 8) : 'System')}<span className="block text-xs text-muted-foreground">{r.actorRole}</span></TableCell>
                    <TableCell className="font-mono text-xs">{r.action}</TableCell>
                    <TableCell className="font-mono text-xs">{r.targetId ? `${r.targetType}:${r.targetId.slice(0, 8)}` : '—'}</TableCell>
                    <TableCell className="font-mono text-xs">{r.ip || '—'}</TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No entries.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── Breach readiness ────────────────────────────────────────────────────────

function BreachPanel() {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);
  const [mfaPerson, setMfaPerson] = React.useState('');
  const [mfaBusy, setMfaBusy] = React.useState(false);

  const reset2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Remove two-factor sign-in for this person? Only do this after confirming who they are.')) return;
    setMfaBusy(true);
    try {
      const res = await resetTwoFactorFor(mfaPerson);
      if (res.success) { toast({ title: 'Two-factor sign-in removed', description: res.message }); setMfaPerson(''); }
      else toast({ variant: 'destructive', title: 'Not done', description: res.error });
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setMfaBusy(false);
    }
  };

  const forcePasswordReset = async () => {
    setResetting(true);
    try {
      const res = await requirePasswordChangeForAll();
      if (res.success) toast({ title: 'New passwords required', description: res.message });
      else toast({ variant: 'destructive', title: 'Not done', description: res.error });
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setResetting(false);
      setConfirmReset(false);
    }
  };
  const owner = process.env.NEXT_PUBLIC_BREACH_OWNER_NAME || PRIVACY_CONTACT.officerName;

  const exportContacts = async () => {
    setBusy(true);
    try {
      const res = await exportBreachContactList();
      if (!res.success || !res.csv) { toast({ variant: 'destructive', title: 'Export failed', description: res.error }); return; }
      downloadText(res.csv, res.fileName || 'contact-list.csv', 'text/csv;charset=utf-8');
      toast({ title: `Exported ${res.count} contacts`, description: 'Store it offline and securely. This export has been logged.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>If personal data is exposed</CardTitle>
        <CardDescription>
          Any unauthorised access, accidental disclosure, sharing, change or loss of personal data is a breach under the DPDP Act,
          including an open admin page, a public file link or an email to the wrong list.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <p><span className="font-medium">Breach owner:</span> {owner}. They decide within hours whether an incident is a breach and send the notices.</p>
        <ol className="list-decimal space-y-2 pl-5">
          <li><span className="font-medium">Contain it</span>: revoke the leaked access, rotate keys or passwords, take the faulty page offline.</li>
          <li><span className="font-medium">Tell every affected user without delay</span>: what happened, what it means for them, what you are doing, what they should do, and who to contact.</li>
          <li><span className="font-medium">Tell the Data Protection Board without delay</span>: what happened, when, where, and the likely impact.</li>
          <li><span className="font-medium">Within {BREACH_REPORT_HOURS} hours, send the Board a detailed report</span>: cause, who did it if known, the fixes made, and the notices sent. More time is only allowed if requested in writing.</li>
          <li><span className="font-medium">Investigate with the access log</span> (Access log tab) and keep every record of the incident.</li>
        </ol>
        <p className="text-muted-foreground">The full runbook and ready-to-send notice templates are in <code className="font-mono text-xs">docs/privacy/BREACH_RESPONSE.md</code>.</p>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
          <div className="min-w-0 flex-1">
            <p className="font-medium">Contact list for notifying users</p>
            <p className="text-xs text-muted-foreground">Name, email, phone and role of every user, so you can email everyone from an ordinary mailbox even if this app is down. Download a fresh copy regularly and keep it offline.</p>
          </div>
          <Button variant="outline" onClick={exportContacts} disabled={busy} className="gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}Download CSV
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
          <div className="min-w-0 flex-1">
            <p className="font-medium">Require new passwords</p>
            <p className="text-xs text-muted-foreground">
              Every account except yours must choose a new password at its next sign-in. Use it if passwords may have leaked,
              and once after upgrading, to replace the guessable name + birthday passwords older versions gave out.
            </p>
          </div>
          <Button variant="outline" onClick={() => setConfirmReset(true)} disabled={resetting} className="gap-2">
            <KeyRound className="h-4 w-4" aria-hidden="true" />Require new passwords
          </Button>
        </div>
        <form onSubmit={reset2fa} className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="font-medium">Lost authenticator</p>
            <p className="text-xs text-muted-foreground">
              Removes someone’s two-factor sign-in so they can sign in with their password and set it up again. Confirm their
              identity first; this is recorded in the access log.
            </p>
            <Label htmlFor="mfa-person" className="sr-only">College / staff ID or email</Label>
            <Input id="mfa-person" placeholder="College / staff ID or email" value={mfaPerson} onChange={(e) => setMfaPerson(e.target.value)} className="max-w-sm" />
          </div>
          <Button type="submit" variant="outline" disabled={mfaBusy || !mfaPerson.trim()} className="gap-2">
            {mfaBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Reset two-factor
          </Button>
        </form>
        <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Make everyone set a new password?</AlertDialogTitle>
              <AlertDialogDescription>
                All students and staff except you will be asked for a new password the next time they sign in (and within about
                an hour for anyone already signed in). They sign in with their current password first. This is recorded in the access log.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={resetting}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={(e) => { e.preventDefault(); forcePasswordReset(); }} disabled={resetting}>
                {resetting ? 'Working…' : 'Require new passwords'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
