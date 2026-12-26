import Link from 'next/link';
import { Band, PageHero } from '@/components/layout/page';
import { SUPPORT_EMAIL, type LegalSection } from '@/lib/legal';

type LegalPageProps = { current: 'terms' | 'privacy' | 'rules' | 'support'; title: string; updated?: string; sections?: readonly LegalSection[] };

const tabs = [['terms', 'Terms'], ['privacy', 'Privacy'], ['rules', 'Community rules'], ['support', 'Support']] as const;

export function LegalPage({ current, title, updated, sections }: LegalPageProps) {
  return (
    <>
      <PageHero compact width="narrow" id="legal-h" eyebrow="Help" title={<>{title}<em>.</em></>} lead={updated ? `Last updated ${updated}` : 'Answers to the questions students and organizers ask most.'} />
      <div className="light border-b-2 border-night bg-cream text-night">
        <nav aria-label="Help pages" className="shell-w no-bar flex gap-6 overflow-x-auto">
          {tabs.map(([path, label]) => <Link key={path} href={'/' + path} aria-current={current === path ? 'page' : undefined} className={`relative shrink-0 py-4 font-mono text-[12.5px] ${current === path ? 'font-bold text-night after:absolute after:inset-x-0 after:bottom-0 after:h-[4px] after:bg-red' : 'text-[#5B4F78] hover:text-night hover:underline hover:underline-offset-[6px]'}`}>{label}</Link>)}
        </nav>
      </div>
      <Band width="narrow" tight inner="flex flex-col gap-6 pb-16">
  {sections?.map((section) => <section key={section.title} className="flex flex-col gap-2 border-b border-line pb-5"><h2 className="text-[19px] font-extrabold">{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph} className="text-[15px] leading-7 text-muted">{paragraph}</p>)}</section>)}
        {current === 'support' ? <SupportFaq /> : null}
        {SUPPORT_EMAIL ? <p className="text-[14px] text-muted">Questions? Email <a className="font-semibold text-green-text hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p> : null}
      </Band>
    </>
  );
}

function SupportFaq() {
  const faqs = [
    { q: 'I can’t log in to my account', a: 'Use “Forgot password” on the login page to reset it. If your email was never verified, sign in and we will offer to send a new verification link.' },
    { q: 'I attended an event but didn’t get a certificate', a: 'Certificates go out after the organizer finalizes attendance, and only if the event offers one. Some events also ask you to scan out at the end: if you left without scanning out, your attendance may not count. Contact the organizer through the event page.' },
    { q: 'How do I verify a certificate someone shared with me?', a: 'Every certificate has its own link and QR code. Opening it shows the live verification page. If the certificate was revoked, the page says so.' },
    { q: 'How do I start a community?', a: 'Open Communities and choose Request to create one. Our team reviews each new community once. After that you can run events with no more approval.' },
  ];
  return <div className="flex flex-col gap-5">{faqs.map((faq) => <section key={faq.q} className="flex flex-col gap-1.5 border-b border-line pb-4"><h2 className="text-[17px] font-extrabold">{faq.q}</h2><p className="text-[15px] leading-7 text-muted">{faq.a}</p></section>)}<p className="text-[14px] text-muted">To tell us what to fix or add, <Link className="font-semibold text-green-text hover:underline" href="/feedback?from=/support">send feedback</Link>.</p></div>;
}
