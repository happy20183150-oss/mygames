import { clamp } from '../engine/physics';
import type { GameEvent, GameSnapshot, GirlsBarDrinkId, GirlsBarGirlId, GirlsBarGirlProgress, GirlsBarState } from '../types/contracts';

// One prompt and five replies, from most attentive to most dismissive.
// The order shown at the table changes with the cast member, visit and turn.
type Turn = readonly [string, string, string, string, string, string];
type Visit = readonly [Turn, Turn, Turn];
const scripts: Record<GirlsBarGirlId, readonly [Visit, Visit, Visit]> = {
  reina: [
    [
      ['初めまして、レイナ。ここの赤、少し潮の香りがするの。試してみる？','どこの畑のワイン？ 教えてほしい','君のおすすめで乾杯しよう','白も気になるな','一番高いのなら何でもいい','味なんてどれも同じでしょ'],
      ['この時間に来るなんて、仕事帰り？ 私、働いてる人の話が好き。','今は独立に向けて腕を磨いてる','今日は一つ難しい仕事を片づけたよ','今夜だけ仕事のことは忘れたい','稼ぎなら誰にも負けないよ','仕事の話しかできないの？'],
      ['いつか海の見える場所に、小さなワインバーを開くの。','どんな一本を最初の客に出す？','開店祝いは僕に任せて','この街なら港の方かな','僕がお金を出せばすぐだよ','夢を見るのはタダだね']
    ], [
      ['おかえり。前に話したお店、物件を一軒見てきたの。','あの海の見える店？ どうだった？','もう動いたんだ。さすがだな','家賃はどのくらい？','その話、前も聞いたよ','そんなことより飲もうよ'],
      ['窓は最高。でも夕日でボトルが傷みそうでね。','地下にセラーを作る余地はある？','日が落ちたら並べるのも素敵だね','カーテンを引くのはどう？','高い酒だけ隠したら？','客には違いなんて分からないよ'],
      ['あなたなら、大きな賭けの前に何をする？','失敗しても再挑戦できる準備をする','信頼する仲間に計画を聞いてもらう','一晩置いて考える','勢いで決めちゃうかな','後始末は誰かに任せるよ']
    ], [
      ['今日は試飲係をお願い。新しい仕入れ先の赤、最初は何の香り？','黒い果実かな。少し待つと変わりそう','磯の香り。最初の夜を思い出すね','難しいけど、好きな香りだ','値段を聞いてから答えるよ','もう一気に飲んじゃった'],
      ['実は独立の話、まだ店長にもしてないの。少し怖くて。','話す練習なら、いつでも付き合うよ','怖いほど本気なんだね','急がなくていいと思う','僕から伝えておこうか','その程度の覚悟なの？'],
      ['閉店後に港を歩くと、頭が整理できるの。あなたの特別な場所は？','いつか自分の店を出したい通りだよ','朝の埠頭。静かで落ち着くんだ','今はこのカウンターかな','君の家にしてもいい？','場所なんてどうでもいいよ']
    ]
  ],
  miyu: [
    [
      ['ミユだよ♡ ねえ、入り口で目が合ったの、気づいてた？','うん、こっそり二度見したのもバレた？','目が合って、ちょっと緊張した','看板がまぶしくてさ','誰にでも言ってそうだね','隣の子を見てたよ'],
      ['ミユの特技、当ててみて。ヒントはこの指！','一瞬で人の心を盗む手品？','ネイルアートかな。星がかわいい','ピアノとか？','スマホの早打ちでしょ','興味ないから答えだけ教えて'],
      ['正解は指でハートを作ることでした〜♡ お返しは？','もう片方の手で大きなハートを作る','照れながら小さいハートを返す','拍手でたたえる','お返しは有料だよ','子どもっぽいなあ']
    ], [
      ['あっ、また会えた！ もしかして昨日からずっとミユのこと考えてた？','夢に出てきたから出演料を払いに来たよ','例のハート、ちょっと練習してきた','近くを通ったから寄ったよ','そんなに暇じゃないよ','名前、何だっけ？'],
      ['今日のネイル、一本だけ秘密があるんだ。見つけられる？','小指に小さな月！ 星とおそろいだね','ヒントをもう一つ、お姫様','光にかざして見せて','またクイズ？','早く隠して、まぶしいよ'],
      ['当てた人には特別に、ミユの秘密を一つ教えちゃう♡','本当は甘いものより辛いもの派とか？','じゃあ、一番笑った失敗談！','好きな色が知りたい','他の客の秘密の方がいいな','スマホの中身を見せて']
    ], [
      ['常連さん限定、ミユの恋愛相談室で〜す。今日はどんなお悩み？','目の前の相談員さんが魅力的すぎてさ','冗談と本音の見分け方、教えて？','今日は聞き役でいたいな','相談料を先に教えて','君に相談しても無駄だよ'],
      ['じゃあ練習！「会いたかったよ♡」今のは本気？ 営業？','半分ずつ。僕の「会いたかった」は本気','どっちでもうれしいのが悔しいな','難しいな、もう一回言って','全部営業に決まってる','嘘つくの上手だね'],
      ['もしミユが明日から一週間お休みなら、どうする？','土産話を聞く席を予約しとく','ゆっくり休んで。寂しいけどね','僕も少し遊びに行こうかな','毎日連絡してもらうよ','別の子を指名するだけさ']
    ]
  ],
  karen: [
    [
      ['カレンです。肩に力が入ってるみたい。今日は大変だった？','実は少しね。聞いてくれてありがとう','ここに座ったらほっとしたよ','いつもこんな感じなんだ','疲れてるから楽しませてよ','余計なお世話だよ'],
      ['私も新人の頃は緊張して、グラスをよく割っちゃってね。','それでも続けられた理由を聞いてもいい？','今はすごく落ち着いて見えるよ','僕も失敗は多いな','弁償代、すごそうだね','不器用なんだね'],
      ['先輩がね、帰りに温かいスープを買ってくれたの。','その優しさ、今は君から伝わってくるよ','僕も明日誰かにお返ししたいな','どんなスープだった？','それだけで元気になるの？','僕には何を買ってくれる？']
    ], [
      ['また来てくれたのね。あれから、ちゃんと眠れた？','うん、話を聞いてもらえたおかげでね','少しずつ。カレンは休めてる？','寝坊しちゃうくらいにね','忘れたよ','ずいぶん細かく聞くね'],
      ['今日は私が失敗しちゃった。友達の誕生日を一日間違えて…。','大切な友達なんだね。もう話せた？','今からでも一緒にお祝いを考えよう','僕も日付はよく間違えるよ','黙ってれば分からないよ','本当に友達なの？'],
      ['手書きのカード、今どき重いかな？','素直な気持ちが残るのはうれしいよ','君の字ならきっと喜ぶよ','短い一言ならどうかな','スタンプ一つで十分でしょ','代わりに高いものを買えば？']
    ], [
      ['今日は波の音がよく聞こえるね。黙っていても平気な人、久しぶり。','僕も。少しこのまま一緒に聞こう','そんなふうに言ってもらえてうれしい','風が強いのかな','黙ってるのは退屈だな','話すのが仕事でしょ'],
      ['誰かに頼るのって、私にはまだ難しいの。','無理に話さなくていいよ。ここにいるから','いつも聞いてくれる分、今日は僕が聞くよ','僕も練習中なんだ','全部僕が決めてあげる','それくらい自分で何とかして'],
      ['お店を出たら、私はただの早起きが苦手な人だよ？','そういう普段の君も知っていきたい','じゃあ待ち合わせは午後にしよう','僕は朝型かな','毎朝起こしてあげるから鍵を貸して','お店の君だけでいいよ']
    ]
  ]
};

const cast = {
  reina: ['レイナ', 'クールビューティー'], miyu: ['ミユ', 'あざと小悪魔'], karen: ['カレン', '癒し系お姉さん']
} as const;
const drinks = {
  cast_drink: [300, 4, 2], cocktail: [800, 6, 3], champagne: [3500, 11, 5],
  dom_perignon: [12000, 16, 7], champagne_tower: [35000, 22, 9]
} as const;
const deltas = [[10, 10], [8, 7], [4, 3], [-2, -4], [-6, -8]] as const;

export function newGirlsBar(saved?: GirlsBarState, day = 1): GirlsBarState {
  const girl = (id: GirlsBarGirlId): GirlsBarGirlProgress => ({
    visits: 0, lastVisitDay: 0, affection: 0, trust: 0, totalSpent: 0, conquered: false,
    ...saved?.girls?.[id], id, name: cast[id][0], title: cast[id][1]
  });
  const girls = { reina: girl('reina'), miyu: girl('miyu'), karen: girl('karen') };
  return { activeGirlId: null, turnIndex: 0, maxTurnsPerVisit: 3, dialogue: '今夜は誰と乾杯しますか？',
    choices: [], girls, visitedToday: { reina: girls.reina.lastVisitDay === day, miyu: girls.miyu.lastVisitDay === day,
      karen: girls.karen.lastVisitDay === day }, lastEnding: 'none', endingMessage: null, canInviteAfter: false };
}

function present(b: GirlsBarState, g: GirlsBarGirlProgress) {
  const [line, ...answers] = scripts[g.id][Math.min(g.visits, 3) - 1][b.turnIndex];
  const shift = (g.visits + 2 * b.turnIndex + Object.keys(cast).indexOf(g.id)) % answers.length;
  b.dialogue = line;
  b.choices = answers.map((_, i) => {
    const score = (i + shift) % answers.length;
    return { id: [g.id, g.visits, b.turnIndex, i].join('-'), text: answers[score] };
  });
}

export function selectGirl(s: GameSnapshot, id: GirlsBarGirlId) {
  const b = s.girlsBar;
  if (s.phase !== 'girls_bar' || !Object.hasOwn(cast, id)) return;
  const g = b.girls[id];
  if (g.lastVisitDay !== s.time.dayCount) {
    g.lastVisitDay = s.time.dayCount;
    g.visits++;
  }
  b.visitedToday[id] = true;
  b.activeGirlId = id;
  b.turnIndex = 0;
  b.canInviteAfter = false;
  b.lastEnding = 'none';
  b.endingMessage = null;
  present(b, g);
}

function boost(g: GirlsBarGirlProgress, affection: number, trust: number) {
  g.affection = clamp(g.affection + affection, 0, 100);
  g.trust = clamp(g.trust + trust, 0, 100);
}

export function choose(s: GameSnapshot, id: string, events: GameEvent[]) {
  const b = s.girlsBar, choice = b.choices.find(c => c.id === id);
  if (s.phase !== 'girls_bar' || !b.activeGirlId || !choice) return;
  const g = b.girls[b.activeGirlId];
  const turn = scripts[g.id][Math.min(g.visits, 3) - 1][b.turnIndex];
  const [affection, trust] = deltas[turn.indexOf(choice.text) - 1];
  boost(g, affection, trust);
  events.push({ type: 'girls_bar_sfx', kind: affection > 0 ? 'heart' : 'awkward' });
  if (++b.turnIndex < b.maxTurnsPerVisit) return present(b, g);
  b.choices = [];
  b.canInviteAfter = true;
  b.dialogue = { reina: 'もうラストオーダーね。最後の一杯、どうする？', miyu: 'えっ、もうこんな時間？ まだ何か言いたそうだね♡',
    karen: 'そろそろ閉店ね。話してくれてありがとう。' }[g.id];
}

export function orderDrink(s: GameSnapshot, id: GirlsBarDrinkId, count: number, events: GameEvent[]) {
  const b = s.girlsBar;
  if (s.phase !== 'girls_bar' || !b.activeGirlId || b.lastEnding !== 'none' || !Object.hasOwn(drinks, id)) return false;
  const g = b.girls[b.activeGirlId], [cost, affection, trust] = drinks[id];
  if (s.player.cash < cost) {
    events.push({ type: 'toast', tone: 'warning', message: '所持金が足りません' });
    return false;
  }
  s.player.cash -= cost;
  g.totalSpent += cost;
  const factor = 1 / (1 + count * 0.85);
  boost(g, Math.round(affection * factor), Math.round(trust * factor));
  events.push({ type: 'girls_bar_sfx', kind: id === 'cast_drink' || id === 'cocktail' ? 'pour' : 'champagne_pop' });
  return true;
}

export function inviteAfter(s: GameSnapshot) {
  const b = s.girlsBar;
  if (s.phase !== 'girls_bar' || !b.activeGirlId || !b.canInviteAfter) return;
  b.canInviteAfter = false;
  const g = b.girls[b.activeGirlId];
  const ready = g.visits >= 3 && g.affection >= (g.id === 'reina' ? 65 : 55) && g.trust >= (g.id === 'karen' ? 70 : 55);
  const luck = clamp((g.affection + g.trust - 120) * 0.0018, 0.03, 0.14);
  if (ready && Math.random() < luck && (g.id !== 'miyu' || Math.random() < 0.25)) {
    g.conquered = true;
    b.lastEnding = 'take_home_success';
    b.endingMessage = '「今夜はもう少し、一緒にいよう」' + g.name + 'と朝まで語り明かした！ スタミナ全回復＆5分間 +25%';
  } else if (Math.random() < (g.id === 'miyu' ? 0.93 : g.affection > 55 ? 0.62 : 0.25)) {
    b.lastEnding = 'tease_friendzone';
    b.endingMessage = 'え〜、もうちょっと仲良くなったらね♡';
  } else {
    b.lastEnding = 'customer_only';
    b.endingMessage = '今日は楽しかったけど、またお店で飲もうね♪';
  }
  b.dialogue = b.endingMessage;
  return b.lastEnding;
}
