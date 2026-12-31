/* G1 ドリームダービー — 静的データ（レース・馬名・騎手・スキル・新聞コメント・実況文） */
(function (root) {
  'use strict';

  /**
   * lap: 1周距離 / straight: 直線部分の全長 / runIn: 4コーナー出口からゴールまで（最後の直線）
   * par: 良馬場での標準勝ち時計（秒）
   */
  const RACES = [
    {
      id: 'takamatsu', name: '高松宮記念', grade: 'G1', venue: '中京', month: '3月',
      surface: '芝', distance: 1200, par: 67.9, lap: 1705, straight: 440, runIn: 412, sky: 'day',
      prize: [3000, 1200, 600], accent: '#d8516b', icon: '⚡',
      tagline: '春の電撃戦。まばたき厳禁の1200m！'
    },
    {
      id: 'satsuki', name: '皐月賞', grade: 'G1', venue: '中山', month: '4月',
      surface: '芝', distance: 2000, par: 119.4, lap: 1700, straight: 400, runIn: 310, sky: 'day',
      prize: [4000, 1600, 800], accent: '#7a5bc7', icon: '🌸',
      tagline: '「最も速い馬が勝つ」クラシック第一冠'
    },
    {
      id: 'derby', name: '日本ダービー', grade: 'G1', venue: '東京', month: '5月',
      surface: '芝', distance: 2400, par: 143.6, lap: 2083, straight: 560, runIn: 525, sky: 'day',
      prize: [6000, 2400, 1200], accent: '#c9a227', icon: '👑',
      tagline: 'すべてのホースマンの夢。頂点はただ一頭'
    },
    {
      id: 'teio', name: '帝王賞', grade: 'G1', venue: '大井', month: '6月',
      surface: 'ダート', distance: 2000, par: 124.2, lap: 1620, straight: 400, runIn: 386, sky: 'night',
      prize: [4000, 1600, 800], accent: '#e08a2e', icon: '🌙',
      tagline: 'カクテル光線に舞う砂。初夏の夜の帝王決定戦'
    },
    {
      id: 'tennosho', name: '天皇賞(秋)', grade: 'G1', venue: '東京', month: '10月',
      surface: '芝', distance: 2000, par: 118.4, lap: 2083, straight: 560, runIn: 525, sky: 'day',
      prize: [5000, 2000, 1000], accent: '#3f7fbf', icon: '🍁',
      tagline: '府中の長い直線、王者の盾をめぐる中距離頂上戦'
    },
    {
      id: 'arima', name: '有馬記念', grade: 'G1', venue: '中山', month: '12月',
      surface: '芝', distance: 2500, par: 152.6, lap: 1700, straight: 400, runIn: 310, sky: 'dusk',
      prize: [8000, 3200, 1600], accent: '#b23a2e', icon: '🎄',
      tagline: '今年もあなたの夢が走る。暮れの総決算グランプリ'
    }
  ];

  /** JRA枠色 1〜8 */
  const BRACKETS = [
    { no: 1, name: '白', bg: '#ffffff', fg: '#111111' },
    { no: 2, name: '黒', bg: '#1d1d1f', fg: '#ffffff' },
    { no: 3, name: '赤', bg: '#d7262b', fg: '#ffffff' },
    { no: 4, name: '青', bg: '#1f5fc4', fg: '#ffffff' },
    { no: 5, name: '黄', bg: '#f7d417', fg: '#111111' },
    { no: 6, name: '緑', bg: '#11803e', fg: '#ffffff' },
    { no: 7, name: '橙', bg: '#f58a1f', fg: '#111111' },
    { no: 8, name: '桃', bg: '#f59ab8', fg: '#111111' }
  ];

  const COATS = [
    { id: 'kage', name: '鹿毛', body: '#8a4f28', shade: '#5f3318', mane: '#1f1410', leg: '#2a1a12', weight: 30 },
    { id: 'kurokage', name: '黒鹿毛', body: '#4e2f20', shade: '#331d13', mane: '#120c0a', leg: '#1a100c', weight: 18 },
    { id: 'aokage', name: '青鹿毛', body: '#2c2423', shade: '#191413', mane: '#0c0909', leg: '#0f0c0b', weight: 10 },
    { id: 'aoge', name: '青毛', body: '#1e1e25', shade: '#101014', mane: '#07070a', leg: '#0b0b0e', weight: 4 },
    { id: 'kurige', name: '栗毛', body: '#b9682f', shade: '#874619', mane: '#d39a5c', leg: '#a4592a', weight: 20 },
    { id: 'tochi', name: '栃栗毛', body: '#7b3f24', shade: '#552814', mane: '#8f5a3c', leg: '#653219', weight: 5 },
    { id: 'ashige', name: '芦毛', body: '#b9bcc2', shade: '#868b94', mane: '#6d727c', leg: '#70757e', weight: 11 },
    { id: 'shiroge', name: '白毛', body: '#f6f1ea', shade: '#cfc6bb', mane: '#fffdf8', leg: '#e6ddd2', weight: 3 }
  ];

  const NAME_HEADS = [
    'サクラ', 'ミライ', 'ゴールド', 'ハヤテ', 'ツキノ', 'アサヒ', 'ドリーム', 'カゼノ', 'スター', 'キタノ',
    'シロガネ', 'ブレイブ', 'ロイヤル', 'ホクト', 'マツリ', 'ライジング', 'オオゾラ', 'イナズマ', 'ハナビ', 'ブラック',
    'グラン', 'スカイ', 'ヨザクラ', 'アオイ', 'メガトン', 'ナニワ', 'エド', 'シンデン', 'ラッキー', 'トキメキ'
  ];
  const NAME_TAILS = [
    'エンペラー', 'ダッシュ', 'キャノン', 'テイオウ', 'ブレイド', 'ロマン', 'カイザー', 'ノヴァ', 'ジェット', 'マーチ',
    'フェスタ', 'オーラ', 'グローリー', 'シンフォニ', 'ストーム', 'ヴィーナス', 'ボルト', 'センプウ', 'ファング', 'タイヨウ',
    'レジェンド', 'スマイル', 'ナイト', 'ビクトリー', 'コマンド', 'セレナーデ', 'アロー', 'ダイナモ', 'メテオ', 'ハート'
  ];
  /** 一点もの（たまに出走してくる珍名・名物馬） */
  const NAME_SPECIALS = [
    'オカワリクダサイ', 'ネボウシマシタ', 'ソコヲナントカ', 'キョウハカツゾ', 'ゲンキガイチバン', 'ニンジンオイシイ',
    'タブンダイジョブ', 'アシタカラホンキ', 'モウヒトハシリ', 'ナマケモノオウジ', 'ハラペコタイショウ', 'オテヤワラカニ',
    'ヨコヅナステップ', 'ワラウカドノフク', 'イチバンボシ', 'サイゴノイッポ', 'テンカムソウ', 'ヒトリジメ'
  ];

  /** 架空の騎手 */
  const JOCKEYS = [
    '早風 駿', '槙原 一馬', '桐ヶ谷 蓮', '鬼塚 豪', '白鳥 美咲', '真壁 隼人', '朝比奈 凛', '黒岩 鉄平',
    '星川 ひなた', '風間 疾風', '神楽坂 悠', '獅子堂 剛', '早乙女 葵', '不知火 迅', '御影 透', '花房 小春'
  ];

  const STYLES = {
    '逃げ': { id: 'nige', name: '逃げ', color: '#d23c3c', desc: 'ハナを奪って粘り込む' },
    '先行': { id: 'senko', name: '先行', color: '#94600a', desc: '好位から早めに抜け出す' },
    '差し': { id: 'sashi', name: '差し', color: '#25719f', desc: '中団で脚をためて直線勝負' },
    '追込': { id: 'oikomi', name: '追込', color: '#6d4bb0', desc: '後方待機から豪脚一閃' }
  };
  const STYLE_KEYS = ['逃げ', '先行', '差し', '追込'];

  const STATS = [
    { id: 'speed', name: 'スピード', short: '速' },
    { id: 'stamina', name: 'スタミナ', short: '持' },
    { id: 'burst', name: '瞬発力', short: '瞬' },
    { id: 'guts', name: '根性', short: '根' }
  ];

  const GRADES = ['S', 'A', 'B', 'C', 'D'];

  const CONDITIONS = [
    { id: 'best', name: '絶好調', arrow: '⬆', color: '#d7262b', weight: 12, effect: 0.0036 },
    { id: 'good', name: '好調', arrow: '⬈', color: '#a84e00', weight: 26, effect: 0.0018 },
    { id: 'normal', name: '普通', arrow: '➡', color: '#26752f', weight: 34, effect: 0 },
    { id: 'poor', name: 'やや不調', arrow: '⬊', color: '#2f6fb5', weight: 19, effect: -0.0022 },
    { id: 'bad', name: '不調', arrow: '⬇', color: '#6b5a94', weight: 9, effect: -0.0046 }
  ];

  const WEATHERS = {
    '晴': { id: 'sunny', name: '晴', icon: '☀️', weight: 50, track: { '良': 86, '稍重': 12, '重': 2, '不良': 0 } },
    '曇': { id: 'cloudy', name: '曇', icon: '☁️', weight: 28, track: { '良': 60, '稍重': 28, '重': 10, '不良': 2 } },
    '雨': { id: 'rainy', name: '雨', icon: '☔', weight: 22, track: { '良': 0, '稍重': 30, '重': 42, '不良': 28 } }
  };

  /** wet: 0(乾)〜1(泥) / speed: 馬場ごとの時計係数 */
  const TRACKS = {
    '良': { id: 'firm', name: '良', wet: 0, speed: { '芝': 1, 'ダート': 1 } },
    '稍重': { id: 'good', name: '稍重', wet: 0.35, speed: { '芝': 0.993, 'ダート': 1.004 } },
    '重': { id: 'soft', name: '重', wet: 0.7, speed: { '芝': 0.984, 'ダート': 1.007 } },
    '不良': { id: 'heavy', name: '不良', wet: 1, speed: { '芝': 0.973, 'ダート': 1.0 } }
  };

  const PACES = {
    high: { id: 'high', name: 'ハイペース予想', hint: '先行争い激化。脚をためる差し・追込に展開が向く' },
    middle: { id: 'middle', name: 'ミドルペース予想', hint: '流れは平均的。地力と仕掛けどころの勝負' },
    slow: { id: 'slow', name: 'スローペース予想', hint: '単騎逃げ濃厚。前で運ぶ馬の粘り込みに注意' }
  };
  /** 逃げ馬が1頭もいないスロー予想で使う見立て */
  const PACE_NO_LEADER_HINT = '逃げ馬不在。先行勢の出方次第でスローの瞬発力勝負';

  /**
   * kind: 'passive' = 観戦でも騎乗でも、条件を満たすと自動で発動（ムチでは発動しない）
   *       'active'  = 観戦では条件を満たすと自動で発動、騎乗では残り600mからの最初のムチで発動
   * desc は自動で発動するときの条件と効果。表示用の区分は SKILL_KINDS
   * speed: 速度加算率, dur: 秒, energy: スタミナ増減
   */
  const SKILLS = [
    { id: 'rocket', name: '大逃げロケット', kind: 'passive', styles: ['逃げ'], speed: 0.030, dur: 9, energy: 0.012, desc: 'スタート後200m付近から一気に加速して後続を引き離す' },
    { id: 'mypace', name: 'マイペース魔術師', kind: 'passive', styles: ['逃げ', '先行'], speed: 0, dur: 4, energy: 0.05, desc: '中盤で息を入れ、スタミナを回復する' },
    { id: 'nimaigoshi', name: '鬼の二枚腰', kind: 'active', styles: ['逃げ', '先行'], speed: 0.024, dur: 5, energy: 0.01, desc: '直線で並ばれてから、もうひと伸び' },
    { id: 'nukedashi', name: '王道抜け出し', kind: 'active', styles: ['先行'], speed: 0.026, dur: 5, energy: 0, desc: '残り400m、好位から堂々と抜け出す' },
    { id: 'startdash', name: 'ロケットスタート', kind: 'passive', styles: ['逃げ', '先行'], speed: 0.05, dur: 4, energy: 0.02, desc: 'ゲートを出た直後の加速はピカイチ' },
    { id: 'uchirachi', name: '内ラチ強襲', kind: 'active', styles: ['先行', '差し'], speed: 0.028, dur: 5, energy: 0, desc: '残り400m、内ラチ沿いをこじ開ける' },
    { id: 'ootoikki', name: '大外一気', kind: 'active', styles: ['差し', '追込'], speed: 0.028, dur: 5, energy: 0, desc: '残り400m、大外をまとめて差し切る' },
    { id: 'chokusen', name: '直線一気', kind: 'active', styles: ['追込'], speed: 0.027, dur: 5.5, energy: 0, desc: '残り440m、後方から直線だけで全馬を呑み込む' },
    { id: 'makuri', name: 'まくりの達人', kind: 'active', styles: ['差し', '追込'], speed: 0.022, dur: 7, energy: 0, desc: '残り700mあたりから一気に進出する' },
    { id: 'doronko', name: '不良馬場の鬼', kind: 'passive', styles: null, speed: 0.022, dur: 6, energy: 0.02, desc: '重・不良の残り500mで目が輝く（良・稍重では不発）' },
    { id: 'sandking', name: '砂塵の覇王', kind: 'passive', styles: null, speed: 0.022, dur: 6, energy: 0.02, desc: 'ダートの残り500mで真価を発揮する砂の王者', surface: 'ダート' },
    { id: 'heart', name: '鋼鉄の心臓', kind: 'passive', styles: null, speed: 0, dur: 4, energy: 0.06, desc: '残り800mでスタミナがよみがえる' },
    { id: 'makenki', name: '負けん気全開', kind: 'active', styles: null, speed: 0.024, dur: 4.5, energy: 0, desc: '直線で馬体が併さると燃え上がる' },
    { id: 'stardust', name: '流星の末脚', kind: 'active', styles: ['差し', '追込', '先行'], speed: 0.034, dur: 3.5, energy: 0, desc: '残り200mで一瞬だけ流星になる' }
  ];

  const SKILL_KINDS = {
    passive: { name: '自動', ride: '騎乗中も条件を満たすと自動で発動します（ムチでは発動しません）' },
    active: { name: '勝負', ride: '騎乗中は残り600mからの最初のムチで発動します' }
  };

  const MARKS = [
    { mark: '◎', name: '本命' },
    { mark: '○', name: '対抗' },
    { mark: '▲', name: '単穴' },
    { mark: '△', name: '連下' },
    { mark: '☆', name: '穴馬' }
  ];

  const BET_TYPES = {
    win: { id: 'win', name: '単勝', picks: 1, ordered: false, desc: '1着になる馬を当てる' },
    place: { id: 'place', name: '複勝', picks: 1, ordered: false, desc: '3着以内に入る馬を当てる' },
    quinella: { id: 'quinella', name: '馬連', picks: 2, ordered: false, desc: '1着と2着の組み合わせ（順不同）' },
    wide: { id: 'wide', name: 'ワイド', picks: 2, ordered: false, desc: '3着以内に入る2頭（順不同）' },
    trifecta: { id: 'trifecta', name: '3連単', picks: 3, ordered: true, desc: '1着→2着→3着を着順通りに' }
  };
  const BET_KEYS = ['win', 'place', 'quinella', 'wide', 'trifecta'];

  /** 新聞短評。条件に合うカテゴリから選ぶ */
  const COMMENTS = {
    '◎': ['死角なし。ここは通過点か', '能力最上位、逆らう手なし', '調教は圧巻の一番時計', '記者の財布も全員この馬'],
    '○': ['打倒本命の一番手', '完成度なら本命と互角', '逆転の目は十分にある', '陣営「今度こそ獲ります」'],
    '▲': ['展開ひとつで頭まで', '一発の魅力はメンバー随一', '侮ると痛い目を見る', '本紙・穴デスクの勝負馬'],
    '△': ['堅実派、馬券圏内なら', 'ヒモには必ず入れたい', '善戦マン卒業なるか', '相手なりに走る不思議'],
    '☆': ['人気薄の今こそ狙い目', '大駆けの条件は整った', '忘れた頃にやってくる', '夢を買うならこの一頭'],
    best: ['毛ヅヤはピカピカ、気配絶好', '厩務員が毎朝引きずられる元気', 'パドックで主役確定の出来'],
    bad: ['どうも飼い食いが細い', '調教で道草。気分屋の虫が…', '一度叩いてからが本番か', '本日やや寝不足との噂'],
    mud: ['雨乞いの甲斐あり、泥は庭', '道悪なら話は別、大幅増', '泥んこ遊びが何より好き'],
    mudBad: ['渋った馬場に露骨に嫌な顔', '脚元を汚したくないお坊ちゃま'],
    surfaceBad: ['この馬場は未知数。慣れが鍵', '適性に疑問も力でねじ伏せるか'],
    distanceBad: ['距離適性は正直なところ微妙', '守備範囲外。折り合い次第'],
    '逃げ': ['ハナを切れば止まらない', '行くしかない！単騎なら怖い', 'テンの速さは現役屈指'],
    '先行': ['好位から正攻法で押し切る', '自在性が武器、崩れ知らず', '優等生の競馬に徹する'],
    '差し': ['ため利けば切れる脚', '前が流れれば出番は来る', '直線の進路取りがすべて'],
    '追込': ['届くか届かぬか、そこが浪漫', '4角最後方からが見せ場', '上がり勝負なら負けない'],
    owned: ['オーナーの夢を背負って', '厩舎一丸、仕上げに抜かりなし', '愛馬の晴れ舞台、声援を力に'],
    rival: ['実績は本物、ここも主役候補', 'あの激走をもう一度', '追われる立場で迎える大一番'],
    low: ['参加することに意義がある', '無欲の一発だけが頼り', 'ここでは荷が重いか', '応援馬券はお早めに']
  };

  /** 実況。{h}=馬名 {h2}=相手 {s}=スキル {x}=補足 */
  const COMMENTARY = {
    fanfare: ['場内にファンファーレが鳴り響きます！', 'さあ、手拍子とともにファンファーレ！'],
    gateIn: ['各馬、ゲートに収まって…態勢完了！', '最後の一頭がゲートイン。さあ、スタートを待つだけ！'],
    start: ['スタートしました！', 'ゲートが開いた！スタートです！', 'スタート！まずまず揃いました！'],
    late: ['おっと{h}、出遅れた！', '{h}は立ち遅れ！後方からの競馬です'],
    settle: ['ハナを切るのは{h}！', '{h}がスッと先頭に立ちました', 'まず行ったのは{h}、軽快に飛ばします'],
    order: ['先頭{h}、2番手に{h2}、続いて{x}', '隊列は{h}が引っ張って{h2}、その後ろに{x}'],
    stand: ['スタンド前を通過！大歓声がこだまします', '満員のスタンド前、各馬が駆け抜けていきます'],
    paceHigh: ['{x}通過、これは速い！ハイペース！', '{x}！かなり飛ばしています、前は苦しいか'],
    paceMiddle: ['{x}通過、平均的な流れです', '{x}、淀みのないペースで進みます'],
    paceSlow: ['{x}通過、ゆったりとしたスローペース', '{x}！これは遅い、前の馬に有利か'],
    corner3: ['3コーナーにかかって、先頭は依然{h}！', '3コーナーのカーブ、{h}が引き連れて回ります'],
    corner4: ['さあ4コーナー！各馬の手が動き始めた！', '4コーナーを回る！外から{h2}も上がってくる！'],
    spurt: ['残り600を切った！ペースが上がる！', '残り600！さあ勝負どころ！'],
    straight: ['最後の直線！先頭は{h}！', 'さあ直線コース！{h}先頭、逃げ込みを図る！', '直線に向いた！{h}先頭！後続も殺到！'],
    r400: ['残り400！先頭{h}、{h2}が迫る！', '残り400を切って{h}！2番手{h2}！'],
    r200: ['残り200！{h}か！{h2}か！', '残り200！{h}先頭！{h2}が食い下がる！'],
    lead: ['{h}が先頭に躍り出た！', 'かわした！{h}先頭！', '代わって先頭は{h}！'],
    charge: ['外から{h}！すごい脚だ！', '来た来た！{h}が飛んできた！', '{h}がグングン伸びてくる！'],
    chargeIn: ['内を突いて{h}！', '最内から{h}がスルスルと伸びる！'],
    blocked: ['{h}、前が壁！進路がない！', '{h}は包まれた！追い出せない！'],
    tired: ['{h}は一杯になった！', '{h}、脚が上がった！苦しい！'],
    duel: ['{h}と{h2}！馬体を併せて叩き合い！', '{h}か{h2}か！壮絶な追い比べ！'],
    skill: ['{h}、{s}が炸裂！', '出た！{h}の「{s}」！', 'これぞ{h}の真骨頂、{s}！'],
    whipFirst: ['{h}にムチが入った！', '鞍上のムチに応える{h}！'],
    overheat: ['{h}、追い過ぎか！フォームが乱れた！', '{h}がよれた！ムチの入れ過ぎだ！'],
    close: ['並んでゴールイン！！これは際どい！', '全く並んだ！！わからない！！'],
    win: ['{h}、いま先頭でゴールイン！！', '{h}だ！{h}だ！{x}を制したのは{h}！！', '勝ったのは{h}！！やりました！'],
    winBig: ['{h}、圧勝！！後続を大きく突き放した！', '強い！強すぎる{h}！！独走でゴールイン！'],
    photo: ['写真判定です。場内がどよめいています…', '際どい勝負は写真判定に委ねられました…'],
    // Ver 2.0: 愛馬・ライバル・伝説馬
    headLegend: ['伝説の招待馬、{s}こと{h}が{x}に降臨！', '場内騒然！{s}{h}が{x}に帰ってきた！'],
    headDuel: ['愛馬{h}と{s}{h2}、因縁の対決！'],
    headRival: ['{s}{h}が{x}に挑む！'],
    headOwned: ['愛馬{h}、夢を乗せていざ{x}へ！'],
    leadOwned: ['愛馬{h}が先頭だ！オーナーの夢が走る！', '来た！愛馬{h}、堂々と先頭へ！'],
    leadLegend: ['伝説の{h}が先頭！やはり格が違うのか！'],
    duelRival: ['愛馬{h}と{s}{h2}！因縁の叩き合い！'],
    winOwned: ['愛馬{h}、いま先頭でゴールイン！！オーナーの夢が叶った！', '{h}だ！愛馬{h}が{x}を制した！！'],
    winLegend: ['伝説は伝説のまま！{h}、貫禄の勝利！！'],
    winGiant: ['{h}が伝説を超えた！！{x}に新たな主役の誕生です！']
  };

  /* ------------------------------------------------------------------ *
   * Ver 2.0: 風・伝説馬・ライバル・配合相手・できごと
   * ------------------------------------------------------------------ */
  /** 最後の直線だけに効く風。約35%のレースで吹く */
  const WINDS = {
    '無風': { id: 'calm', name: '無風', weight: 65, hint: '' },
    '追い風': { id: 'tail', name: '追い風', weight: 17.5, hint: '直線は速さ勝負' },
    '向かい風': { id: 'head', name: '向かい風', weight: 17.5, hint: '直線の単騎先頭は苦しい' }
  };

  /** 得意距離(m)とレース距離の差 → 距離適性 */
  const distanceGrade = (best, distance) => {
    const d = Math.abs(best - distance);
    return d <= 100 ? 'S' : d <= 250 ? 'A' : d <= 500 ? 'B' : d <= 900 ? 'C' : 'D';
  };

  /** 伝説の招待馬。races: 招待されるレース / best: 得意距離 */
  const LEGENDS = [
    { id: 'raiko', name: 'イッセンノヒカリ', epithet: '電撃の一閃', sex: '牡', age: 5, coat: 'kurige', style: '先行', best: 1200, races: ['takamatsu'], stats: { speed: 93, stamina: 80, burst: 87, guts: 82 }, apt: { turf: 'S', dirt: 'B', heavy: 'B' }, skill: 'startdash', comment: '一瞬で千二を駆け抜けた伝説' },
    { id: 'sabaku', name: 'スナノコウテイ', epithet: '砂の皇帝', sex: '牡', age: 6, coat: 'tochi', style: '先行', best: 2000, races: ['teio'], stats: { speed: 88, stamina: 89, burst: 81, guts: 90 }, apt: { turf: 'D', dirt: 'S', heavy: 'A' }, skill: 'sandking', comment: '砂の上で背中を見た者なし' },
    { id: 'hakugin', name: 'ハクギンノツバサ', epithet: '白銀の翼', sex: '牝', age: 5, coat: 'ashige', style: '差し', best: 2000, races: ['tennosho', 'arima'], stats: { speed: 87, stamina: 82, burst: 92, guts: 81 }, apt: { turf: 'S', dirt: 'C', heavy: 'C' }, skill: 'ootoikki', comment: '大外を翔ぶ芦毛の女王' },
    { id: 'tenku', name: 'テンクウノハオウ', epithet: '天空の覇王', sex: '牡', age: 4, coat: 'kurokage', style: '逃げ', best: 2000, races: ['takamatsu', 'tennosho'], stats: { speed: 92, stamina: 85, burst: 80, guts: 86 }, apt: { turf: 'S', dirt: 'B', heavy: 'B' }, skill: 'rocket', comment: '影さえ踏ませぬ大逃げの王' },
    { id: 'mikazuki', name: 'ヨルノミカヅキ', epithet: '漆黒の三日月', sex: '牡', age: 5, coat: 'aoge', style: '追込', best: 2400, races: ['teio', 'arima'], stats: { speed: 84, stamina: 88, burst: 93, guts: 83 }, apt: { turf: 'A', dirt: 'A', heavy: 'A' }, skill: 'chokusen', comment: '最後方から闇を裂く黒い影' },
    { id: 'ogon', name: 'オウゴンノアサ', epithet: '黄金の夜明け', sex: '牡', age: 6, coat: 'kurige', style: '先行', best: 2500, races: ['tennosho', 'arima'], stats: { speed: 85, stamina: 93, burst: 82, guts: 91 }, apt: { turf: 'S', dirt: 'C', heavy: 'A' }, skill: 'nimaigoshi', comment: '並ばれてから負けた記憶なし' }
  ];

  /** 前走までのG1で活躍した馬の肩書き。rank が大きいほど優先して残す */
  const RIVAL_TITLES = {
    derby: { name: 'ダービー馬', rank: 7 }, arima: { name: 'グランプリ馬', rank: 6 }, tennosho: { name: '天皇賞馬', rank: 5 },
    satsuki: { name: '皐月賞馬', rank: 4 }, teio: { name: '帝王賞馬', rank: 3 }, takamatsu: { name: '電撃王', rank: 2 },
    champion: { name: '前年王者', rank: 1 }, rival: { name: '宿敵', rank: 0 }
  };

  /** 配合相手。tilt は能力の傾きだけを決め、平均は上げない */
  const SIRES = [
    { id: 'hayate', name: 'ハヤテノキズナ', coat: 'kurige', style: '逃げ', line: '快速', best: 1600, skill: 'startdash', tilt: { speed: 4, stamina: -2, burst: 0, guts: -2 }, apt: { turf: 'A', dirt: 'B', heavy: 'C' }, blurb: '前へ行く速さを伝える' },
    { id: 'oozora', name: 'アオゾラノチカイ', coat: 'kage', style: '先行', line: '王道', best: 2200, skill: 'nukedashi', tilt: { speed: 1, stamina: 1, burst: -1, guts: -1 }, apt: { turf: 'A', dirt: 'C', heavy: 'B' }, blurb: '素直で崩れない万能型' },
    { id: 'inazuma', name: 'シデンイッセン', coat: 'aokage', style: '差し', line: '瞬発', best: 2000, skill: 'stardust', tilt: { speed: 0, stamina: -2, burst: 4, guts: -2 }, apt: { turf: 'A', dirt: 'D', heavy: 'C' }, blurb: '直線の切れ味が身上' },
    { id: 'yamabiko', name: 'ヤマビコタイコ', coat: 'kurokage', style: '追込', line: '持久', best: 2500, skill: 'heart', tilt: { speed: -2, stamina: 4, burst: 0, guts: -2 }, apt: { turf: 'B', dirt: 'B', heavy: 'A' }, blurb: '長く脚を使えるスタミナ型' },
    { id: 'sunaarashi', name: 'スナアラシマル', coat: 'tochi', style: '先行', line: '剛力', best: 1900, skill: 'sandking', tilt: { speed: 0, stamina: 0, burst: -3, guts: 3 }, apt: { turf: 'C', dirt: 'A', heavy: 'A' }, blurb: 'ダートと道悪に強いパワー型' },
    { id: 'yukimi', name: 'ユキミザクラ', coat: 'shiroge', style: '差し', line: '闘魂', best: 2300, skill: 'makenki', tilt: { speed: -1, stamina: 0, burst: 0, guts: 1 }, apt: { turf: 'A', dirt: 'C', heavy: 'B' }, blurb: '並んでからが強い勝負根性' }
  ];
  const NICKS = {
    快速: ['韋駄天ニックス', '先手必勝配合'], 王道: ['クラシック黄金配合', '優等生ニックス'], 瞬発: ['末脚爆発ニックス', '稲妻配合'],
    持久: ['無尽蔵スタミナ配合', '長距離ロマン配合'], 剛力: ['泥んこ上等ニックス', '砂の怪力配合'], 闘魂: ['負けず嫌いニックス', '土俵際配合']
  };

  /** 馬主・調教 */
  const STABLE = {
    lease: { price: 0, level: 71, share: 0.5 }, shelf: [{ price: 3000, level: 73.5 }, { price: 5000, level: 76 }],
    breedPrice: 2000, hallMax: 12, rideShare: 0.5,
    fatigue: [{ id: 'fresh', name: '元気', max: 39 }, { id: 'tired', name: 'やや疲れ', max: 69 }, { id: 'worn', name: '要休養', max: 100 }]
  };
  const TRAININGS = [
    { id: 'slope', name: '坂路追い切り', gain: ['speed', 'burst'], fatigue: 22, desc: 'スピードと瞬発力。調子が動くことも' },
    { id: 'wood', name: 'ウッド長め', gain: ['stamina', 'guts'], fatigue: 18, desc: 'スタミナと根性をじっくり' },
    { id: 'gate', name: 'ゲート・併せ馬', gain: [], fatigue: 12, desc: '出遅れが減り、調子が1段上がる' },
    { id: 'rest', name: '放牧・リフレッシュ', gain: [], fatigue: -40, desc: '疲れを大きく抜き、調子を整える' }
  ];

  /**
   * 発走前のできごと。1レース1回、選び直しなし。
   * effect: { cost, cash, clue(実際の出走馬から求める情報), rideStart, fatigue, condition, gate, stat, pro }
   * done: 結果の一文（clue のときは情報文がそのまま結果になる）
   */
  const EVENTS = [
    { id: 'rain', title: '通り雨予報の読み', text: '雨雲レーダーを前に、記者席がざわついている。', choices: [
      { label: '道悪の巧者を探す', effect: { clue: 'heavy' } }, { label: '切れ味を信じる', effect: { clue: 'burst' } }] },
    { id: 'memo', title: 'トラックマン極秘メモ', text: '「今朝の気配、全部見てきたよ」と記者が手帳を開く。', choices: [
      { label: '買い取る', effect: { cost: 500, clue: 'hot' } }, { label: '肩越しにのぞく', effect: { clue: 'hotPair' } }] },
    { id: 'buzz', title: 'パドックのざわめき', text: '柵の両端で、違う種類のどよめきが上がった。', choices: [
      { label: '感嘆の声のほうへ', effect: { clue: 'hotPair' } }, { label: '心配の声のほうへ', effect: { clue: 'tensePair' } }] },
    { id: 'chat', title: '名手との雑談', text: '検量室の前で、名手がひとつだけ質問を許してくれた。', choices: [
      { label: 'スタートのコツは？', effect: { rideStart: true }, done: 'コツをつかんだ。このレースは騎乗しても出遅れない' }, { label: 'しぶとい馬は？', effect: { clue: 'stamina' } }] },
    { id: 'gust', title: '強風対策会議', windy: true, text: '旗がちぎれそうだ。直線の風をどう読む？', choices: [
      { label: '風に耐える馬を探す', effect: { clue: 'stamina' } }, { label: '風に乗る馬を探す', effect: { clue: 'speed' } }] },
    { id: 'fans', title: 'ファン投票の熱気', text: '横断幕が揺れ、スタンドは早くも満員だ。', choices: [
      { label: '1番人気の様子を見る', effect: { clue: 'fav' } }, { label: '人気薄を応援する', effect: { clue: 'longshot' } }] },
    { id: 'rumor', title: '謎の穴馬の噂', text: '「人気薄に、とんでもないのがいるらしい」', choices: [
      { label: '情報屋に確かめる', effect: { cost: 300, clue: 'dark' } }, { label: '危ない馬だけ聞く', effect: { clue: 'tensePair' } }] },
    { id: 'turf', title: '馬場整備スタッフの独り言', text: '「今日の馬場はなあ…」と、砂を払いながらつぶやいた。', choices: [
      { label: '内側の傷みを聞く', effect: { clue: 'rail' } }, { label: '道悪の話を聞く', effect: { clue: 'heavy' } }] },

    { id: 'carrot', own: true, title: 'ニンジン争奪戦', text: '{h}が隣の馬房のニンジンまで狙っている。', choices: [
      { label: '好きなだけどうぞ', effect: { condition: 1, fatigue: 12 }, done: '大満足で調子アップ。ただし体は少し重い' }, { label: '腹八分で', effect: { fatigue: -10 }, done: '軽めの食事で体がすっきりした' }] },
    { id: 'offer', own: true, title: 'ベテラン名手からの騎乗オファー', text: '「この馬、一度乗ってみたかったんだ」', choices: [
      { label: '今回だけ任せる', effect: { cost: 500, pro: true }, done: '名手が手綱を取る。愛馬をAI騎手に任せる場合のみ有効（自分で乗ると無効）' }, { label: 'いつもの騎手と練習', effect: { gate: 1, fatigue: 6 }, done: '呼吸が合い、スタートが安定してきた' }] },
    { id: 'thanks', own: true, title: 'ファン感謝イベント', text: '{h}と写真を撮りたいファンの列ができている。', choices: [
      { label: '参加する', effect: { cash: 300, fatigue: 14 }, done: '謝礼¥300。人気者は少し気疲れした' }, { label: '静かに過ごす', effect: { fatigue: -12 }, done: '馬房でぐっすり。疲れが抜けた' }] },
    { id: 'spark', own: true, title: '併せ馬での覚醒', text: '先輩馬に並びかけた瞬間、{h}の目の色が変わった。', choices: [
      { label: 'もう一本行く', effect: { stat: 'guts', fatigue: 16 }, done: '負けん気に火がついた。根性＋1' }, { label: 'いい形で終える', effect: { fatigue: -8 }, done: '気分よく終了。疲れを残さなかった' }] },
    { id: 'trip', own: true, title: '遠征の落ち着き', text: '輸送のトラックが着いた。いつ競馬場に入る？', choices: [
      { label: '前日に入る', effect: { cost: 300, condition: 1 }, done: '環境に慣れて調子が上がった' }, { label: '当日に入る', effect: { gate: 1, fatigue: 8 }, done: '輸送に動じない度胸がついた。スタート安定' }] },
    { id: 'gear', own: true, title: '馬具調整の選択', text: '装蹄師が二つの道具箱を並べた。', choices: [
      { label: 'メンコで落ち着かせる', effect: { gate: 1 }, done: '音に動じなくなり、スタートが安定' }, { label: '軽い蹄鉄に替える', effect: { stat: 'speed', fatigue: 10 }, done: '軽やかな走りに。スピード＋1' }] },
    { id: 'cat', own: true, title: '厩舎ネコの居候', text: '{h}の背中で、三毛猫が丸くなって寝ている。', choices: [
      { label: '一緒に昼寝', effect: { fatigue: -14 }, done: 'つられて熟睡。疲れが抜けた' }, { label: '猫を連れて散歩', effect: { stat: 'stamina', fatigue: 9 }, done: '長い散歩になった。スタミナ＋1' }] }
  ];

  const TITLES = [
    { min: 0, name: '新米ファン' }, { min: 20000, name: '馬券修行中' }, { min: 50000, name: '穴党エース' },
    { min: 100000, name: '相馬眼の持ち主' }, { min: 300000, name: '馬券名人' }, { min: 1000000, name: '伝説の勝負師' }
  ];

  const ECONOMY = { startBankroll: 10000, bailout: 3000, minUnit: 100, maxTickets: 20, quickStakes: [100, 500, 1000, 5000] };

  const KeibaData = {
    RACES, BRACKETS, COATS, NAME_HEADS, NAME_TAILS, NAME_SPECIALS, JOCKEYS, STYLES, STYLE_KEYS, STATS, GRADES,
    CONDITIONS, WEATHERS, TRACKS, PACES, PACE_NO_LEADER_HINT, SKILLS, SKILL_KINDS, MARKS, BET_TYPES, BET_KEYS, COMMENTS, COMMENTARY, TITLES, ECONOMY,
    WINDS, distanceGrade, LEGENDS, RIVAL_TITLES, SIRES, NICKS, STABLE, TRAININGS, EVENTS
  };

  if (root) root.KeibaData = KeibaData;
  if (typeof module !== 'undefined' && module.exports) module.exports = KeibaData;
})(typeof window !== 'undefined' ? window : null);
