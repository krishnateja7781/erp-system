'use client';

import * as React from 'react';
import { IndianRupee, Plus, Pencil, Trash2, Loader2, Info } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { getFeeStructures, saveFeeStructure, deleteFeeStructure, type FeeStructureRow } from '@/actions/fee-actions';
import { PROGRAMS } from '@/lib/academic-codes';

const ALL = '__all__';
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

type Draft = { id?: string; program: string; feeType: 'college' | 'hostel'; studyYear: string; amount: string };
const emptyDraft: Draft = { program: ALL, feeType: 'college', studyYear: ALL, amount: '' };

/** Lets fee staff set the amounts students are billed (fee_structures), without SQL. */
export function FeeStructureManager() {
  const { toast } = useToast();
  const [rows, setRows] = React.useState<FeeStructureRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [toDelete, setToDelete] = React.useState<FeeStructureRow | null>(null);

  const load = React.useCallback(async () => {
    const res = await getFeeStructures().catch(() => ({ success: false, error: 'Could not load fee amounts.' } as const));
    if (res.success) { setRows(res.data || []); setError(null); } else { setRows([]); setError(res.error || 'Could not load fee amounts.'); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const openEdit = (r: FeeStructureRow) =>
    setDraft({ id: r.id, program: r.program ?? ALL, feeType: r.feeType, studyYear: r.studyYear ? String(r.studyYear) : ALL, amount: String(r.amount) });

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await saveFeeStructure({
        program: draft.program === ALL ? null : draft.program,
        feeType: draft.feeType,
        studyYear: draft.studyYear === ALL ? null : Number(draft.studyYear),
        amount: Number(draft.amount),
      });
      if (res.success) { toast({ title: 'Fee amount saved', description: res.message }); setDraft(null); load(); }
      else toast({ variant: 'destructive', title: 'Not saved', description: res.error });
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    const res = await deleteFeeStructure(toDelete.id).catch(() => ({ success: false, error: 'Network error.' } as const));
    if (res.success) { toast({ title: 'Removed', description: res.message }); load(); }
    else toast({ variant: 'destructive', title: 'Not removed', description: res.error });
    setToDelete(null);
  };

  const describe = (r: Pick<FeeStructureRow, 'program' | 'studyYear'>) =>
    `${r.program ?? 'All programs'} · ${r.studyYear ? `Year ${r.studyYear}` : 'All years'}`;

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-green-600 to-emerald-500 p-6 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <IndianRupee className="h-8 w-8" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Fee Amounts</h1>
            <p className="text-white/80 text-sm mt-1">The amounts students are billed each year of study.</p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Amounts</CardTitle>
            <CardDescription>The most specific row wins: program + year, then program, then year, then the all-programs row.</CardDescription>
          </div>
          <Button onClick={() => setDraft({ ...emptyDraft })} className="gap-2"><Plus className="h-4 w-4" aria-hidden="true" />Add amount</Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {rows === null ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
          ) : rows.length === 0 ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              No fee amounts are set, so <strong>nobody is being billed</strong>. Add at least an all-programs college fee
              (and a hostel fee if you have hostels).
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Fee</TableHead><TableHead>Applies to</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><Badge variant="outline" className="capitalize">{r.feeType}</Badge></TableCell>
                    <TableCell>{describe(r)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{inr(r.amount)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(r)} aria-label={`Edit ${r.feeType} fee for ${describe(r)}`}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => setToDelete(r)} aria-label={`Remove ${r.feeType} fee for ${describe(r)}`}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
            Saving bills any student who has no fee yet for their current year. Bills already issued keep their amount; change a
            student’s bill from the Fees page if needed.
          </p>
        </CardContent>
      </Card>

      <Dialog open={!!draft} onOpenChange={(o) => { if (!o) setDraft(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit fee amount' : 'Add fee amount'}</DialogTitle>
            <DialogDescription>Leave program or year as “All” to apply it more widely.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="grid gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="fs-type">Fee</Label>
                <Select value={draft.feeType} onValueChange={(v) => setDraft({ ...draft, feeType: v as Draft['feeType'] })} disabled={!!draft.id}>
                  <SelectTrigger id="fs-type"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="college">College fee</SelectItem><SelectItem value="hostel">Hostel fee</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fs-program">Program</Label>
                <Select value={draft.program} onValueChange={(v) => setDraft({ ...draft, program: v })} disabled={!!draft.id}>
                  <SelectTrigger id="fs-program"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-64">
                    <SelectItem value={ALL}>All programs</SelectItem>
                    {PROGRAMS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fs-year">Year of study</Label>
                <Select value={draft.studyYear} onValueChange={(v) => setDraft({ ...draft, studyYear: v })} disabled={!!draft.id}>
                  <SelectTrigger id="fs-year"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All years</SelectItem>
                    {[1, 2, 3, 4, 5, 6].map((y) => <SelectItem key={y} value={String(y)}>Year {y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fs-amount">Amount (₹)</Label>
                <Input id="fs-amount" type="number" inputMode="numeric" min={0} step="1" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving || !draft?.amount} className="gap-2">{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this fee amount?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete ? `${toDelete.feeType} fee, ${describe(toDelete)}: ${inr(toDelete.amount)}. ` : ''}
              New bills will use the next most general amount, or none. Bills already issued are not changed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
