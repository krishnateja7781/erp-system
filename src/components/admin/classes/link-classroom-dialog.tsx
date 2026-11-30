'use client';

import * as React from 'react';
import { Loader2, Link2, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { getAllClassrooms, linkClassroomToClass, unlinkClassroomFromClass } from '@/actions/class-actions';

interface LinkClassroomDialogProps {
  target: { id: string; courseName: string; section: string; classroomId?: string | null; classroomName?: string | null } | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Links an online classroom to a class (course + section), so staff can open it from the class list. */
export function LinkClassroomDialog({ target, onClose, onSaved }: LinkClassroomDialogProps) {
  const { toast } = useToast();
  const [classrooms, setClassrooms] = React.useState<{ id: string; name: string; subject: string; section: string }[] | null>(null);
  const [selected, setSelected] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!target) return;
    setSelected(target.classroomId || '');
    setClassrooms(null);
    getAllClassrooms().then(setClassrooms).catch(() => setClassrooms([]));
  }, [target]);

  const run = async (action: () => Promise<{ success: boolean; message?: string; error?: string }>) => {
    setBusy(true);
    try {
      const res = await action();
      if (res.success) { toast({ title: 'Saved', description: res.message }); onSaved(); onClose(); }
      else toast({ variant: 'destructive', title: 'Not saved', description: res.error });
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Link classroom</DialogTitle>
          <DialogDescription>{target ? `${target.courseName}, section ${target.section}` : ''}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="classroom-select">Classroom</Label>
          {classrooms === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading classrooms…</div>
          ) : classrooms.length === 0 ? (
            <p className="text-sm text-muted-foreground">No classrooms yet. Teachers create classrooms from their Classrooms page.</p>
          ) : (
            <Select value={selected} onValueChange={setSelected}>
              <SelectTrigger id="classroom-select"><SelectValue placeholder="Choose a classroom" /></SelectTrigger>
              <SelectContent className="max-h-64">
                {classrooms.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{[c.name, c.subject, c.section].filter(Boolean).join(' · ')}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          {target?.classroomId && (
            <Button variant="outline" disabled={busy} onClick={() => run(() => unlinkClassroomFromClass(target.id))} className="gap-2">
              <Unlink className="h-4 w-4" aria-hidden="true" />Unlink
            </Button>
          )}
          <Button disabled={busy || !selected || selected === target?.classroomId} onClick={() => target && run(() => linkClassroomToClass(target.id, selected))} className="gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}Link
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
