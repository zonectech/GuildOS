import Link from 'next/link';
import { Band, PageHero } from '@/components/layout/page';
import { SUPPORT_EMAIL, type LegalSection } from '@/lib/legal';

type LegalPageProps = { current: 'terms' | 'privacy' | 'rules' | 'support'; title: string; updated?: string; sections?: readonly LegalSection[] };

const tabs = [['terms', 'Terms'], ['privacy', 'Privacy'], ['rules', 'Community rules'], ['support', 'Help']] as const;

export function LegalPage({ current, title, updated, sections }: LegalPageProps) {
  return (
    <>
      <PageHero compact width="narrow" id="legal-h" eyebrow="Help" title={<>{title}<em>.</em></>} lead={updated ? `Last updated ${updated}` : 'Answers to the questions students and organizers ask most.'} />
      <div className="light border-b-2 border-night bg-cream text-night">
        <nav aria-label="Help pages" className="shell-w no-bar flex gap-6 overflow-x-auto">
          {tabs.map(([path, label]) => <Link key={path} href={'/' + path} aria-current={current === path ? 'page' : undefined} className={`relative shrink-0 py-4 font-mono text-[12.5px] ${current === path ? 'font-semibold text-night after:absolute after:inset-x-0 after:bottom-0 after:h-[4px] after:bg-red' : 'text-[#5B4F78] hover:text-night hover:underline hover:underline-offset-[6px]'}`}>{label}</Link>)}
        </nav>
      </div>
      <Band width="narrow" tight inner="flex flex-col gap-6 pb-16">
  {sections?.map((section) => <section key={section.title} className="flex flex-col gap-2 border-b border-line pb-5"><h2 className="text-[16px] font-extrabold">{section.title}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph} className="text-[16px] leading-7 text-muted">{paragraph}</p>)}</section>)}
        {SUPPORT_EMAIL ? <p className="text-[15px] text-muted">Questions? Email <a className="font-semibold text-green-text hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p> : null}
      </Band>
    </>
  );
}
