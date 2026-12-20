import { ICON_COLOURS, ICONS, type IconName } from './pixels';

/** A 9×9 pixel stamp icon. Locked icons are drawn as a faint ink silhouette. */
export function PixelIcon({ name, locked, className = '' }: { name: IconName; locked?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 90 90" aria-hidden="true" className={`block h-auto w-full ${className}`}>
      {ICONS[name].flatMap((row, y) => [...row].map((c, x) => (ICON_COLOURS[c]
        ? <rect key={`${x}-${y}`} x={x * 10 + 0.5} y={y * 10 + 0.5} width="9" height="9" fill={locked ? 'currentColor' : ICON_COLOURS[c]} opacity={locked ? 0.16 : 1} className="transition-[fill,opacity] duration-500" />
        : null)))}
    </svg>
  );
}
