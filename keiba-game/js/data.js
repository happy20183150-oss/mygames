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
    photo: ['写真判定です。場内がどよめいています…', '際どい勝負は写真判定に委ねられました…']
  };

  const TITLES = [
    { min: 0, name: '新米ファン' }, { min: 20000, name: '馬券修行中' }, { min: 50000, name: '穴党エース' },
    { min: 100000, name: '相馬眼の持ち主' }, { min: 300000, name: '馬券名人' }, { min: 1000000, name: '伝説の勝負師' }
  ];

  const ECONOMY = { startBankroll: 10000, bailout: 3000, minUnit: 100, maxTickets: 20, quickStakes: [100, 500, 1000, 5000] };

  const KeibaData = {
    RACES, BRACKETS, COATS, NAME_HEADS, NAME_TAILS, NAME_SPECIALS, JOCKEYS, STYLES, STYLE_KEYS, STATS, GRADES,
    CONDITIONS, WEATHERS, TRACKS, PACES, SKILLS, SKILL_KINDS, MARKS, BET_TYPES, BET_KEYS, COMMENTS, COMMENTARY, TITLES, ECONOMY
  };

  if (root) root.KeibaData = KeibaData;
  if (typeof module !== 'undefined' && module.exports) module.exports = KeibaData;
})(typeof window !== 'undefined' ? window : null);
