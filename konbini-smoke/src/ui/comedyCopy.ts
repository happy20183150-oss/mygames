import type {
  ClerkMood,
  EndingId,
  HeadId,
  InterrogationOutcome,
  MinigameKind,
  PropId,
  RankGrade,
  StageId,
  SynergyId,
  TouchPanelDecoyKind,
} from '../shared';

/* ------------------------------------------------------------------ */
/* 入店モノローグ                                                       */
/* ------------------------------------------------------------------ */

export interface IntroScript {
  /** 主人公の心の声（ナレーション枠） */
  narration: string;
  /** 主人公が実際に口に出すセリフ */
  hero: string;
  /** 店員の第一声 */
  clerk: string;
  /** 店員紹介の煽りコピー */
  tagline: string;
}

export const INTROS: Record<StageId, IntroScript> = {
  'stage-1': {
    narration:
      '深夜2時。俺の名はタケシ、38歳（設定）。職業、IT企業の部長（設定）。妻と子ども2人（設定）。なお弟の塾の時間は本物だ。',
    hero: '「フッ…今夜も残業（宿題）が長引いちまった」',
    clerk: '「しゃーせー……ふぁ……お客さん、なんか縦に長くないスか……」',
    tagline: '眠気が最大のセキュリティホール',
  },
  'stage-2': {
    narration:
      '夕方の団地前。相手は勤続28年。この町の子どもの身長を、柱の傷より正確に覚えている女だ。',
    hero: '「やあ奥さん。最近どうも、ひざがね（未経験）」',
    clerk: '「あらいらっしゃい！…あんた、タケちゃんに似てるわねぇ？」',
    tagline: '町内会ネットワークの中枢サーバー',
  },
  'stage-3': {
    narration:
      '黒崎リョウ、22歳。推理小説の読みすぎで、レシートの折り目からも犯人を導き出す。俺はまだ何もしていない。たぶん。',
    hero: '「探偵くん、君の推理は…コーヒーより苦いな（飲めない）」',
    clerk: '「入店から4秒。すでに矛盾が7つ。…面白くなってきました」',
    tagline: '時給1,100円の名探偵',
  },
  'stage-4': {
    narration:
      '権藤オーナーの「いらっしゃいませ」は震度2。去年、挨拶だけで自動ドアを3枚割ったという。',
    hero: '「て、店長！お互いこの歳になると…背中で語りますなァ！」',
    clerk: '「ルァッシャイィィ！！！！ いいガタイだなァ！？ 中身を見せろォ！！」',
    tagline: '声量、物理。眼圧、物理。',
  },
  'stage-5': {
    narration:
      '時刻は深夜0時。ついに現れた、AI年齢査定レジ神。学習データは全国38歳・120万人分のため息。',
    hero: '「機械に測れるかよ。俺の…小6からの重みがな」',
    clerk: '「スキャン開始。推定年齢：じゅう…エラー。ヒゲ：紙。身長：二人分」',
    tagline: '全店舗のプライドを賭けた最終査定',
  },
};

/* ------------------------------------------------------------------ */
/* 店員のひとこと（イベント連動）                                       */
/* ------------------------------------------------------------------ */

export type BarkKey =
  | 'enter'
  | 'mustache'
  | 'sneeze'
  | 'crack'
  | 'demon'
  | 'dandy'
  | 'answerGood'
  | 'answerBad'
  | 'answerTimeout'
  | 'gazePerfect'
  | 'gazeMiss'
  | 'panelHit'
  | 'panelDecoy'
  | 'gadget'
  | 'danger'
  | 'waveClear'
  | 'win'
  | 'lose';

export const CLERK_BARKS: Record<StageId, Record<BarkKey, string[]>> = {
  'stage-1': {
    enter: ['しゃーせー…（寝てた）', 'あ、起きてます。起きてますよ'],
    mustache: ['ヒゲ…めくれてません？夢？', '最近のヒゲ、着脱式なんスね…'],
    sneeze: ['コートがくしゃみした…？', '二人分聞こえたの、寝不足かな…'],
    crack: ['レンジ鳴りました？', '今の、電子音スか？'],
    demon: ['冷蔵庫の下から声した…', 'あ、地獄の人ですか。袋いります？'],
    dandy: ['渋っ…子守唄みたい…', 'いい声…寝ちゃう…'],
    answerGood: ['大人って大変スね…', 'ワカリミが深いス…'],
    answerBad: ['え、今なんて？', '…さすがに目ぇ覚めました'],
    answerTimeout: ['お客さんも寝てました？', '…フリーズ？再起動します？'],
    gazePerfect: ['ふぁ…何見てたんだっけ', 'まぶたが勝った…'],
    gazeMiss: ['…あれ、ランドセル？', '靴ひも、マジックテープっスね'],
    panelHit: ['おー、押せた。えらい', 'ナイスタップっス'],
    panelDecoy: ['「いいえ」って押しましたよね今', '正直な人だ…'],
    gadget: ['うわ、まぶし…', 'なんか…すごそう（小並感）'],
    danger: ['…目が、冴えてきた…！', '店長に電話…番号なんだっけ'],
    waveClear: ['まあ…いっか', 'もう眠いんでOKで'],
    win: ['あざしたー…おやすみなさい…', '大人っスね…たぶん…'],
    lose: ['さすがに起きたっス', '帰って寝てください。僕も寝たい'],
  },
  'stage-2': {
    enter: ['あら〜！大きくなっ…どちら様？', 'いらっしゃい、飴あるわよ'],
    mustache: ['あんた、ヒゲが家出してるわよ', 'アロンアルファ貸そうか？'],
    sneeze: ['お腹のあたり、風邪ひいてない？', '下の子に上着着せなさい！'],
    crack: ['あらやだ、カナリア？', '変声期？懐かしいわねぇ'],
    demon: ['うちの亭主の寝言だわ', 'のど、はちみつ舐めなさい'],
    dandy: ['やだ、惚れちゃうじゃない', '昔のスターみたいねぇ♡'],
    answerGood: ['わかるわ〜うちも同じ！', '苦労してるのねぇ…飴ちゃん食べな'],
    answerBad: ['お母さんに電話するわね？', 'それ、二中のタケちゃんも言ってた'],
    answerTimeout: ['黙っちゃって。図星ね？', '耳が遠いの？私より？'],
    gazePerfect: ['目にゴミが入っちゃった', 'あら、特売のチラシどこかしら'],
    gazeMiss: ['その目…お母さんそっくり！', 'ほっぺにご飯粒ついてるわよ'],
    panelHit: ['はい上手上手', '指がつるつるねぇ…'],
    panelDecoy: ['お母さんならさっき来たわよ', 'おつかい？えらいわねぇ！'],
    gadget: ['あら立派！回覧板に載せるわ', 'うちの息子に見せたいわ〜'],
    danger: ['町内会、集合かけるわよ？', 'LINEグループに投稿したわ'],
    waveClear: ['まあ、そういう人もいるわね', '人生いろいろよ'],
    win: ['飴おまけしといたわ♡', 'お父さんによろし…あら違った'],
    lose: ['ほら、一緒におうち帰ろうね', 'お母さん、すぐ来るって'],
  },
  'stage-3': {
    enter: ['犯人は…この自動ドアを通った', '観察を始めます'],
    mustache: ['ニチバン製。証拠品Aです', 'ヒゲの端が真実を語っている…！'],
    sneeze: ['くしゃみの高さが1m低い…！', '共犯者は、コートの中だ'],
    crack: ['今の周波数、変声期前！', '声紋が悲鳴を上げている'],
    demon: ['犯人は…地底人…？', '読者を惑わす叙述トリックか'],
    dandy: ['くっ…渋すぎて推理が鈍る', 'アリバイのある声だ…'],
    answerGood: ['矛盾が…ない、だと…？', '私の推理ノートが白紙に…'],
    answerBad: ['語るに落ちましたね', '異議あり！！…あ、違う作品だ'],
    answerTimeout: ['沈黙は自白と同じです', '…その間。4.2秒。クロ。'],
    gazePerfect: ['レンズが曇った…！', '視線誘導…ミスディレクションか'],
    gazeMiss: ['見えた！シャツに名札の跡！', '上履き。決定的証拠だ'],
    panelHit: ['その指さばき、手練れ…', '指紋、いただきました'],
    panelDecoy: ['真実はいつも「いいえ」！', '指は嘘をつけない'],
    gadget: ['くっ、想定外の新証拠！', '伏線になかったぞ！？'],
    danger: ['全員、広間に集めます', 'クライマックスのBGMを！'],
    waveClear: ['…次の章へ進みましょう', '保留。だが栞は挟んだ'],
    win: ['完敗だ…続編で会いましょう', '迷宮入り、ですね'],
    lose: ['犯人は、あなた「たち」だ！', 'Q.E.D.（証明終了）'],
  },
  'stage-4': {
    enter: ['ルァッシャイィィィ！！', '声が小さいッ！！（無言）'],
    mustache: ['ヒゲは気合いで生やせェ！！', '俺のヒゲは溶接だぞォ！！'],
    sneeze: ['腹筋がくしゃみしたァ！？', 'いい風だァ！！もう一発ッ！！'],
    crack: ['腹から声出せェェ！！', 'ホイッスルかと思ったぞォ！！'],
    demon: ['イイ声だァ！採用ッ！！', '張り合うかァ！？ ゴォォォ！！'],
    dandy: ['沁みるゥ！！演歌かァ！！', '漢の低音ォ！！'],
    answerGood: ['わかるゥ！！抱きしめたいッ！', '昭和魂、感じたァ！！'],
    answerBad: ['漢がウソをつくなァ！！', '眉毛が警報を鳴らしたぞォ！'],
    answerTimeout: ['返事は「ハイ」だァ！！', '考えるな、叫べェ！！'],
    gazePerfect: ['ぬゥ…老眼がッ！！', 'いい受け身だァ！！'],
    gazeMiss: ['見切ったァァ！！', 'その膝ッ！絆創膏ォ！！'],
    panelHit: ['いい突きだァ！！', '正拳タップ、一本ッ！！'],
    panelDecoy: ['正直でよろしいッ！！退場ッ！', '母ちゃん大事にしろォ！！'],
    gadget: ['なッ…漢の小道具ォ！？', 'まぶしいッ！！人生がッ！！'],
    danger: ['ドアを閉めろォ！！塩をまけェ！！', '拳で年齢確認するかァ！？'],
    waveClear: ['第二関節まで認めたァ！', '次ッ！！次いくぞォ！！'],
    win: ['うちで店長やらねェか！？', '持ってけ漢ォ！！涙で前が見えん！'],
    lose: ['十年早ェ！！いや六年だァ！！', '背が伸びたら面接に来いッ！'],
  },
  'stage-5': {
    enter: ['ﾋﾟﾎﾟ。貫禄ヲ検出…シマセン', 'エリカ「本社から来ました」'],
    mustache: ['ヒゲ接着強度：12%', '素材：画用紙（図工用）'],
    sneeze: ['生体反応：2。バグデスカ？', 'エリカ「…割り勘の身長？」'],
    crack: ['超音波ヲ検知。コウモリ？', 'エリカ「グラス割れたんだけど」'],
    demon: ['周波数：地獄。対応外デス', 'エリカ「機材が怯えてる」'],
    dandy: ['ﾄｩﾝｸ…？未知ノ変数', 'エリカ「声だけ採用」'],
    answerGood: ['哀愁：38歳相当。クッ…', 'エリカ「うちの部長と同じこと言う」'],
    answerBad: ['ウソ確率：99.8%', 'エリカ「議事録、残ってます」'],
    answerTimeout: ['応答ナシ。通信料金未払イ？', 'エリカ「持ち帰り検討は禁止」'],
    gazePerfect: ['スキャン妨害…咳払イ！？', 'エリカ「カメラ拭いて」'],
    gazeMiss: ['骨端線、確認。成長期デス', 'エリカ「お肌ツヤツヤ。許せない」'],
    panelHit: ['入力受理。ナゼ受理シタ？', 'エリカ「UI、作り直して」'],
    panelDecoy: ['正直スコア：100点', 'エリカ「お母さんに繋ぎますね」'],
    gadget: ['解析不能ナ小道具！！', 'エリカ「資料にない！！」'],
    danger: ['警告。警告。中2。中2。', 'エリカ「本部、応答願います」'],
    waveClear: ['再計算中…再計算中…', 'エリカ「…次のテスト、出して」'],
    win: ['年齢：測定不能。参リマシタ', 'エリカ「来期の部長、お願いします」'],
    lose: ['判定：14.2歳。ｵｶｴﾘｸﾀﾞｻｲ', 'エリカ「宿題やってから来て」'],
  },
};

export function pickBark(stageId: StageId, key: BarkKey, seed: number): string {
  const lines = CLERK_BARKS[stageId][key];
  return lines[Math.abs(Math.floor(seed)) % lines.length] ?? '';
}

/** 主人公の心の声。イベントでたまに漏れる。 */
export const HERO_BARKS: Partial<Record<BarkKey, string[]>> = {
  mustache: ['（ヒゲーッ！戻れーッ！）', '（テープ代ケチるんじゃなかった）'],
  sneeze: ['（弟よ…耐えろ…！）', '「い、今のは俺の膝だ」'],
  crack: ['「ピヨッ…ゴホン！風邪だ」', '（声帯が中2のままだ！）'],
  dandy: ['「……フッ（決まった）」', '（今の俺、完全に部長）'],
  gazeMiss: ['（見るな！そこは上履き！）', '（目が合った！終わる！）'],
  panelDecoy: ['（指が！指が正直すぎる！）', '「手が…滑った（本音）」'],
  gadget: ['「これが…大人の余裕だ」', '「見たまえ。そして忘れたまえ」'],
};

/* ------------------------------------------------------------------ */
/* 漫画オノマトペ＆カットイン                                           */
/* ------------------------------------------------------------------ */

export const SFX_WORDS = {
  door: ['ウィーン', 'ピロリロ〜♪'],
  mustacheWarn: ['ペロ…', 'ペロン!!', 'ベリッ'],
  mustacheFixed: ['ペタッ！', 'ギュムッ！', 'ピトッ！'],
  sneeze: ['ブェックション!!', 'ヘックシ!!', 'ブォォン'],
  crack: ['ピヨッ!?', 'キュイッ!?', 'ピェッ!?'],
  demon: ['ゴゴゴ…', 'ヴォォォ', 'ズモモモ'],
  dandy: ['ダンディ!!', '渋ッ!!', 'ズゥン…♡'],
  answerDandy: ['ドンッ！', '名回答!!', '貫禄!!'],
  answerSafe: ['セーフ…', 'ギリッ', 'ﾎｯ…'],
  bluffWin: ['キュピーン!!', '通った!?', 'ハッタリ成功!!'],
  bluffFail: ['ガーン!!', '墓穴!!', 'シーン…'],
  timeout: ['………', 'カァー（カラス）', 'チーン'],
  gazePerfect: ['ゴホンッ!!', '完全回避!!', 'キュピーン'],
  gazeGood: ['コホン', 'スッ…', 'ナイス咳'],
  gazeMiss: ['ギロッ!!', 'ジィィ…!!', 'ジュッ!!'],
  panelHit: ['ポチッ！', 'ターンッ！', 'ッシャア!!'],
  panelDecoy: ['ブブーッ!!', 'そっち!?', 'ちがう!!'],
  panelDodge: ['ヒョイ', 'スカッ', 'ニョロ', 'サッ'],
  danger: ['ゴゴゴゴゴ', 'ザワ…ザワ…', 'ドドドド'],
  waveClear: ['突破!!', 'よっしゃ!!', '切り抜けた!!'],
} as const;

export type SfxWordKey = keyof typeof SFX_WORDS;

export function pickSfx(key: SfxWordKey, seed: number): string {
  const words = SFX_WORDS[key];
  return words[Math.abs(Math.floor(seed)) % words.length] ?? '';
}

export interface CutInCopy {
  headline: string;
  sub: string;
  sfx: string;
}

export const GADGET_CUTINS: Record<PropId, CutInCopy> = {
  'fake-car-keys': {
    headline: '高級車キー見せつけ!!',
    sub: '「外に停めたベンツがね（自転車）」',
    sfx: 'チャラァ…ッ！',
  },
  'nikkei-newspaper': {
    headline: '逆さ日経ニュース解説!!',
    sub: '「円安がねえ…（上下も逆）」',
    sfx: 'バサァッ!!',
  },
  'voice-lozenge': {
    headline: '激辛のど飴ブースト!!',
    sub: '「喉が…燃える…これが…大人…！」',
    sfx: 'カァァーッ!!',
  },
  'fake-id-sketch': {
    headline: '堂々フェイクID提示!!',
    sub: '「写真写りは…クレヨン派でね」',
    sfx: 'ババァーン!!',
  },
  'canned-black-coffee': {
    headline: '哀愁ブラックひと口!!',
    sub: '「苦い…人生のようだ（麦茶）」',
    sfx: 'ズズッ…',
  },
};

export const DANGER_CUTIN: CutInCopy = {
  headline: '不審度、限界突破寸前!!',
  sub: '落ち着け…俺は38歳…38歳だ…！',
  sfx: 'ゴゴゴゴゴ',
};

export const FINISH_CUTIN: Record<'win' | 'lose', CutInCopy> = {
  win: { headline: 'お買い上げ、成立ッ!!', sub: '「釣りはいらない（7円）」', sfx: 'チャリーン!!' },
  lose: { headline: '完全にバレた!!', sub: '「……はい、中2です」', sfx: 'ガーン!!' },
};

/* ------------------------------------------------------------------ */
/* ミニゲームの遊び方                                                   */
/* ------------------------------------------------------------------ */

export interface HowTo {
  icon: string;
  goal: string;
  touch: string;
  keys: string;
}

export const HOW_TO: Record<MinigameKind, HowTo> = {
  balance: {
    icon: '🧥',
    goal: '傾きを緑ゾーンに戻せ！ヒゲがめくれたら即ペタッ！',
    touch: '◀ ▶ 長押し ＋ ヒゲボタン',
    keys: 'A / D ＋ Space',
  },
  voice: {
    icon: '🎙️',
    goal: '長押しで声が低くなる。金の「ダンディ帯」をキープ！',
    touch: '長押し ⇄ 離す で調整',
    keys: 'Space 長押し',
  },
  interrogation: {
    icon: '💬',
    goal: '38歳っぽい答えを即答せよ！',
    touch: '3択から1つタップ',
    keys: '1 / 2 / 3',
  },
  gaze: {
    icon: '👁️',
    goal: '眼光が緑の「咳払いゾーン」に来た瞬間、ゴホン！',
    touch: 'タイミングよくタップ',
    keys: 'Space',
  },
  touchpanel: {
    icon: '👆',
    goal: '逃げ回る「はい」だけを押せ！他は全部ワナ！',
    touch: '「はい」を直接タップ',
    keys: 'クリック or 1〜4',
  },
};

/** 変装ごとに「直す」動作が違う。 */
export const FIX_LABEL: Record<HeadId, { action: string; alarm: string }> = {
  'taped-mustache': { action: 'ヒゲを貼り直す', alarm: 'ヒゲがめくれてる！' },
  'oil-marker-beard': { action: '黒い汗をぬぐう', alarm: 'ヒゲが溶けてる！' },
  'papa-sunglasses': { action: 'グラサンを上げる', alarm: 'グラサンがズレた！' },
  'bald-wig': { action: 'ヅラを押さえる', alarm: 'ヅラが離陸する！' },
  'cardboard-dandy': { action: 'お面を直す', alarm: 'お面が傾いてる！' },
};

export const OUTCOME_COPY: Record<InterrogationOutcome, { label: string; tone: 'good' | 'ok' | 'bad' }> = {
  dandy: { label: '渋い！38歳の回答だ', tone: 'good' },
  safe: { label: 'まあ…普通に通った', tone: 'ok' },
  bluff_win: { label: 'ハッタリ成功！！なぜだ！', tone: 'good' },
  bluff_fail: { label: 'ハッタリ大失敗！！', tone: 'bad' },
  blunder: { label: 'それは中2の答え！', tone: 'bad' },
  timeout: { label: '沈黙が長すぎる！', tone: 'bad' },
};

export const TONE_LABEL = {
  dandy: '渋い',
  safe: '無難',
  gamble: '賭け',
} as const;

export const DECOY_REACTION: Record<TouchPanelDecoyKind, string> = {
  minor: '正直すぎる！！',
  errand: 'おつかい扱いされた！',
  mom: '母さんはマズい！！',
};

export const VOICE_ZONE_COPY = {
  falsetto: { label: '裏声ピヨッ', hint: '押して声を低く！' },
  dandy: { label: 'ダンディ', hint: 'そのままキープ！' },
  demon: { label: '悪魔ボイス', hint: '離して声を戻せ！' },
} as const;

export const MOOD_LABEL: Record<ClerkMood, string> = {
  calm: '平常心',
  curious: 'ん…？',
  suspicious: '怪しい…',
  furious: '激おこ',
  impressed: '惚れた',
};

export function suspicionLabel(value: number): string {
  if (value < 15) return '完全に大人';
  if (value < 35) return '童顔の大人';
  if (value < 55) return '…大人？';
  if (value < 75) return 'ほぼ中2';
  if (value < 90) return '中2です';
  return '通報 3秒前';
}

/* ------------------------------------------------------------------ */
/* シナジー & ティッカー                                                */
/* ------------------------------------------------------------------ */

export const SYNERGY_SHOUT: Record<SynergyId, string> = {
  'synergy-hardboiled': '渋さ、過積載。',
  'synergy-salaryman': '哀愁、残業代ゼロ。',
  'synergy-suspicious': '怪しさが一周した。',
  'synergy-oyakata': '朝礼、始めっぞ。',
  'synergy-century-end': '年齢という概念の終焉。',
};

export const NO_SYNERGY_HINT = 'まだバラバラの不審者です。相性のいい組み合わせを探せ！';

export const TIPS: string[] = [
  '38歳は「38歳です」と自分から言わない。',
  '弟の時給は、うまい棒3本。',
  'ヒゲが落ちても、心のヒゲは落とすな。',
  '店員の目を見すぎるな。だが逸らしすぎるな。無理。',
  '「上様で」は魔法の言葉。意味は知らない。',
  '厚底下駄の足音は、だいたい怪獣です。',
  '麦茶でむせると、大人度が3下がる。',
  '日経新聞は上下を確認しよう。たいてい逆。',
  '「最近の若いもんは」と言えば3歳老ける。',
  '腰を押さえて立ち上がると、店員は納得する。',
  '母さんは全店舗に出現する可能性があります。',
  '筋肉スーツの空気入れは、弟の自転車のを使いました。',
  '現在レジ前の平均身長：1.6人。',
  '本作の38歳は、すべて設定です。',
];

export const DISCLAIMER =
  '※完全フィクションのコメディです。買えるのは、だいたいココア味の駄菓子。たばこは20歳になっても、別に吸わなくていい。';

export const LOCK_JOKE = '入荷待ち';

/* ------------------------------------------------------------------ */
/* エンディング                                                         */
/* ------------------------------------------------------------------ */

export const EPILOGUES: Record<EndingId, string[]> = {
  'win-cocoa': [
    '公園のベンチで、震える手で封を切る。',
    '中から出てきたのは、甘いココアの香り。',
    '弟「兄ちゃん、これ駄菓子じゃん」',
    '俺「……ああ。大人の味だな」',
    '1本ずつ分けて食べた。めちゃくちゃうまかった。',
  ],
  'win-dandy': [
    '店員は深々と頭を下げ、缶コーヒーを差し出した。',
    '「いつもお疲れ様です、部長」',
    '初来店である。',
    '苦くて飲めなかったので、父さんにあげた。',
    '父さんは泣いた。なぜか俺も泣いた。',
  ],
  'win-suspicious-legend': [
    '店員は防犯カメラの映像を3回見直した。',
    '1回目：不審者。2回目：芸術。3回目：神。',
    '翌日、店の入口に小さな賽銭箱が置かれた。',
    'ご利益は「年齢を聞かれなくなる」らしい。',
    '賽銭はすべて弟の給料になった。',
  ],
  'win-boss-clear': [
    '画面に走る、最後のログ。',
    '「年齢：■■歳。貫禄：∞。質問：人生トハ？」',
    'レジ神は静かに再起動し、「電卓」になった。',
    'SVエリカ「……来月から、うちの部長お願いします」',
    '履歴書の年齢欄で、すべてがバレた。',
  ],
  'win-perfect': [
    '不審度、ほぼゼロ。もはや誰も疑わない。',
    '町内会の副会長に就任。議題はゴミ出し。',
    '近所の38歳から人生相談を受けはじめた。',
    '「わかるよ。腰、だろ？」',
    '来週、期末テストである。',
  ],
  'fail-mustache': [
    'ヒゲは美しい放物線を描いた。',
    '滞空時間2.8秒。店内の誰もが見上げていた。',
    'そして店員の眉間に、そっと着陸した。',
    '「……似合いますね」と言うしかなかった。',
    'ヒゲは今も、あの店で働いている。',
  ],
  'fail-stack-collapse': [
    'コートが、割れた。',
    '下から出てきた弟（小3）は、とても礼儀正しかった。',
    '弟「兄がいつもお世話になっております」',
    '店員「お兄さんより大人だね」',
    '帰り道、肩車の上下が入れ替わった。',
  ],
  'fail-voice-crack': [
    '「番号は……な゛な゛ピヨッ」',
    '自動ドアが開いた。閉まった。もう一度開いた。',
    '近所の犬が12匹、店の前に整列した。',
    'その高音は、翌朝の合唱コンクールで採用された。',
    'ソロパート、もらえました。',
  ],
  'fail-interrogation': [
    '「ご職業は？」「IT企業の部長です」',
    '「ご趣味は？」「ゴルフを少々」',
    '「何年何組？」「2年3組です！」',
    'とてもいい返事だった。',
    '声の大きさは、先生にも褒められている。',
  ],
  'fail-touchpanel': [
    '押したのは「母さん呼ぶ」。しかも連打。',
    '♪ピンポンパンポーン♪',
    '「2年3組のタケシくん、レジまでお母様が──」',
    '館内放送はなぜか全国1万4千店舗に流れた。',
    '修学旅行先でも声をかけられる。',
  ],
  'fail-mom': [
    '背中に、覚えのある気配。柔軟剤の香り。',
    '母「あんた、その背中どうしたの」',
    '俺「……38歳（設定）です」',
    '母「お母さんより年上なのね。じゃあ晩ごはん作って」',
    'カレーを作った。38歳の味がした。',
  ],
  'fail-sweat': [
    '汗は床を伝い、雑誌コーナーに到達した。',
    '店員が無言で「足元注意」の看板を置く。',
    '俺の足元に。俺を囲むように。4つ。',
    '「お客様、水分補給を」スポドリを買って帰った。',
    '結果的に、いちばん健康的な買い物だった。',
  ],
};

export const ENDING_ICON: Record<EndingId, string> = {
  'win-cocoa': '🍫',
  'win-dandy': '☕',
  'win-suspicious-legend': '🗿',
  'win-boss-clear': '🤖',
  'win-perfect': '👑',
  'fail-mustache': '🥸',
  'fail-stack-collapse': '👦',
  'fail-voice-crack': '🐤',
  'fail-interrogation': '🏫',
  'fail-touchpanel': '📢',
  'fail-mom': '👩',
  'fail-sweat': '💦',
};

export const RANK_COPY: Record<RankGrade, string> = {
  SSS: 'もう本物の部長',
  SS: '係長クラス',
  S: 'ベテラン社会人',
  A: '新卒2年目',
  B: '大人っぽい高校生',
  C: '背伸びした中2',
  F: '元気な中2',
};

export const RECEIPT_FOOTER: string[] = [
  'またのご来店を（5年後に）お待ちしております',
  '返品は可。黒歴史の返品は不可。',
  'アンケートに答えると、弟が喜びます',
  '※年齢は設定です。気分により変動します',
];

/** 狭い画面用の呼び名 */
export const CLERK_SHORT: Record<StageId, string> = {
  'stage-1': '佐藤くん',
  'stage-2': '山田さん',
  'stage-3': '黒崎',
  'stage-4': '権藤店長',
  'stage-5': 'レジ神Ω',
};
