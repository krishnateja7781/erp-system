

'use client';
import { PROGRAMS, BRANCHES, previewStudentId } from '@/lib/academic-codes';

import *
  as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import * as z from 'zod';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Loader2, UserPlus, Users } from 'lucide-react';
import { isMinor, AGE_OF_MAJORITY } from '@/lib/privacy/policy';
import { createStudentAccount, updateStudent } from '@/actions/student-actions';
import type { Student } from '@/lib/types';

const programs = [...PROGRAMS];
const branches: Record<string, string[]> = { ...BRANCHES };
const years = ["1", "2", "3", "4", "5"];
const semesters = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];
const studentStatuses = ["Active", "Inactive", "Graduated", "Pending Approval", "Suspended", "Dropped Out"];
const studentTypes = ["Day Scholar", "Hosteler"];
const studentGenders = ["Male", "Female", "Other"];

const addStudentFormSchema = z.object({
  firstName: z.string().min(2, { message: "First name must be at least 2 characters." }).trim(),
  lastName: z.string().min(1, { message: "Last name is required." }).trim(),
  email: z.string().email({ message: "Please enter a valid email address." }).trim(),
  dob: z.string().refine((date) => {
    if (!date) return false;
    const parsedDate = new Date(date);
    return !isNaN(parsedDate.getTime()) && parsedDate < new Date();
  }, { message: "Please enter a valid date of birth (must be in the past)." }),
  gender: z.enum(["Male", "Female", "Other"], { error: "Please select a gender." }),
  program: z.string({ error: "Please select a program." }),
  branch: z.string({ error: "Please select a branch." }),
  year: z.string({ error: "Please select a year." }),
  semester: z.string({ error: "Please select a semester." }),
  batch: z.string().min(4, { message: "Batch (e.g., 2024 or 2024-2028) is required." })
    .regex(/^(\d{4}|\d{4}-\d{4})$/, { message: "Batch must be YYYY or YYYY-YYYY format." }),
  status: z.string({ error: "Please select a status." }),
  type: z.string({ error: "Please select student type." }),
  phone: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  address: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  emergencyContactName: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  emergencyContactPhone: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  emergencyContactAddress: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  displayCollegeId: z.string().optional(),
  displayPassword: z.string().optional(),
});

export type AddStudentFormValues = Omit<z.infer<typeof addStudentFormSchema>, 'displayCollegeId' | 'displayPassword'>;

interface AddStudentDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
  initialData?: Student | null;
}

const defaultBatchYear = new Date().getFullYear();

export function AddStudentDialog({ isOpen, onOpenChange, onSave, initialData }: AddStudentDialogProps) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = React.useState(false);
  const isEditMode = !!initialData;

  const form = useForm<z.input<typeof addStudentFormSchema>, unknown, z.output<typeof addStudentFormSchema>>({
    resolver: zodResolver(addStudentFormSchema),
  });

  const { watch, setValue, reset } = form;

  const watchedProgram = watch("program");
  const watchedDob = watch("dob");
  // DPDP Act s.9: a student under 18 needs a parent / guardian's verifiable consent, recorded at admission.
  const needsGuardian = !isEditMode && isMinor(watchedDob);
  const emptyGuardian = { name: '', relation: '', contact: '', verificationNote: '' };
  const [guardian, setGuardian] = React.useState(emptyGuardian);
  const [guardianConfirmed, setGuardianConfirmed] = React.useState(false);
  React.useEffect(() => {
    if (isOpen) { setGuardian(emptyGuardian); setGuardianConfirmed(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  const watchedBranch = watch("branch");
  const watchedBatch = watch("batch");

  React.useEffect(() => {
    const programBranches = watchedProgram ? branches[watchedProgram] : [];
    setValue("branch", programBranches.includes(form.getValues("branch")) ? form.getValues("branch") : "");
  }, [watchedProgram, form, setValue]);

  React.useEffect(() => {
    if (isOpen) {
      if (isEditMode && initialData) {
        const [firstName, ...lastNameParts] = initialData.name?.split(' ') || ['', ''];
        reset({
          firstName,
          lastName: lastNameParts.join(' '),
          email: initialData.email || '',
          dob: initialData.dob || '',
          gender: (initialData.gender as any) || "",
          program: initialData.program || "",
          branch: initialData.branch || "",
          year: initialData.year?.toString() || "",
          semester: initialData.semester?.toString() || "",
          batch: initialData.batch ? String(initialData.batch) : `${defaultBatchYear}-${defaultBatchYear + 4}`,
          status: initialData.status || "Active",
          type: initialData.type || "Day Scholar",
          phone: initialData.phone || '',
          address: initialData.address || '',
          emergencyContactName: initialData.emergencyContact?.name || '',
          emergencyContactPhone: initialData.emergencyContact?.phone || '',
          emergencyContactAddress: initialData.emergencyContact?.address || '',
        });
      } else {
        reset({
          firstName: '', lastName: '', email: '', dob: '',
          program: undefined, branch: undefined, year: undefined, semester: undefined,
          gender: undefined,
          batch: `${defaultBatchYear}-${defaultBatchYear + 4}`,
          status: "Active", type: "Day Scholar", phone: '', address: '',
          emergencyContactName: '', emergencyContactPhone: '', emergencyContactAddress: '',
          displayCollegeId: 'Auto-generated', displayPassword: 'Auto-generated',
        });
      }
    }
  }, [isOpen, initialData, isEditMode, reset]);


  async function onSubmit(values: z.infer<typeof addStudentFormSchema>) {
    if (needsGuardian) {
      const missing = !guardian.name.trim() || !guardian.relation.trim() || !guardian.contact.trim() || guardian.verificationNote.trim().length < 5;
      if (missing || !guardianConfirmed) {
        toast({ variant: 'destructive', title: 'Guardian consent needed', description: `This student is under ${AGE_OF_MAJORITY}. Fill in the parent / guardian consent section and confirm it.` });
        return;
      }
    }
    setIsLoading(true);
    const batchYearOnly = values.batch.split('-')[0];
    const formValues: AddStudentFormValues = { ...values, batch: batchYearOnly };

    try {
      let result;
      if (isEditMode && initialData) {
        result = await updateStudent(initialData.id, formValues);
      } else {
        result = await createStudentAccount(needsGuardian ? { ...formValues, guardian } : formValues);
      }

      if (result.success) {
        toast({
          title: isEditMode ? "Update Successful" : "Student Added Successfully",
          description: (isEditMode ? `${values.firstName} ${values.lastName}'s profile has been saved.` : `${values.firstName} ${values.lastName} (ID: ${(result as any).studentId}, Temporary password: ${(result as any).password}) has been added. They must change it at first login.`),
          duration: isEditMode ? 4000 : 30000,
        });
        onSave();
        onOpenChange(false);
      } else {
        toast({
          variant: "destructive",
          title: isEditMode ? "Update Failed" : "Failed to Add Student",
          description: result.error || "An unknown error occurred on the server.",
        });
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Operation Failed",
        description: error.message || "An unexpected error occurred.",
      });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !isLoading && onOpenChange(open)}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{isEditMode ? 'Edit Student Profile' : 'Add New Student'}</DialogTitle>
          <DialogDescription>
            {isEditMode ? `Editing profile for ${initialData?.name} (${initialData?.collegeId}).` : 'Enter details for the new student.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-grow overflow-y-auto pr-2 py-4">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" id="student-form">
              {!isEditMode && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                  <FormField
                    control={form.control}
                    name="displayCollegeId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>College ID (Example)</FormLabel>
                        <FormControl><Input placeholder="Auto-generated" {...field} value={watchedProgram && watchedBranch ? `${previewStudentId(watchedProgram, watchedBranch, watchedBatch)} (next serial assigned on save)` : 'Select program and branch'} readOnly className="bg-muted/50" /></FormControl>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="displayPassword"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Password</FormLabel>
                        <FormControl><Input {...field} readOnly className="bg-muted/50" /></FormControl>
                        <FormDescription>A random temporary password is shown after saving. The student must change it at first login.</FormDescription>
                      </FormItem>
                    )}
                  />
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                <FormField control={form.control} name="firstName" render={({ field }) => (<FormItem><FormLabel>First Name *</FormLabel><FormControl><Input placeholder="Enter first name" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="lastName" render={({ field }) => (<FormItem><FormLabel>Last Name *</FormLabel><FormControl><Input placeholder="Enter last name" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="email" render={({ field }) => (<FormItem><FormLabel>Email Address *</FormLabel><FormControl><Input type="email" placeholder="student@example.com" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="dob" render={({ field }) => (<FormItem><FormLabel>Date of Birth *</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="gender" render={({ field }) => (<FormItem><FormLabel>Gender *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger></FormControl><SelectContent>{studentGenders.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />

                <FormField control={form.control} name="program" render={({ field }) => (<FormItem><FormLabel>Program *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select program" /></SelectTrigger></FormControl><SelectContent>{programs.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="branch" render={({ field }) => (<FormItem><FormLabel>Branch *</FormLabel><Select onValueChange={field.onChange} value={field.value} disabled={!watchedProgram || (branches[watchedProgram] || []).length === 0}><FormControl><SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger></FormControl><SelectContent>{(branches[watchedProgram] || []).map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="year" render={({ field }) => (<FormItem><FormLabel>Current Year *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select year" /></SelectTrigger></FormControl><SelectContent>{years.map(y => <SelectItem key={y} value={y}>Year {y}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="semester" render={({ field }) => (<FormItem><FormLabel>Current Semester *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select semester" /></SelectTrigger></FormControl><SelectContent className="max-h-48">{semesters.map(s => <SelectItem key={s} value={s}>Semester {s}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="batch" render={({ field }) => (<FormItem><FormLabel>Batch *</FormLabel><FormControl><Input placeholder="YYYY or YYYY-YYYY" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="status" render={({ field }) => (<FormItem><FormLabel>Status *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger></FormControl><SelectContent>{studentStatuses.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="type" render={({ field }) => (<FormItem><FormLabel>Accommodation Type *</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger></FormControl><SelectContent>{studentTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>)} />
              </div>

              <h3 className="text-lg font-semibold pt-4 border-t mt-6">Additional Information (Optional)</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                <FormField control={form.control} name="phone" render={({ field }) => (<FormItem><FormLabel>Phone Number</FormLabel><FormControl><Input type="tel" placeholder="Enter phone number" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="address" render={({ field }) => (<FormItem className="md:col-span-2"><FormLabel>Address</FormLabel><FormControl><Input placeholder="Enter full address" {...field} /></FormControl><FormMessage /></FormItem>)} />
              </div>

              <h4 className="text-md font-semibold pt-2">Emergency Contact Details</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                <FormField control={form.control} name="emergencyContactName" render={({ field }) => (<FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="Contact Name" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="emergencyContactPhone" render={({ field }) => (<FormItem><FormLabel>Phone</FormLabel><FormControl><Input type="tel" placeholder="Contact Phone" {...field} /></FormControl><FormMessage /></FormItem>)} />
                <FormField control={form.control} name="emergencyContactAddress" render={({ field }) => (<FormItem className="md:col-span-2"><FormLabel>Address</FormLabel><FormControl><Input placeholder="Contact Address" {...field} /></FormControl><FormMessage /></FormItem>)} />
              </div>

              {needsGuardian && (
                <section aria-labelledby="guardian-consent-heading" className="mt-6 space-y-4 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                  <h3 id="guardian-consent-heading" className="flex items-center gap-2 text-lg font-semibold">
                    <Users className="h-5 w-5 text-amber-600" aria-hidden="true" />Parent / guardian consent *
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    This student is under {AGE_OF_MAJORITY}. Under the DPDP Act their parent or lawful guardian must give verifiable consent
                    before their data is processed. Record who consented and how you verified it.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                    <GuardianInput id="g-name" label="Parent / guardian name" value={guardian.name} onChange={(v) => setGuardian((g) => ({ ...g, name: v }))} />
                    <GuardianInput id="g-rel" label="Relation (e.g. Father, Mother, Legal guardian)" value={guardian.relation} onChange={(v) => setGuardian((g) => ({ ...g, relation: v }))} />
                    <GuardianInput id="g-contact" label="Phone or email" value={guardian.contact} onChange={(v) => setGuardian((g) => ({ ...g, contact: v }))} />
                    <GuardianInput id="g-verify" label="How it was verified" placeholder="e.g. Signed consent form, ID sighted at admission desk" value={guardian.verificationNote} onChange={(v) => setGuardian((g) => ({ ...g, verificationNote: v }))} />
                  </div>
                  <label className="flex items-start gap-3 text-sm cursor-pointer">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={guardianConfirmed} onChange={(e) => setGuardianConfirmed(e.target.checked)} />
                    <span>I confirm the parent / guardian was shown the privacy notice and gave their consent, and that I verified their identity.</span>
                  </label>
                </section>
              )}
            </form>
          </Form>
        </div>
        <DialogFooter className="flex-shrink-0 border-t pt-4">
          <DialogClose asChild><Button type="button" variant="outline" disabled={isLoading}>Cancel</Button></DialogClose>
          <Button type="submit" form="student-form" disabled={isLoading} className="gap-2">
            {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {isLoading ? 'Saving...' : (isEditMode ? 'Save Changes' : 'Add Student')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GuardianInput({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <Input id={id} value={value} placeholder={placeholder} maxLength={id === 'g-verify' ? 500 : 120} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
