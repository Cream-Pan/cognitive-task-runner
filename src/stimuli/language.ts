import type { TaskDefinition, TrialDefinition } from '../types';

/** 実験ごとの再生成を避けるため，刺激と提示順序を固定する． */
export const LETTER_SEQUENCE = [
  'し', 'か', 'こ', 'さ', 'あ', 'た', 'き', 'せ', 'は', 'す',
  'く', 'い', 'け', 'て', 'お', 'ま', 'ひ', 'そ', 'な', 'と',
] as const;

export const VERB_NOUN_SEQUENCE = [
  'りんご', 'ボール', '自転車', 'はさみ', 'コップ', '傘', '鉛筆', '時計', 'ドア', '鍵',
  '手紙', '車', 'カメラ', '電車', '太鼓', 'ほうき', '石鹸', '布団', '歯ブラシ', '枕',
  '卵', '野菜', 'お茶', 'パン', 'ケーキ', 'パソコン', 'スマホ', 'テレビ', '電気', 'ラジオ',
  '包丁', '鍋', '財布', 'ハンマー', 'スプーン', 'ピアノ', '風船', 'リュック', '消しゴム', '定規',
  'マスク', '眼鏡', 'ペットボトル', '毛布', '新聞', '段ボール', '洗濯機', '冷蔵庫', 'テント', 'スーツケース',
] as const;

type SemanticItem = readonly [
  cue: string,
  left: string,
  right: string,
  answer: 'left' | 'right',
  reason: string,
];

/**
 * 日本語の具体名詞を使った固定60問．
 * reasonは研究者が刺激内容を確認するための情報であり，課題画面には表示しない．
 * 正答位置は全体で左30問・右30問，10問の各区間でも左5問・右5問とする．
 */
export const SEMANTIC_ITEMS: readonly SemanticItem[] = [
  ['りんご', 'みかん', '机', 'left', 'りんごとみかんは，どちらも果物である．'],
  ['犬', '鍋', '猫', 'right', '犬と猫は，どちらも家庭で飼われる身近な哺乳類である．'],
  ['鉛筆', '電車', '消しゴム', 'right', '鉛筆で書いた文字を消すときに消しゴムを使う．'],
  ['コップ', '皿', '自転車', 'left', 'コップと皿は，どちらも飲食に使う食器である．'],
  ['電車', 'バス', '枕', 'left', '電車とバスは，どちらも人を運ぶ公共交通機関の乗り物である．'],
  ['はさみ', '雲', '紙', 'right', 'はさみは紙を切るときに使う．'],
  ['傘', '長靴', 'ピアノ', 'left', '傘と長靴は，どちらも雨にぬれることを防ぐために使う．'],
  ['歯ブラシ', '時計', '歯磨き粉', 'right', '歯ブラシと歯磨き粉は，歯を磨くときに一緒に使う．'],
  ['ベッド', 'トマト', '枕', 'right', 'ベッドで眠るときに枕を使う．'],
  ['鍵', '錠前', 'バナナ', 'left', '鍵は錠前を開閉するときに使う．'],

  ['太鼓', 'スプーン', '笛', 'right', '太鼓と笛は，どちらも音を出して演奏する楽器である．'],
  ['鍋', 'フライパン', 'ノート', 'left', '鍋とフライパンは，どちらも食材を加熱するときに使う調理器具である．'],
  ['靴', '風船', '靴下', 'right', '靴と靴下は，どちらも足に着用する．'],
  ['カメラ', 'レンズ', 'キャベツ', 'left', 'カメラはレンズを通して光を取り込む．'],
  ['手紙', '封筒', 'タオル', 'left', '手紙を送るときに封筒に入れる．'],
  ['自転車', 'ティッシュ', 'ペダル', 'right', '自転車を進めるためにペダルをこぐ．'],
  ['本', 'フライパン', '本棚', 'right', '本を整理して収納するときに本棚を使う．'],
  ['船', '港', '消しゴム', 'left', '船は港に停泊する．'],
  ['雪', '氷', '財布', 'left', '雪と氷は，どちらも水が固体になったものである．'],
  ['牛', '電池', '羊', 'right', '牛と羊は，どちらも牧場で飼育される草食の家畜である．'],

  ['鳥', '巣', 'やかん', 'left', '鳥は巣で卵を産み，ひなを育てる．'],
  ['魚', '靴下', '水槽', 'right', '魚を飼育するときに水槽を使う．'],
  ['花', '花瓶', 'ハンマー', 'left', '花を飾るときに花瓶に入れる．'],
  ['お茶', '定規', '急須', 'right', 'お茶を入れるときに急須を使う．'],
  ['パン', 'ヘルメット', 'バター', 'right', 'パンにバターを塗って食べる．'],
  ['ご飯', '茶碗', 'テント', 'left', 'ご飯を盛り付けるときに茶碗を使う．'],
  ['ほうき', 'カメラ', 'ちりとり', 'right', 'ほうきで掃いたごみをちりとりで集める．'],
  ['石鹸', 'タオル', '地図', 'left', '石鹸で洗った手や体をタオルで拭く．'],
  ['洗濯機', '洗剤', 'トランペット', 'left', '洗濯機で衣類を洗うときに洗剤を使う．'],
  ['テレビ', 'スーツケース', 'リモコン', 'right', 'テレビのチャンネルや音量をリモコンで操作する．'],

  ['スマホ', 'にんじん', '充電器', 'right', 'スマホの電池を充電するときに充電器を使う．'],
  ['パソコン', 'キーボード', 'スイカ', 'left', 'パソコンに文字を入力するときにキーボードを使う．'],
  ['時計', '針', 'キャベツ', 'left', 'アナログの時計では針の位置で時刻を示す．'],
  ['ドア', 'しゃもじ', 'ドアノブ', 'right', 'ドアを開閉するときにドアノブを使う．'],
  ['窓', 'カーテン', '包丁', 'left', '窓から入る光や外からの視線をカーテンで遮る．'],
  ['椅子', 'じゃがいも', '机', 'right', '椅子と机は，座って作業するときに一緒に使う家具である．'],
  ['ハンマー', 'みかん', '釘', 'right', 'ハンマーは釘を打ち込むときに使う．'],
  ['ねじ', 'ドライバー', 'いちご', 'left', 'ねじを締めたり緩めたりするときにドライバーを使う．'],
  ['包丁', '枕', 'まな板', 'right', 'まな板の上に食材を置き，包丁で切る．'],
  ['スプーン', 'フォーク', '石', 'left', 'スプーンとフォークは，どちらも食べ物を口に運ぶときに使う．'],

  ['ピアノ', 'オルガン', '白菜', 'left', 'ピアノとオルガンは，どちらも鍵盤で演奏する楽器である．'],
  ['バイオリン', '冷蔵庫', 'チェロ', 'right', 'バイオリンとチェロは，どちらも主に弓で弦をこすって演奏する楽器である．'],
  ['野球ボール', 'マグカップ', 'バット', 'right', '野球ボールを打つときにバットを使う．'],
  ['サッカーボール', 'ゴール', '歯ブラシ', 'left', 'サッカーボールをゴールに入れると得点になる．'],
  ['テニスボール', '茶碗', 'ラケット', 'right', 'テニスボールを打つときにラケットを使う．'],
  ['テント', '寝袋', 'ホチキス', 'left', 'テントで宿泊するときに寝袋を使う．'],
  ['リュック', 'かばん', '鏡', 'left', 'リュックは背中に背負って荷物を運ぶかばんの一種である．'],
  ['飛行機', '石鹸', '空港', 'right', '飛行機は空港で離着陸する．'],
  ['車', 'タイヤ', '菜箸', 'left', '車はタイヤを回転させて道路を走る．'],
  ['消防車', '枕', 'ホース', 'right', '消防車による消火ではホースで水を放出する．'],

  ['お皿', '鉛筆', 'お箸', 'right', 'お皿に盛った料理をお箸で取って食べる．'],
  ['卵', '鶏', '椅子', 'left', '食用の卵の代表的なものは鶏が産む．'],
  ['蜂', '電車', '蜂蜜', 'right', 'ミツバチという蜂が集めた花の蜜から蜂蜜ができる．'],
  ['蝶', '花', 'ドライバー', 'left', '蝶は花を訪れて蜜を吸う．'],
  ['木', 'スピーカー', '葉', 'right', '木の枝には葉がつく．'],
  ['海', '砂浜', '電卓', 'left', '砂浜は海に接する砂の積もった浜である．'],
  ['山', '岩', '冷蔵庫', 'left', '山では地表に露出した岩が地形を構成する．'],
  ['月', '長靴', '星', 'right', '月と星は，どちらも夜空に見える天体である．'],
  ['池', '消しゴム', '鯉', 'right', '鯉は池で飼育される身近な淡水魚である．'],
  ['ケーキ', 'ろうそく', '鍵', 'left', '誕生日のケーキにはろうそくを立てる．'],
];

function numberedId(prefix: string, index: number): string {
  return `${prefix}-${String(index + 1).padStart(3, '0')}`;
}

// 練習には本番の言語課題で表示しない文字・名詞・選択肢を使う．
const practiceSemanticItems: readonly SemanticItem[] = [
  ['イルカ', 'クジラ', '筆箱', 'left', 'イルカとクジラは，どちらも海に生息する哺乳類である．'],
  ['切手', '積み木', 'はがき', 'right', '郵送するはがきに切手を貼る．'],
  ['メロン', '三輪車', 'ぶどう', 'right', 'メロンとぶどうは，どちらも果物である．'],
  ['マフラー', '手袋', '電球', 'left', 'マフラーと手袋は，どちらも防寒に使う．'],
  ['磁石', '鉄', '絹糸', 'left', '磁石は鉄を引きつける．'],
];

function letterTrials(letters: readonly string[], practice = false): TrialDefinition[] {
  return letters.map((letter, index): TrialDefinition => ({
    id: numberedId(practice ? 'letter-fluency-practice' : 'letter-fluency', index),
    stimulusId: numberedId(practice ? 'LF-JA-P' : 'LF-JA', index),
    stimulus: { kind: 'letter-fluency', letter },
    correctAnswer: null,
    phases: [{ kind: 'stimulus', durationMs: 15_000, showStimulus: true, acceptsResponse: false }],
    position: 'center',
    metadata: { language: 'ja', responseMode: 'covert', sequenceNumber: index + 1, stimulusSet: practice ? 'letter-ja-practice-v1' : 'letter-ja-v1' },
  }));
}

function verbTrials(nouns: readonly string[], practice = false): TrialDefinition[] {
  return nouns.map((noun, index): TrialDefinition => ({
    id: numberedId(practice ? 'verb-generation-practice' : 'verb-generation', index),
    stimulusId: numberedId(practice ? 'VG-JA-P' : 'VG-JA', index),
    stimulus: { kind: 'verb-generation', noun },
    correctAnswer: null,
    phases: [{ kind: 'stimulus', durationMs: 6_000, showStimulus: true, acceptsResponse: false }],
    position: 'center',
    metadata: { language: 'ja', responseMode: 'covert', sequenceNumber: index + 1, stimulusSet: practice ? 'verb-ja-practice-v1' : 'verb-ja-v1' },
  }));
}

function semanticTrials(items: readonly SemanticItem[], practice = false): TrialDefinition[] {
  return items.map(([cue, left, right, answer, reason], index): TrialDefinition => ({
    id: numberedId(practice ? 'semantic-decision-practice' : 'semantic-decision', index),
    stimulusId: numberedId(practice ? 'SD-JA-P' : 'SD-JA', index),
    stimulus: { kind: 'semantic-decision', cue, left, right, reason },
    correctAnswer: answer,
    phases: [
      { kind: 'stimulus', durationMs: 4_800, showStimulus: true, acceptsResponse: true, startsResponseClock: true },
      { kind: 'blank', durationMs: 200, showStimulus: false, acceptsResponse: false },
    ],
    position: 'cue-top-options-left-right',
    metadata: { language: 'ja', sequenceNumber: index + 1, stimulusSet: practice ? 'semantic-ja-practice-v1' : 'semantic-ja-v1', reason },
  }));
}

export const letterFluencyTask: TaskDefinition = {
  id: 'letter-fluency',
  name: 'Letter Fluency',
  japaneseName: '文字流暢性課題',
  domain: 'language',
  description: '表示されたひらがなから始まる単語を，頭の中でできるだけ多く想起する．',
  instructions: [
    '画面中央のひらがなから始まる単語を，頭の中でできるだけ多く思い浮かべる．',
    '声には出さず，キーや回答ボタンは押さない．',
    '文字は15 sごとに切り替わる．新しい文字が出たら，その文字から始まる単語を考える．',
    '20文字を順番に提示する．課題の長さは5 minである．',
  ],
  choices: [],
  trials: letterTrials(LETTER_SEQUENCE),
  practiceTrials: letterTrials(['み'], true),
  durationMs: 300_000,
  notes: [
    '文字と提示順序は固定する．',
    '想起した単語の内容と個数は自動記録しない．',
  ],
};

export const verbGenerationTask: TaskDefinition = {
  id: 'verb-generation',
  name: 'Verb Generation',
  japaneseName: '動詞生成課題',
  domain: 'language',
  description: '表示された名詞に関連する動詞を，頭の中で複数想起する．',
  instructions: [
    '画面中央の名詞に関連する動詞を，頭の中で複数思い浮かべる．',
    '声には出さず，キーや回答ボタンは押さない．',
    '名詞は6 sごとに切り替わる．新しい名詞が出たら，その名詞に関連する動詞を考える．',
    '50語を順番に提示する．課題の長さは5 minである．',
  ],
  choices: [],
  trials: verbTrials(VERB_NOUN_SEQUENCE),
  practiceTrials: verbTrials(['水', 'シャツ', 'ギター'], true),
  durationMs: 300_000,
  notes: [
    '名詞と提示順序は固定する．',
    '想起した動詞の内容と個数は自動記録しない．',
  ],
};

export const semanticDecisionTask: TaskDefinition = {
  id: 'semantic-decision',
  name: 'Semantic Decision',
  japaneseName: '意味判断課題',
  domain: 'language',
  description: '上段の基準語に対して，意味的な関連が強い語を左右から選ぶ．',
  instructions: [
    '上段の基準語に対して，意味的な関連がより強い語を左右の選択肢から1つ選ぶ．',
    '左の語を選ぶときはDキー，右の語を選ぶときはFキーを押す．画面の回答ボタンも使用できる．',
    '単語を4.8 s提示した後に，0.2 sの空白を挟んで次の問題に進む．',
    '回答後も単語は所定の時間まで表示する．回答の正誤は課題中に表示しない．',
    '60問を順番に提示する．課題の長さは5 minである．',
  ],
  choices: [
    { value: 'left', label: '左', key: 'KeyD', keyLabel: 'D' },
    { value: 'right', label: '右', key: 'KeyF', keyLabel: 'F' },
  ],
  trials: semanticTrials(SEMANTIC_ITEMS),
  practiceTrials: semanticTrials(practiceSemanticItems, true),
  durationMs: 300_000,
  notes: [
    '本アプリ用に作成した固定60問を使用する．刺激内容，提示位置，正答位置，提示順序を固定する．',
    '正答位置は左30問，右30問とする．',
    '意味関係の根拠を各試行のmetadata.reasonに保持する．課題画面には表示しない．',
  ],
};

export const languageTasks: TaskDefinition[] = [
  letterFluencyTask,
  verbGenerationTask,
  semanticDecisionTask,
];
