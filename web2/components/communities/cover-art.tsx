import Image from 'next/image';

/**
 * A community cover that never cuts off its edges. Covers come in many shapes (1600 × 600, 1500 × 500,
 * phone photos), and many have the club's name written near an edge, so cropping them to one box
 * clipped words. The whole picture is shown, and a blurred copy of it fills any space around it.
 * The two layers use the same address, so the browser downloads the picture once.
 *
 * `local` is for a picture that isn't uploaded yet (a blob: preview), which next/image can't load.
 */
export function CoverArt({ src, sizes, priority, local, zoom }: { src: string; sizes?: string; priority?: boolean; local?: boolean; zoom?: boolean }) {
  const lift = zoom ? 'transition-transform duration-700 ease-out-soft group-hover:scale-105' : '';
  if (local) {
    return (
      <>
        <img src={src} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-70 blur-xl" />
        <img src={src} alt="" className={`absolute inset-0 size-full object-contain ${lift}`} />
      </>
    );
  }
  return (
    <>
      <Image src={src} alt="" aria-hidden fill sizes={sizes} priority={priority} className="scale-110 object-cover opacity-70 blur-xl" />
      <Image src={src} alt="" fill sizes={sizes} priority={priority} className={`object-contain ${lift}`} />
    </>
  );
}
