import { P, runs } from './pixel';
import { shield, anvil, crate, herb, crystal, flask, items } from './pixelSprites';
import type { ItemCategory } from '../shared/types';

function icon(bits: string) {
  const rows = bits.trim().split(/\s+/);
  const x = Math.floor((16 - Math.max(...rows.map((r) => r.length))) / 2),
    y = Math.floor((16 - rows.length) / 2);
  const shape = runs(bits).map(([dx, dy, w, c], i) => (
    <rect key={i} x={x + dx} y={y + dy} width={w} height={1} fill={P[c]} />
  ));
  return function PixelIcon({ className = '' }: { className?: string }) {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
        shapeRendering="crispEdges"
        className={'pixel-icon ' + className}
      >
        {shape}
      </svg>
    );
  };
}
export const itemIcons = Object.fromEntries(
  Object.entries(items).map(([k, v]) => [k, icon(v)]),
) as Record<ItemCategory, ReturnType<typeof icon>>;
export const Shield = icon(shield),
  Anvil = icon(anvil),
  Package = icon(crate),
  Sprout = icon(herb),
  Diamond = icon(crystal),
  FlaskConical = icon(flask);
export const Castle = icon(`
......gggg......
......gRRRr.....
......a.........
.w.w.hah.h.w.w..
.hhhhhhhhhhhhh..
.lllshhhhhslll..
.hkhshlllhshkh..
.hkhshlClhshkh..
.lllshlClhslll..
.hhhshlllhshhh..
.hkhshhyhhshkh..
.hkhshkkkhshkh..
.hllshkkkhslhh..
whhhhlkkklhhhhw.`);
export const Vault = icon(`
gggggggggggggg
ghhhhhhhhhhhlg
gllddddddddlsg
gldslyyyllsdsg
gldygsssgysdsg
gldygsgsgysdsg
gldgggygggsdsg
gldygsgsgysdsg
gldygsssgysdsg
gldslyyyllsdsg
gllddddddddlsg
glllllllllllsg
gggggggggggggg
.aa........aa.`);
export const Landmark = icon(
  '......yy..... ....yygggy... ..yygggggggy. ygggggggggggg aaaaaaaaaaaaa .ww..ww..ww.. .hh..hh..hh.. .hl..hl..hl.. .hl..hl..hl.. .hl..hl..hl.. .hh..hh..hh.. ggggggggggggg aaaaaaaaaaaaa',
);
export const Store = icon(
  '.gggggggggggg. .RwwRRwwRRwwR. RRoowwoowwooRR RRwwRRwwRRwwRR rrhhrrhhrrhhrr .aaaaggggaaaa. .gCCtgaaggttg. .gtttgaaggttg. .gtttgaaggttg. .gaaaggyggaag. .gbbbgaaggbbg. .gbbbgaaggbbg. gggggggggggggg',
);
export const Users = icon(
  '...ggg....hhh.. ..gyyyg..hwwwh. ..gykyg..hwkwh. ..gyyyg..hwwwh. ...aga....lhl.. ..ttgtt..VVhVV. .tCtgtCtVVVhVVV .tCtgtCtvVVhVVv .tctttctvVVVVVv ..ccccc..vvvvv. ..cc.cc..vv.vv.',
);
export const UserRound = icon(
  '..yyyy.. .yggggy. .yggggy. .yggggy. ..aaaa.. ...aa... .tttttt. tCCttttt tttttttt cccccccc',
);
export const UserPlus = icon(
  '..yyyy...... .yggggy..yy. .yggggy..yy. .yggggyyyyyy ..aaaa...yy. ...aa....yy. .tttttt..... tCCttttt.... tttttttt.... cccccccc....',
);
export const Swords = icon(
  'ww..........ww whh........hhw .whh......hhw. ..whh....hhw.. ...whh..hhw... ....whhhhww... .....whhh..... ....hhwhhh.... .g.hhw..whh.g. .ggww....whgg. ..gg......gg.. .amgg....ggma. ga..........ag',
);
export const ScrollText = icon(
  '..yyyyyyyyyyy. .ywwwwwwwwwwgy .ywwwwwwwwwg.. .ywaaaaaaawg.. .ywwwwwwwwwg.. .ywaaaaawwwg.. .ywwwwwwwwwg.. .ywaaaaaaawg.. .ywwwwwwwwwg.. ggggggggggwg.. ayyyyyyyyyag.. .aaaaaaaaaa...',
);
export const BookOpen = icon(
  '.wwwww..wwwww. RwwwwwhhwwwwwR RwssswlhwssswR RwwwwwlhwwwwwR RwssswlhwssswR RwwwwwlhwwwwwR RwsswwlhwsswwR RwwwwwlhwwwwwR RhhhhhlhhhhhhR RRRRRRggRRRRRR ......gg......',
);
export const CalendarDays = icon(
  '..ww....ww.. RRRRRRRRRRRR RRoRRRRRRoRR rrrrrrrrrrrr wwwwwwwwwwww whhwsswsswhw wwwwwwwwwwww wsswRRwsswhw wwwwwwwwwwww wsswsswsswhw hhhhhhhhhhhh',
);
export const Coins = icon(
  '......ggggg. .....gyyyyga .....gaaaaaa ..ggggggggga .gyyyyygaaaa .gggggggggga .aaaaaaagggg ggggggggaaaa gyyyyygagggg aaaaaaaagggg',
);
export const LockKeyhole = icon(
  '...hhh... ..h...h.. .h.....h. .h.....h. ggggggggg gyygggggg gggkkkggg ggggkgggg ggggkgggg aaaaaaaaa',
);
export const Fence = icon(
  '.a...a...a. aga.aga.aga aga.aga.aga aga.aga.aga ggggggggggg ammammmamma aga.aga.aga ggggggggggg ammammmamma aga.aga.aga',
);
export const MousePointer2 = icon(
  'w......... ww........ whw....... whhw...... whhhw..... whhhhw.... whhhhhw... whhhhhhw.. whhhwwwww. whwhh..... ww..hh.... w...hh.... .....hh...',
);
export const Pickaxe = icon(
  '..hhhhhh..aa ....wwhhhaa. ......whhh.. .......ahhh. ......aa.hh. .....aa..hw. ....aa...hw. ...aa.....h. ..aa......h. .ag......... ga..........',
);
export const Wrench = icon(
  '........hh.. .......hh... ......hhh..h ......hhhhhh .....hhhhhh. ....hhh..... ...hhh...... ..hhh....... .hhh........ hkh......... hh..........',
);
export const Trash2 = icon(
  '...hhhh... .hhhhhhhh. hhhhhhhhhh .......... .hhlhhlhh. .hhlhhlhh. .hhlhhlhh. .hhlhhlhh. .hhlhhlhh. .hhlhhlhh. ..llllll..',
);
export const Hammer = icon(
  '....www.... ...wwhhh... ..wwhhhhh.. .wwhh..hh.. .hh...a.... .....aa.... ....aa..... ...aa...... ..ga....... .ga........',
);
export const Search = icon(
  '..wwww.... .ww..ww... ww....ww.. ww....ww.. ww....ww.. .ww..ww... ..wwwwww.. ......wgg. .......gga ........aa',
);
export const Compass = icon(
  '.....gg..... ...gg..gg... ..g......g.. .g......wwg. .g....www.g. g....www...g g...RRR....g .g.RRR....g. .gRR......g. ..g......g.. ...gg..gg... .....gg.....',
);
export const Route = icon(
  '.......ggg ......gggg .......ggg .......g.. ..gggggg.. ..g....... ..g....... .ggg...... .ggg......',
);
export const Maximize2 = icon(
  'wwww...wwww www.....www ww.......ww w.........w ........... ........... w.........w ww.......ww www.....www wwww...wwww',
);
export const Minimize2 = icon(
  '...w...w... ..ww...ww.. .www...www. wwww...wwww ........... ........... wwww...wwww .www...www. ..ww...ww.. ...w...w...',
);
export const Flag = icon(
  'wRRRRR...... wRRRRRRRRRR. wRRRRRRRRRR. wRRRRRrrRRR. w.....rrRRR. w........... w........... w........... w........... www.........',
);
export const Save = icon(
  'hhhhhhhhhh. hkkkwwkkkhh hkkkwwkkkhl hkkkwwkkkhl hllllllllll hhhhhhhhhhl hhwwwwwwwhl hhwhhhhhwhl hhwwwwwwwhl hhwhhhhhwhl llwwwwwwwll',
);
export const FolderOpen = icon(
  'gggg........ ggggggggggg. gaaaaaaaaaa. ga.yyyyyyyyy ga.ggggggggg g.ggggggggg. g.ggggggggg. gggggggggg.. aaaaaaaaaa..',
);
export const House = icon(
  '.....R..... ....RoR.... ...RoRoR... ..RoRRRoR.. .RoRRRRRoR. RoRRRRRRRoR .aggggggga. .aggmmmgga. .aggmmmgga. .aggmmmgga. .aaammmaaa.',
);
export const FileJson = icon(
  'wwwwwww... wlllllww.. wl...lwww. w........w w..C..C..w w.C....C.w wC......Cw w.C....C.w w..C..C..w w........w wwwwwwwwww',
);
export const Newspaper = ScrollText;
export const ChartNoAxesCombined = icon(
  '.........GG ........GGG .......GG.G ...GG.GG... ..GGGGG..tt .GG..G...tt GG....tt.tt ...tt.tt.tt tt.tt.tt.tt tt.tt.tt.tt',
);
export const Siren = icon(
  '.....gg..... g....gg....g .g........g. ...RRRRRR... ..RooRRRRR.. ..RoRRRRRR.. ..RRRRRRRR.. ..RRRRRRRR.. .rrrrrrrrrr. hhhhhhhhhhhh',
);
export const ShieldAlert = Siren;
export const Plus = icon(
  '....ww.... ....ww.... ....ww.... ....ww.... wwwwwwwwww wwwwwwwwww ....ww.... ....ww.... ....ww.... ....ww....',
);
export const X = icon(
  'ww......ww www....www .www..www. ..wwwwww.. ...wwww... ..wwwwww.. .www..www. www....www ww......ww',
);
export const Check = icon(
  '........GG .......GGG ......GGG. .....GGG.. GG..GGG... GGGGGG.... .GGGG..... ..GG......',
);
export const Play = icon(
  'ww....... wwww..... wwwwww... wwwwwwww. wwwwwwwww wwwwwwww. wwwwww... wwww..... ww.......',
);
export const ChevronRight = icon('ww.... www... .www.. ..www. ...www ..www. .www.. www... ww....');
export const ChevronLeft = icon('....ww ...www ..www. .www.. www... .www.. ..www. ...www ....ww');
export const ChevronsRight = icon(
  'ww....ww.... www...www... .www...www.. ..www...www. ...www...www ..www...www. .www...www.. www...www... ww....ww....',
);
export const ChevronUp = icon('....w.... ...www... ..wwwww.. .www.www. www...www');
export const ChevronDown = icon('www...www .www.www. ..wwwww.. ...www... ....w....');
