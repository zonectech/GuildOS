/**
 * The loading screen: a pixel campus tower that builds itself floor by floor, from the ground up,
 * in the skyline's colours, with a blinking cursor. Still when reduced motion is on.
 */
const TOWER = [
  '...B...',
  '..BBB..',
  '.BBBBB.',
  '.BLBLB.',
  '.BBBBB.',
  '.BLBLB.',
  '.BBBBB.',
  '.BLBLB.',
  'BBBBBBB',
];
const COLOUR: Record<string, string> = { B: '#C5B3F5', L: '#CFE86A' };
const CELL = 14, GAP = 3;

export function PixelLoader({ label = 'Loading' }: { label?: string }) {
  const rows = TOWER.length;
  return (
    <div role="status" aria-live="polite" className="grid place-items-center bg-deep px-6 text-cream" style={{ minHeight: 'calc(100svh - var(--nav-h))' }}>
      <div className="flex flex-col items-center gap-7">
        <div aria-hidden="true" className="grid" style={{ gridTemplateColumns: `repeat(${TOWER[0].length}, ${CELL}px)`, gap: GAP }}>
          {TOWER.flatMap((row, y) => [...row].map((c, x) => (
            <span key={`${x}-${y}`} className={c === '.' ? '' : 'pixel-build'}
              style={c === '.' ? { width: CELL, height: CELL } : {
                width: CELL, height: CELL, background: COLOUR[c],
                // Bottom floor first, left to right, so the tower rises.
                animationDelay: `${((rows - 1 - y) * 7 + x) * 22}ms`,
              }} />
          )))}
        </div>
        <span aria-hidden="true" style={{ display: 'block', height: 4, width: 130, background: '#A58BE0' }} />
        <p className="font-mono text-[14px] font-semibold tracking-[.18em] uppercase">
          {label}<span className="pixel-cursor" aria-hidden="true">_</span>
        </p>
      </div>
    </div>
  );
}
