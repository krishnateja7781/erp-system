'use client';

import * as React from 'react';
import Link from 'next/link';
import { ShieldCheck, Download, Send, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { exportMyData, getMyPrivacyStatus, submitDataRequest, type MyPrivacyStatus } from '@/actions/privacy-actions';
import { PRIVACY_CONTACT, REQUEST_TYPES, REQUEST_TARGET_DAYS, REQUEST_MAX_DAYS, type RequestType } from '@/lib/privacy/policy';
import { formatDate } from '@/lib/utils';

const STATUS_STYLE: Record<string, string> = {
  Open: 'bg-blue-500/15 text-blue-600 border-blue-500/30',
  'In Progress': 'bg-amber-500/15 text-amber-700 border-amber-500/30',
  Completed: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
  Rejected: 'bg-slate-500/15 text-slate-600 border-slate-400/30',
};

/** Settings → Privacy & your data: the DPDP rights, usable without contacting anyone. */
export function PrivacyCenter() {
  const { toast } = useToast();
  const [status, setStatus] = React.useState<MyPrivacyStatus | null>(null);
  const [exporting, setExporting] = React.useState(false);
  const [type, setType] = React.useState<RequestType>('correction');
  const [details, setDetails] = React.useState('');
  const [sending, setSending] = React.useState(false);

  const load = React.useCallback(() => {
    getMyPrivacyStatus().then(setStatus).catch(() => setStatus(null));
  }, []);
  React.useEffect(load, [load]);

  const download = async () => {
    setExporting(true);
    try {
      const res = await exportMyData();
      if (!res.success || !res.json) {
        toast({ variant: 'destructive', title: 'Download failed', description: res.error });
        return;
      }
      const url = URL.createObjectURL(new Blob([res.json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName || 'my-data.json';
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Your data is downloading', description: 'Keep the file safe: it contains your personal information.' });
    } catch {
      toast({ variant: 'destructive', title: 'Download failed', description: 'Please try again.' });
    } finally {
      setExporting(false);
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await submitDataRequest(type, details);
      if (res.success) {
        toast({ title: 'Request sent', description: res.message });
        setDetails('');
        load();
      } else {
        toast({ variant: 'destructive', title: 'Could not send', description: res.error });
      }
    } catch {
      toast({ variant: 'destructive', title: 'Network error', description: 'Please try again.' });
    } finally {
      setSending(false);
    }
  };

  const selected = REQUEST_TYPES.find((t) => t.id === type);
  const labelOf = (t: RequestType) => REQUEST_TYPES.find((r) => r.id === t)?.label || t;

  return (
    <Card className="card-elevated">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2.5 text-base">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/20">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          Privacy &amp; your data
        </CardTitle>
        <CardDescription className="text-xs">
          Your rights under the Digital Personal Data Protection Act, 2023. Read the{' '}
          <Link href="/privacy" target="_blank" className="text-primary underline">privacy notice</Link>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/40 bg-muted/20 p-4">
          <div className="min-w-0 text-sm">
            <p className="font-medium">Consent</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {status?.acceptedAt
                ? `You accepted notice version ${status.acceptedVersion} on ${formatDate(status.acceptedAt)}.`
                : 'Accepted when you signed in.'}
            </p>
          </div>
          <Button variant="outline" onClick={download} disabled={exporting} className="gap-2">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            Download my data
          </Button>
        </div>

        <form onSubmit={send} className="space-y-3 rounded-xl border border-border/40 bg-muted/20 p-4">
          <div className="space-y-1.5">
            <Label htmlFor="privacy-request-type">Make a request</Label>
            <Select value={type} onValueChange={(v) => setType(v as RequestType)}>
              <SelectTrigger id="privacy-request-type"><SelectValue /></SelectTrigger>
              <SelectContent>{REQUEST_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            {selected && <p className="text-xs text-muted-foreground">{selected.help}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="privacy-request-details">Details {type === 'correction' || type === 'grievance' ? '' : '(optional)'}</Label>
            <Textarea id="privacy-request-details" value={details} maxLength={4000} rows={3} onChange={(e) => setDetails(e.target.value)}
              placeholder={type === 'correction' ? 'What is wrong, and what should it be?' : 'Anything we should know'} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">We reply within {REQUEST_TARGET_DAYS} days, never later than {REQUEST_MAX_DAYS}.</p>
            <Button type="submit" disabled={sending} className="gap-2">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}Send request
            </Button>
          </div>
        </form>

        {status && status.requests.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Your requests</p>
            <ul className="space-y-2">
              {status.requests.map((r) => (
                <li key={r.id} className="rounded-xl border border-border/40 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{labelOf(r.type)}</span>
                    <Badge variant="outline" className={STATUS_STYLE[r.status]}>{r.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Sent {formatDate(r.createdAt)}{r.resolvedAt ? ` · answered ${formatDate(r.resolvedAt)}` : ` · reply due by ${formatDate(r.dueAt)}`}
                  </p>
                  {r.response && <p className="mt-2 whitespace-pre-wrap">{r.response}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Questions or complaints: {PRIVACY_CONTACT.officerName}
          {PRIVACY_CONTACT.officerEmail ? <> · <a className="text-primary underline" href={`mailto:${PRIVACY_CONTACT.officerEmail}`}>{PRIVACY_CONTACT.officerEmail}</a></> : null}
          {PRIVACY_CONTACT.officerPhone ? ` · ${PRIVACY_CONTACT.officerPhone}` : ''}. If you are not satisfied with our reply, you can
          complain to the Data Protection Board of India.
        </p>
      </CardContent>
    </Card>
  );
}
