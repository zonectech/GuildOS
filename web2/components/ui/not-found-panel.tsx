import { Stamp } from '@/components/brand/stamp';
import { Band, PageHero } from '@/components/layout/page';
import { Btn } from '@/components/ui/bits';

/**
 * "There's nothing here": the 404 page, and pages whose link points at something that doesn't
 * exist (an event or community that was removed, a mistyped address). Always offers a way on.
 */
export function NotFoundPanel({ title = 'This page doesn’t exist', body = 'The link may be old or mistyped.', href = '/events', label = 'Browse events', secondary }: {
  title?: string; body?: string; href?: string; label?: string; secondary?: { href: string; label: string };
}) {
  return (
    <>
      <PageHero id="nf-h" eyebrow="404 · Nothing here" title={title} lead={body}
        actions={<><Btn href={href}>{label}</Btn>{secondary ? <Btn kind="secondary" href={secondary.href}>{secondary.label}</Btn> : null}</>}
        aside={<Stamp state="empty" label="Nothing here" size={150} tilt={-8} title="Nothing here" />} />
      <Band tone="sand" tight>
        <p className="eyebrow">Or try</p>
        <ul className="mt-4 flex flex-wrap gap-3">
          {[['/', 'Home'], ['/events', 'Events'], ['/communities', 'Communities'], ['/support', 'Support']].map(([h, l]) => <li key={h}><Btn kind="secondary" href={h}>{l}</Btn></li>)}
        </ul>
      </Band>
    </>
  );
}
