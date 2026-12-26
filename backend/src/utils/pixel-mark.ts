/**
 * The Kintriva pixel mark: a cream K with a gold band and a hard shadow on a purple tile (16 x 16).
 * Same drawing as the website's icon (web2/app/icon.svg); keep the two in step.
 */
export const PIXEL_MARK_COLOURS = { tile: '#3D1D7D', letter: '#F4F2EC', band: '#F5A060', shadow: '#190A38' } as const;

/** K = letter, G = gold band, S = shadow, B = tile, . = outside the tile (stepped corners). */
export const PIXEL_MARK: readonly string[] = [
  '..BBBBBBBBBBBB..',
  '.BBBBBBBBBBBBBB.',
  'BBBBBBBBBBBBBBBB',
  'BBBKKKBBBBKKKBBB',
  'BBBKKKSBBKKKSSBB',
  'BBBKKKSBKKKSSBBB',
  'BBBKKKSKKKSSBBBB',
  'BBBKKKGGGKSBBBBB',
  'BBBKKKGGGKSBBBBB',
  'BBBKKKSKKKKBBBBB',
  'BBBKKKSBKKKKBBBB',
  'BBBKKKSBBKKKKBBB',
  'BBBKKKSBBBKKKKBB',
  'BBBBSSSBBBBSSSSB',
  '.BBBBBBBBBBBBBB.',
  '..BBBBBBBBBBBB..',
];

const COLOUR: Record<string, string | undefined> = { B: PIXEL_MARK_COLOURS.tile, K: PIXEL_MARK_COLOURS.letter, G: PIXEL_MARK_COLOURS.band, S: PIXEL_MARK_COLOURS.shadow };

/** Draws the mark with its top-left corner at (x, y), each pixel `size` units square. */
export function drawPixelMark(ctx: { fillStyle: unknown; fillRect(x: number, y: number, w: number, h: number): void }, x: number, y: number, size: number) {
  PIXEL_MARK.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c];
      let run = 1;
      while (c + run < row.length && row[c + run] === ch) run++;
      const colour = COLOUR[ch];
      if (colour) { ctx.fillStyle = colour; ctx.fillRect(x + c * size, y + r * size, run * size, size); }
      c += run;
    }
  });
}
