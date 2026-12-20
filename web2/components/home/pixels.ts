/**
 * Pixel art for the home page: the campus skyline, the runner, and the small stamp icons.
 * Every mark is one square on one grid. Colours are the site's palette (forest, ink, paper, ochre, pink, sky).
 */

export const BUILDINGS = ['farm', 'code', 'mic', 'ball', 'book'] as const;
export type Building = (typeof BUILDINGS)[number];
/** What each building is called when it has no event to show. */
export const BUILDING_NAMES: Record<Building, string> = { farm: 'Greenhouse', code: 'Tech complex', mic: 'Clock tower', ball: 'Sports stand', book: 'University library' };

const rep = (s: string, n: number) => Array<string>(n).fill(s);

/** B = wall, L = window that lights, P/S/N = the library's ribs, stairs and steps. */
export const PLANS: Record<Building, string[]> = {
  farm: ['.....BBBB.....', '...BBLLLLBB...', '..BLLLBBLLLB..', '.BLLLLBBLLLLB.', '.BLLLLBBLLLLB.', 'BBBBBBBBBBBBBB', 'BLLLLLBBLLLLLB', 'BLLLLLBBLLLLLB', 'BLLLLLBBLLLLLB', 'BBBBBBBBBBBBBB'],
  code: ['.....B.....', '.....B.....', '...BBBBB...', 'BBBBBBBBBBB', ...Array.from({ length: 5 }).flatMap(() => ['BLLBLLLBLLB', 'BLLBLLLBLLB', 'BBBBBBBBBBB']), 'BBBB...BBBB', 'BBBB...BBBB'],
  mic: ['....B....', '...BBB...', '..BBBBB..', '.BBBBBBB.', '.BBLLLBB.', '.BLLBLLB.', '.BLLBBLB.', '.BLLLLLB.', '.BBLLLBB.', '.BBBBBBB.', ...rep('.BBBLBBB.', 3), '.BBBBBBB.', ...rep('.BBBLBBB.', 3), 'BBBBBBBBB', 'BLLB.BLLB', 'BLLB.BLLB', 'BBBB.BBBB'],
  ball: ['BB..........BB', 'LL..........LL', 'LL..........LL', 'BB..........BB', 'BBBBBBBBBBBBBB', 'B............B', 'BLLLLLLLLLLLLB', 'BBBBBBBBBBBBBB', 'BLLLLLLLLLLLLB', 'BBBBBBBBBBBBBB', 'BLLLLLLLLLLLLB', 'BBBBBBBBBBBBBB'],
  // The university library: round tower, curved wing, pale ribs, outdoor stairs, mast.
  book: ['...........P.......', '...........P.......', '...........P.......', '.......BBBBP.......', '.......BBBBBP..P..P', '.......BBBBBPBBPBBP', 'P..P..PBBBBBPLLPLLP', 'PBBPBBPBBBBBPLLPLLP', 'PLLPLLPBBBBBPLLPLLP', 'PLLPLLPBBBBBPBBPBSS', 'PLLPLLPBBBBBPBBSSSB', 'PBBPBBPBBBBBBSSSBBB', 'SSSSSSSSSSBSSSB.S.S', 'SNNNNNNNSSSSSB..S.S', 'SSSSSSSSSSSS....S.S', '.S..S..S..S..S..S.S', '.S..S..S..S..S..S.S'],
};
/** A floor that can be added to each building, and where it goes in. */
export const FLOOR: Record<Building, string[]> = { farm: ['BLLLLLBBLLLLLB', 'BLLLLLBBLLLLLB', 'BBBBBBBBBBBBBB'], code: ['BLLBLLLBLLB', 'BLLBLLLBLLB', 'BBBBBBBBBBB'], mic: ['.BBBLBBB.', '.BBBLBBB.', '.BBBBBBB.'], ball: ['BLLLLLLLLLLLLB', 'BBBBBBBBBBBBBB'], book: ['PBBPBBPBBBBBPLLPLLP', 'PLLPLLPBBBBBPLLPLLP', 'PLLPLLPBBBBBPBBPBBP'] };
export const FLOOR_AT: Record<Building, number> = { farm: 6, code: 4, mic: 13, ball: 8, book: 8 };
export const tower = (i: Building, floors: number) => { const p = [...PLANS[i]]; p.splice(FLOOR_AT[i], 0, ...Array.from({ length: Math.max(0, floors - 1) }, () => FLOOR[i]).flat()); return p; };

export const SKY = '#3D5F58';
/** Unlit: forest tones on the deep-green sky. */
export const OFF: Record<string, string> = { B: '#2E4742', L: '#284B44', P: '#52786F', S: '#46695F', N: '#5A8076' };
const LIT: Record<Building, string> = { farm: '#CFE0DB', code: '#B8A6E6', mic: '#CFE86B', ball: '#F4A261', book: '#F7F7F2' };
// The library lights up in its own terracotta and cream.
const LIBRARY: Record<string, string> = { B: '#C45A3A', S: '#E8855C', P: '#EDC3A6', N: '#F7F7F2', L: '#B8A6E6' };
export const hue = (i: Building, c: string) => (i === 'book' ? LIBRARY[c] ?? '' : c === 'L' ? LIT[i] : '');

export const TREE = ['.TTT.', 'TTTTT', 'TTTTT', '.TTT.', '..K..', '..K..'];
export const TREE_COLOURS: Record<string, string> = { T: '#1F3D37', K: '#2E4742' };
export const GROUND = ['#5A8076', '#284B44'];

/** The runner: a student in a pink cap. Four leg frames. */
export const RUNNER_BODY = ['.hhhh..', '.hhhhhh', '.sses..', '.ssss..', 'pcccc..', 'pcccc..', 'pccccs.', '.cccc..'];
export const RUNNER_LEGS = [['.llll..', 'll..ll.', 'l....l.'], ['.llll..', '.l.ll..', 'l..l...'], ['.llll..', '..ll...', '..ll...'], ['.llll..', '.ll.l..', '.l..l..']];
export const RUNNER_COLOURS: Record<string, string> = { h: '#CFE86B', s: '#B87450', e: '#10201D', c: '#F7F7F2', p: '#F4A261', l: '#B8A6E6' };
/** Book stacks to jump over, and the stamp coins to collect. */
export const BOOKS = [['ccccc', '.sss.', 'bbbbb'], ['ccccc', '.sss.', 'bbbbb', '.ccc.', 'sssss']];
export const COIN = ['.sss.', 'swwws', 'swcws', 'swwws', '.sss.'];
export const ICON_COLOURS: Record<string, string> = { c: '#CFE86B', s: '#F4A261', m: '#3D5F58', p: '#2E4742', b: '#B8A6E6', w: '#F7F7F2' };

/** 9×9 stamp icons. */
export const ICONS = {
  farm: ['.........', '.mm...mm.', '.mmm.mmm.', '..mm.mm..', '....m....', '....m....', '..ccccc..', '..ccccc..', '...ccc...'],
  code: ['ppppppppp', 'p.......p', 'p.m.....p', 'p..m....p', 'p.m.sss.p', 'p.......p', 'ppppppppp', '....p....', '..ppppp..'],
  mic: ['...ccc...', '...ccc...', '...ccc...', '.p.ccc.p.', '.p.ccc.p.', '.p.....p.', '..ppppp..', '....p....', '..ppppp..'],
  ball: ['.sssssss.', 'sssssssss', 's.sssss.s', 'sssssssss', '..sssss..', '...sss...', '....s....', '...ppp...', '..ppppp..'],
  book: ['.pbbbbbb.', '.pbbbbbb.', '.pbsssbb.', '.pbbbbbb.', '.pbssbbb.', '.pbbbbbb.', '.pbbbbbb.', '.p.......', '.ppppppp.'],
  crown: ['.........', 's...s...s', 'ss.sss.ss', 'sssssssss', 'sscsmscss', 'sssssssss', '.........', 'sssssssss', '.........'],
} as const;
export type IconName = keyof typeof ICONS;

/** Which icon (and building) an event type belongs to. */
export function iconFor(type: string): Building {
  if (['WORKSHOP', 'HACKATHON', 'TRAINING', 'BOOTCAMP'].includes(type)) return 'code';
  if (['SEMINAR', 'CONFERENCE'].includes(type)) return 'book';
  if (['MEETUP', 'SOCIAL'].includes(type)) return 'mic';
  if (type === 'CAREER_FAIR') return 'ball';
  return 'farm';
}
/** A steady icon for something with no type (a stamp): picked from its title. */
export function iconFromText(text: string): Building {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return BUILDINGS[h % BUILDINGS.length];
}
