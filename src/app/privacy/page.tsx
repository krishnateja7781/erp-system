import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import {
  PRIVACY_NOTICE_VERSION, PRIVACY_CONTACT, DATA_INVENTORY, PROCESSORS, NEVER_DONE, REQUEST_TYPES,
  AGE_OF_MAJORITY, REQUEST_TARGET_DAYS, REQUEST_MAX_DAYS,
} from '@/lib/privacy/policy';

export const metadata: Metadata = {
  title: 'Privacy notice',
  description: 'How personal data is collected, used and protected, and your rights under the Digital Personal Data Protection Act, 2023.',
};

/**
 * Public privacy notice (DPDP Act s.5 and the DPDP Rules: itemised, plain-language,
 * self-contained, shown before data is collected). Generated from
 * src/lib/privacy/policy.ts so it always matches what the app really does.
 */
export default function PrivacyNoticePage() {
  const c = PRIVACY_CONTACT;
  const contactLine = [c.officerEmail && `email ${c.officerEmail}`, c.officerPhone && `phone ${c.officerPhone}`, c.postalAddress && `write to ${c.postalAddress}`]
    .filter(Boolean)
    .join(', ');

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
      <header className="mb-10">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight">Privacy notice</h1>
        <p className="mt-2 text-muted-foreground">
          {c.institution} · Version {PRIVACY_NOTICE_VERSION}
        </p>
        <p className="mt-4 leading-relaxed">
          This notice explains what personal data the student and staff portal collects, why, who can see it, how long it is
          kept, and how you can exercise your rights under India’s Digital Personal Data Protection Act, 2023 (DPDP Act) and the
          DPDP Rules, 2025. {c.institution} is the <strong>Data Fiduciary</strong>: it decides what data is collected and why.
        </p>
      </header>

      <Section title="1. What we collect and why">
        <p className="mb-4">We collect only what each purpose needs. Optional fields are marked as such in the forms.</p>
        <div className="space-y-4">
          {DATA_INVENTORY.map((cat) => (
            <article key={cat.id} className="rounded-xl border p-4">
              <h3 className="font-semibold">{cat.name}</h3>
              <ul className="mt-2 list-disc pl-5 text-sm">
                {cat.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-[8rem_1fr]">
                <dt className="font-medium text-muted-foreground">Why</dt><dd>{cat.purpose}</dd>
                <dt className="font-medium text-muted-foreground">Who sees it</dt><dd>{cat.whoSees}</dd>
                <dt className="font-medium text-muted-foreground">How long</dt><dd>{cat.retention}</dd>
              </dl>
            </article>
          ))}
        </div>
      </Section>

      <Section title="2. What we never do">
        <ul className="list-disc pl-5">{NEVER_DONE.map((n) => <li key={n}>{n}</li>)}</ul>
      </Section>

      <Section title="3. Students under 18">
        <p>
          Under the DPDP Act anyone under {AGE_OF_MAJORITY} is a child. A student under {AGE_OF_MAJORITY} cannot create an account
          themselves: the institution office registers them after a parent or lawful guardian gives verifiable consent, which is
          recorded with how it was verified. The parent or guardian can use every right below on the student’s behalf.
        </p>
      </Section>

      <Section title="4. Who else handles your data">
        <p className="mb-3">These service providers process data only on our instructions, under terms that require them to keep it secure and delete it when asked:</p>
        <ul className="space-y-2 text-sm">
          {PROCESSORS.map((p) => (
            <li key={p.name} className="rounded-lg border p-3">
              <span className="font-medium">{p.name}</span>: {p.role}. <span className="text-muted-foreground">Data: {p.data}.</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="5. How we protect it">
        <ul className="list-disc pl-5">
          <li>Every request checks not just that you are signed in, but that the record is yours or your role needs it.</li>
          <li>Database rules (row-level security) stop one user reading another’s data even if the app's code has a mistake.</li>
          <li>Passwords are stored only as salted hashes. Sign-in attempts are rate-limited.</li>
          <li>Access to personal data and changes to marks, fees and student records are logged and the logs kept for at least a year.</li>
          <li>If a breach happens, we tell affected users without delay and report it to the Data Protection Board within 72 hours.</li>
        </ul>
      </Section>

      <Section title="6. Your rights and how to use them">
        <p className="mb-3">
          Signed-in users can do all of this under <strong>Settings → Privacy &amp; your data</strong>, including downloading
          everything we hold about them. You can also contact the privacy officer below.
        </p>
        <ul className="space-y-2 text-sm">
          {REQUEST_TYPES.map((t) => (
            <li key={t.id} className="rounded-lg border p-3"><span className="font-medium">{t.label}.</span> {t.help}</li>
          ))}
          <li className="rounded-lg border p-3">
            <span className="font-medium">Nominate someone.</span> You may nominate a person to exercise these rights if you die or
            become unable to. Contact the privacy officer to register a nominee.
          </li>
        </ul>
        <p className="mt-3">
          We reply within {REQUEST_TARGET_DAYS} days and never later than {REQUEST_MAX_DAYS} days. Withdrawing consent is as easy as
          giving it and does not affect processing done before you withdrew.
        </p>
      </Section>

      <Section title="7. Questions and complaints">
        <p>
          <strong>{c.officerName}</strong>, {c.institution}
          {contactLine ? <>: {contactLine}.</> : '. Contact details are available from the institution office.'}
        </p>
        <p className="mt-3">
          If you are not satisfied with our reply, you may complain to the <strong>Data Protection Board of India</strong> through its
          official channels. You must first give us the chance to resolve it.
        </p>
      </Section>

      <Section title="8. Changes and languages">
        <p>
          When this notice changes in a way that matters, every user is shown the new version and asked to accept it again before
          continuing. This notice is in English; ask the privacy officer for a copy in any language listed in the Eighth Schedule to
          the Constitution of India.
        </p>
      </Section>

      <p className="mt-10 text-sm text-muted-foreground">
        <Link href="/login" className="text-primary hover:underline">Back to sign in</Link>
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <div className="leading-relaxed">{children}</div>
    </section>
  );
}
