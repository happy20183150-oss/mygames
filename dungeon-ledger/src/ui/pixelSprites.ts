import type { EnemyArchetype, StaffRole, ItemCategory } from '../shared/types';
import { P, stamp, box, type Pen } from './pixel';

export const shield = `
....kkkkkkkk....
..kkgyyyyyygkk..
.kgyggggggggygk.
.kgtcccccccctgk.
.kgccttCttcccgk.
.kgcttCCCttccgk.
.kgctCCwCCtccgk.
.kgcttCCCttccgk.
.kgctttCttcccgk.
.kgctttCttcccgk.
..kgcttttcccgk..
..kgcttttcccgk..
...kgcttcccgk...
....kgcccgak....
.....kgagak.....
......kkkk......`;
export const sword = `
............kkk.
...........kwhk.
..........kwhsk.
.........kwhsk..
........kwhsk...
.......kwhsk....
..kk..kwhsk.....
..kgkkwhsk......
...kgyhsk.......
....kgykk.......
....kbkgakk.....
...kmk..kkk.....
..kmk...........
.kgk............
.kak............
..k.............`;
export const crystal = `
.......kk.......
......kCCk......
.....kCwCtk.....
....kCwwCttk....
....kCwCCttk....
...kCwwCCttck...
...kCwCCCttck...
..kCwwCCCttcck..
..ktCCCCCtccck..
...kttCCttcck...
...kctttttcck...
....kctttcck....
.....kctcck.....
......kcck......
.......kk.......
................`;
export const crate = `
kkkkkkkkkkkkkkkk
kggaaaaaaaaagggk
kambbbbbbbbbbmak
kaagbmmmbbbgaamk
kambagbmbbgaakmk
kambmagbbgaabkmk
kambbmaggaabbkmk
kambbbmgaabbbkmk
kambbbgaagbbbkak
kambbgambagbbkmk
kambgambmbagbkak
kamgambbmbbagkmk
kagammbbbbbbagmk
kggaaaaaaaaaagak
kmmmmmmmmmmmmmmk
kkkkkkkkkkkkkkkk`;
export const barrel = `
...kkkkkkkkkk...
..kaaggggggaak..
.kambbbbbbbbmak.
.kagaaaaaaaagmk.
.klhhhhhhhhhlsk.
.ksssslslsslsdk.
kagmamambmamambk
kaamamambmamambk
kaamamambmamambk
kaamamambmamambk
klhhhhllhlhlllsk
ksssssssssssssdk
.kamamambmammbk.
.kamamambmammbk.
..kmmmmmbbbbk...
...kkkkkkkkk....`;
export const anvil = `
.........kkkkkkk
kkkkkkkkkwhhhhlk
kwhhhhhhhllllllk
.khllllllssssssk
..ksssssddddddkk
...kkkklsdkkkk..
......klsdk.....
.....khllssk....
...kkhllllsskk..
...kssssssssdk..
...kkkkkkkkkkk..`;
export const flask = `
.....kkkkkk.....
.....kwhhlk.....
......kwlk......
......kwlk......
......kwlk......
.....kw..lk.....
.....kw..lk.....
....kw...hlk....
...kwGGGGeelk...
..kwGefeeeeflk..
..kwGGeeGeeflk..
.kweGeeeeeefslk.
.kheeeGeffffslk.
.khfffffffffslk.
..kllllllllllk..
...kkkkkkkkkk...`;
export const herb = `
..........kkkk..
........kkGGGk..
.......kGGGeek..
..kkk.kGGeeefk..
.kGGGkkGeeefk...
.kGeGGkeeefk....
.kfeeeGkkk......
..kfffeek.......
...kkkkGk..kkk..
......kGkkkGGGk.
....kkkGkGGeefk.
...kGGkGkeeefk..
..kGefkGkkkkk...
..kkkkkek.......
......kfk.......
.......k........`;
export const chest = `
...kkkkkkkkkkkkkkkkkk...
..kgggaaaaggggaaaggggk..
.kgaammmmagaagmmmaaaagk.
.kgabbbbbagaagbbbbbmagk.
.kgakkkkkkkkkkkkkkkkagk.
.kgkbbbygggbbbbygggbkgk.
.kakbyggyggyggggygggkak.
.kkyggyaagggyygaaygggkk.
.kggygggggygggggygggygk.
kyaaaaaaggggggggaaaaaagk
kggggggggkyyyykggggggggk
kaabmmmbbkgkkgkbbmmmbaak
kgabmmmbbkgkkgkbbmmmbagk
kgabmmmbbkgkkgkbbmmmbagk
kgabmmmbbkaaagkbbmmmbagk
kaabbbbbbbkkkkbbbbbbbaak
kgggggggggggggggggggggak
kaaaaaaaaaaaaaaaaaaaaamk
.kkkkkkkkkkkkkkkkkkkkkk.
..kkk..............kkk..`;
export const book = `
...kkkkkk......kkkkkk...
.kkwwwwwwkk..kkwwwwwwkk.
kRkwwwwwwwwkkwwwwwwwwkRk
kRkwhhhhwwwhhwwhhhhhwwRk
kRkwwwwhhwwhhwwwwwwwwkRk
kRkwssssswwhhwssssswwkRk
kRkwwwwwsswhhwsswwwwwkRk
kRkwsssswwwhhwwwwsswwkRk
kRkwwwwwwwwhhwssssswwkRk
kRkwssssswwhhwwwwwsswkRk
kRkwwwwwwwwhhwwwwwwwwkRk
kRkhhhhhhhwhhwhhhhhhhlRk
kRkllllllhhgghhllllllkRk
kRkkkkkkkllggllkkkkkkkRk
krRRRRRRRkkggkkRRRRRRRrk
.kkkkkkkkkkRRkkkkkkkkkk.
..........kRRk..........
..........kRrk..........
..........kr.k..........
..........kk.k..........`;
export const starCoin = `
..kkk..
.kgygk.
kgyygak
kggagak
kggggak
.kgaak.
..kkk..`;
export const items: Record<ItemCategory, string> = {
  armor: shield,
  weapon: sword,
  material: crate,
  relic: crystal,
  crop: herb,
  merchandise: flask,
  remains: `
....kkkkkkkk....
..kkwwwwwwwhkk..
.kwwwwwwwwwhhlk.
.kwwwwwwwwwwhlk.
kwwwwwwwwwwwhhlk
kwwkkkwwwwkkkhlk
kwwkkkwwwwkkkhlk
khwkkkwhhwkkkhlk
.khhhwhkkhwhhlk.
..kkwhwkkwhhkk..
...kwwwwwwwhk...
...khwkhhkhhk...
...kllkllkllk...
....kkkkkkkk....`,
};

// Each character occupies one 16px map cell. The lower two rows alternate while walking.
const knight = `
......kkkkk.....
.....kygggak....
....kgggakkk..k.
...kkkgkkkk..kwk
..khhhgllssk.khk
..klllgsssskkwhk
..kkkkgkkkkkkwhk
..kkykgkykkdkwhk
.kkkkkkkkkkkklk.
kgggggkllsskgggk
kgtttgkggaakmak.
kgcCtgksssdkbkk.
kgtttgksllskkk..
.kgcgkkskkssk...
..kkk.blkkbbk...
....kkkk..kkkk..`;
const hood = `
.......kkkk.....
......kvVVvk....
.....kvVVvvvk...
....kVVvvvvvvk..
...kvvkkkkkkvvk.
...kvkkkkkkkkvk.
..kvvkykkkykkvk.
..kvvkykkkykkvk.
...kvvkkkkkkvk..
...kkvvVVvvvkk..
..kvVkkggkkvVvk.
..kvvkvgavvkvvk.
.kvvbvvvvvvvbvvk
.kvvvVvvvvvvvvvk
kvvvvvvkkvvvvvvk
kkkkkkk..kkkkkkk`;
const villager = `
.....kkkkkk.....
....kaaggaak....
...kaggggaaak...
..kagaaammmaak..
..kmaammmbmmmk..
..kmmyyyymymbk..
..kbgykyyykybk..
..kbgykyyykybk..
..kmbagggggabk..
..kbkkrryrRkkk..
..kkRRRggRRRrkk.
..kykRrRRRrkyk..
..kgkbbggbbkgk..
...kRRrrrrrrk...
....kmbkkbmk....
...kkkk..kkkk...`;
const porter = `
......kkkkkk....
.....kgggaaak...
....kammammamk..
...kggggggggggk.
..kkbbbyyyybbk..
.kmkbykyyykybk..
kagkbykyyykybk..
kmakaayyyyyaak..
kmakmaaaaaaamk..
kaakttggggtttk..
kmakcttygttctyk.
kmakcykggkkcygk.
kmakcgkbbbkckk..
.kkktttkktttk...
....kmbkkbmk....
...kkkk..kkkk...`;
const infantry = `
......kkkkk..k..
....kkhhhllkkwk.
...kwhhhhlskkwhk
...khlllllskkhsk
..khhhhlllllklsk
..kkkkkkkkkkkmk.
...krkykkykkkmk.
...krrggggrkkmk.
....kRRRRRkkkmk.
...klsRllRslkmk.
..kllkRslsRkkyk.
..kykggggggkkak.
..kgkRssssRkkmk.
...kRrrkkrrRkmk.
....kbbkkbbkkmk.
...kkkk..kkkkkk.`;
const sapper = `
....kkkkk.......
...koggggk..kk..
..kogyygaakkhlk.
..kggaaagawwhhlk
.kggggggggkkmkhk
..kbbbbbbk.kmkkk
..kgykykykkmk...
..kgykykykkmk...
..kaaaaaakmk....
..kkmbbbkmkk....
.kRRkaakygRk....
.kykrggkggkk....
.kgkmkkmmbk.....
..kkRRkkRRk.....
...kbbkkbbk.....
..kkkk..kkkk....`;
const grenade = `
....kkkkk.......
...krRRRrk......
..kRoRRRrrk.....
.kRRRRRrrrkk....
.krrkkkkkkk..y..
.kbkyykykyk.ogo.
.kbkyykykyk.kk..
.kkkllssskkkskk.
.kRrkkkkkkhlsssk
.kRkgagkkwhlssdk
.kykRrrkklssdddk
.kgkgggkksdddddk
..kkmmmbkkdddkk.
..krRRkkrRkkk...
...kbbkkbbk.....
..kkkk..kkkk....`;
const spotter = `
......kkk....kk.
....kkVVvk..kVwk
...kVVvvvkk.kVVk
..kVVvvvvvk..kk.
..kgggggggk..gk.
.kvvvvvvvvvkkmk.
.kkVkkVkkVkkkmk.
.kkyykkkkkykkmk.
..kgggggggkkkmk.
..kkvvvVVvvkkmk.
.kvvkvgagvkkyyk.
.kygkvvgvvkkkmk.
.kkkvvgagvvkkmk.
..kvvvvvvvvk.mk.
.kvvvvkkvvvvkmk.
.kkkkk..kkkkkkk.`;
export type Person = StaffRole | EnemyArchetype | 'merchant' | 'broker';
type Costume = [string, Partial<typeof P>?];
const actors: Record<Person, Costume> = {
  defender: [knight],
  hauler: [porter],
  artisan: [villager],
  clerk: [villager, { R: P.t, r: P.c, a: P.m, g: P.a }],
  manager: [villager, { R: P.V, r: P.v, m: P.s, b: P.d }],
  farmer: [porter, { t: P.e, c: P.f }],
  merchant: [porter, { t: P.R, c: P.r }],
  broker: [hood],
  scout: [hood, { v: P.r, V: P.R }],
  infantry: [infantry],
  sapper: [sapper],
  grenadier: [grenade],
  artillery_spotter: [spotter],
  heavy_trooper: [knight, { t: P.l, c: P.s, C: P.w, g: P.h, y: P.w, a: P.s }],
  vanguard_knight: [knight, { t: P.R, c: P.r, C: P.y, h: P.y, l: P.g, s: P.a }],
};
export function actor(p: Pen, role: Person, x: number, y: number, step = 0, z = 1) {
  const [bits, tint] = actors[role];
  const walking = step % 2 !== 0;
  if (walking) {
    p.save();
    p.beginPath();
    p.rect(x, y, 16 * z, 14 * z);
    p.clip();
  }
  stamp(p, bits, x, y, z, tint);
  if (walking) {
    p.restore();
    stamp(p, '...kbbk...kbbk.. ..kkkk....kkkk..', x, y + 14 * z, z);
  }
  if (role === 'vanguard_knight') stamp(p, '.....RRRRRRR ....RoRR...R ....RR', x, y - z, z);
  if (role === 'scout') stamp(p, '....kwk ...kwk ..kwk ggagk .mk', x + 9 * z, y + 8 * z, z);
  if (role === 'artisan') box(p, P.y, x + 4 * z, y + 3 * z, 3 * z, z);
  if (role === 'clerk' || role === 'manager')
    stamp(p, 'ggg.ggg gkgagkg .g...g.', x + 5 * z, y + 6 * z, z);
}
