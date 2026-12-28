import Image from 'next/image';

/**
 * A community cover, filling its box edge to edge with no blurred side strips. On the community page
 * the box takes the picture's own shape (see `onRatio`), so a normal banner shows whole; in small
 * boxes like cards a little may be trimmed from the edges, centred.
 *
 * `local` is for a picture that isn't uploaded yet (a blob: preview), which next/image can't load.
 */
export function CoverArt({ src, sizes, priority, local, zoom, onRatio }: {
  src: string; sizes?: string; priority?: boolean; local?: boolean; zoom?: boolean;
  /** Called with the picture's width ÷ height once it loads, so a box can take its shape. */
  onRatio?: (ratio: number) => void;
}) {
  const lift = zoom ? 'transition-transform duration-700 ease-out-soft group-hover:scale-105' : '';
  const loaded = onRatio
    ? (e: React.SyntheticEvent<HTMLImageElement>) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) onRatio(i.naturalWidth / i.naturalHeight); }
    : undefined;
  if (local) return <img src={src} alt="" onLoad={loaded} className={`absolute inset-0 size-full object-cover ${lift}`} />;
  return <Image src={src} alt="" fill sizes={sizes} priority={priority} onLoad={loaded} className={`object-cover ${lift}`} />;
}
