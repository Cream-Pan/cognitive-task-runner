import type { CubeArrow, CubeCell, DotPoint, TaskDefinition, TrialDefinition } from '../types';
import { cubeEdgePairs, foldCubeNet, foldedEdgeKeyFromFaces } from './cubeGeometry';

/** Fixed seed; no participant ID, clock, or browser state changes the stimulus order. */
function fixedShuffle<T>(input: readonly T[], seed: number): T[] {
  const result = [...input];
  let state = seed >>> 0;
  const random = () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const numberId = (index: number) => String(index + 1).padStart(3, '0');
const displacementRatios = [-0.025, 0.025, -0.05, 0.05, -0.075, 0.075];

export const LANDMARK_OFFSETS = fixedShuffle([
  ...Array<number>(83).fill(0),
  ...Array.from({ length: 83 }, (_, index) => displacementRatios[index % displacementRatios.length]),
], 20261214);

function landmarkTrials(offsets: readonly number[], practice = false): TrialDefinition[] {
  // 練習では中央条件の図も本番と区別するため，水平線の長さを変える．
  const linePx = practice ? 560 : 600;
  return offsets.map((offsetRatio, index): TrialDefinition => ({
    id: `${practice ? 'landmark-practice' : 'landmark'}-${numberId(index)}`,
    stimulusId: `${practice ? 'LMP' : 'LM'}-${numberId(index)}`,
    stimulus: { kind: 'landmark', offsetRatio, linePx, verticalPx: 40, strokePx: 2 },
    correctAnswer: offsetRatio === 0 ? 'yes' : 'no',
    phases: [
      { kind: 'stimulus', durationMs: 1600, showStimulus: true, acceptsResponse: true, startsResponseClock: true },
      { kind: 'blank', durationMs: 200, showStimulus: false, acceptsResponse: false },
    ],
    position: 'center',
    metadata: {
      offsetRatio,
      offsetPixels: offsetRatio * linePx,
      offsetDirection: offsetRatio < 0 ? 'left' : offsetRatio > 0 ? 'right' : 'center',
    },
  }));
}

export const landmarkTask: TaskDefinition = {
  id: 'landmark',
  name: 'Landmark',
  japaneseName: '中央判断',
  domain: 'spatial',
  description: '縦線が水平線の中央にあるかを判断する課題．',
  instructions: [
    '縦線が水平線のちょうど中央にあるかを判断してください．',
    '中央ではなければ D，中央なら F を1回押してください．',
    '1問あたりの提示は1.6 sです．続いて0.2 sの空白を挟みます．',
    '回答後も刺激の提示時間は変わりません．',
  ],
  choices: [
    { value: 'no', label: '中央ではない', key: 'KeyD', keyLabel: 'D' },
    { value: 'yes', label: '中央である', key: 'KeyF', keyLabel: 'F' },
  ],
  trials: landmarkTrials(LANDMARK_OFFSETS),
  practiceTrials: landmarkTrials([0, -0.1, 0.075, 0, -0.05], true),
  durationMs: 300_000,
  endPaddingMs: 1200,
  notes: [
    '166問を固定順で提示します．中央83問，非中央83問です．',
    '非中央のずれ量は水平線全長の±2.5 %，±5.0 %，±7.5 %です．',
    '水平線600 px，縦線40 px，線幅2 pxで，既存Landmarkアプリの中央判断の形状を引き継ぎます．',
    '166問の298.8 sに末尾の空白1.2 sを加え，課題全体を300 sにします．',
  ],
};

/** The eleven free cube nets. Rotations and mirror images do not create new net IDs. */
const netCoordinates: number[][][] = [
  [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2], [2, 3]],
  [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2], [1, 3]],
  [[0, 0], [0, 1], [1, 1], [1, 2], [1, 3], [2, 3]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]],
  [[0, 0], [0, 1], [0, 2], [1, 2], [1, 3], [1, 4]],
  [[1, 0], [0, 1], [1, 1], [1, 2], [2, 2], [1, 3]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [3, 1], [1, 2]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [3, 1], [2, 2]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [3, 1], [3, 2]],
  [[0, 0], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2]],
  [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]],
];

export const CUBE_NETS: Array<{ id: string; cells: CubeCell[] }> = netCoordinates.map((coordinates, index) => ({
  id: `net-${String(index + 1).padStart(2, '0')}`,
  cells: coordinates.map(([x, y]) => ({ x, y })),
}));

// A 500 ms fixation before every display bounds a 5 min session to 600 stimuli.
const cubeDurationMs = 300_000;
const fixationMs = 500;
const mainTrialCount = cubeDurationMs / fixationMs;

function orientNet(cells: CubeCell[], orientation: number): CubeCell[] {
  const rotated = cells.map(({ x, y }) => {
    if (orientation >= 4) x = -x;
    for (let i = 0; i < orientation % 4; i += 1) [x, y] = [-y, x];
    return { x, y };
  });
  const left = Math.min(...rotated.map(cell => cell.x));
  const top = Math.min(...rotated.map(cell => cell.y));
  return rotated.map(({ x, y }) => ({ x: x - left, y: y - top }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

// Each drawn net has seven matching seams. Pair these with seven distinct
// non-matches, taking each shape in turn before using another orientation.
function cubeDecks() {
  type Question = { netId: string; cells: CubeCell[]; pair: CubeArrow[]; edgeKeys: string[] };
  const decks: Record<'yes' | 'no', Question[]> = { yes: [], no: [] };
  const seen = new Set<string>();
  for (let orientation = 0; decks.yes.length < (mainTrialCount + 10) / 2; orientation += 1) {
    if (orientation === 8) throw new Error('Cube Foldingの刺激数が不足しています．');
    const nets = CUBE_NETS.flatMap(({ id, cells }, index) => {
      const drawing = orientNet(cells, orientation);
      const key = JSON.stringify(drawing);
      if (seen.has(key)) return [];
      seen.add(key);
      const seed = 0xC0BE2026 + orientation * CUBE_NETS.length + index;
      return [{
        netId: id, cells: drawing, faces: foldCubeNet(drawing),
        yes: fixedShuffle(cubeEdgePairs(drawing, true), seed),
        no: fixedShuffle(cubeEdgePairs(drawing, false), seed),
      }];
    });
    for (let seam = 0; seam < 7; seam += 1) {
      for (const answer of ['yes', 'no'] as const) {
        const seed = 20261214 + orientation * 14 + seam * 2 + Number(answer === 'yes');
        for (const net of fixedShuffle(nets, seed)) {
          const pair = net[answer][seam];
          const edgeKeys = pair.map(arrow => foldedEdgeKeyFromFaces(net.faces, arrow));
          decks[answer].push({ netId: net.netId, cells: net.cells, pair, edgeKeys });
        }
      }
    }
  }
  return decks;
}

function createCubeTrials() {
  const decks = cubeDecks();
  const next = { yes: 0, no: 0 };
  function makeTrials(count: number, practice: boolean): TrialDefinition[] {
    const trials: TrialDefinition[] = [];
    for (let block = 0; block < count / 10; block += 1) {
      const answers = fixedShuffle(['yes', 'no', 'yes', 'no', 'yes', 'no', 'yes', 'no', 'yes', 'no'] as const,
        practice ? 20261215 : 20261216 + block);
      for (const answer of answers) {
        const { netId, cells, pair, edgeKeys } = decks[answer][next[answer]++];
        const number = numberId(trials.length);
        trials.push({
          id: `${practice ? 'cube-practice' : 'cube-folding'}-${number}`,
          stimulusId: `${practice ? 'CFP' : 'CF'}-${number}`,
          stimulus: { kind: 'cube-folding', cells, arrows: pair, visualField: 'center', netId },
          correctAnswer: answer,
          phases: [
            { kind: 'fixation', durationMs: fixationMs, showStimulus: false, acceptsResponse: false },
            { kind: 'stimulus', durationMs: 0, showStimulus: true, acceptsResponse: true, startsResponseClock: true },
          ],
          position: 'center',
          metadata: {
            netId,
            arrowA: `${pair[0].cell}:${pair[0].edge}`,
            arrowB: `${pair[1].cell}:${pair[1].edge}`,
            foldedEdgeA: edgeKeys[0],
            foldedEdgeB: edgeKeys[1],
            edgesMeet: answer === 'yes',
          },
        });
      }
    }
    return trials;
  }
  return { practiceTrials: makeTrials(10, true), trials: makeTrials(mainTrialCount, false) };
}

export const cubeFoldingTask: TaskDefinition = {
  id: 'cube-folding',
  name: 'Cube Folding',
  japaneseName: '立方体の折りたたみ',
  domain: 'spatial',
  description: '展開図を頭の中で折りたたみ，矢印が示す2辺の接触を判断する課題．',
  instructions: [
    '中央の＋に続いて，画面中央に立方体の展開図が現れます．',
    '展開図を折りたたんだとき，2本の矢印が示す辺が接触するか判断してください．',
    '接触しない場合は D，接触する場合は F を1回押してください．',
    '1問ごとの制限時間はありません．自分のペースで回答すると，次の問題に進みます．',
    '本番は5分で終了します．最後に回答途中の問題があっても，その問題は採点しません．',
  ],
  choices: [
    { value: 'no', label: '接触しない', key: 'KeyD', keyLabel: 'D' },
    { value: 'yes', label: '接触する', key: 'KeyF', keyLabel: 'F' },
  ],
  ...createCubeTrials(),
  selfPaced: true,
  durationMs: cubeDurationMs,
  notes: [
    '各問の冒頭に注視点を0.5 s示し，回答または課題終了まで中央に展開図を提示します．',
    '11種類の展開図を用い，出題順は全員共通です．10問ごとに接触あり・なしが5問ずつ含まれます．',
    '矢印は外周の辺を示します．正答は折りたたみ後の辺の両端座標から計算しています．',
    '反応時間は展開図の提示開始から回答までの時間です．本番では正誤を表示しません．',
    '本番とは別の任意練習10問を用意しています．',
  ],
};

/** Fixed irregular positions in the 900 × 480 CSS-pixel stimulus field. */
export const DOT_POINTS: DotPoint[] = [
  { x: 190, y: 86 }, { x: 279, y: 69 }, { x: 363, y: 103 }, { x: 466, y: 78 },
  { x: 574, y: 112 }, { x: 670, y: 72 }, { x: 742, y: 141 }, { x: 167, y: 183 },
  { x: 250, y: 151 }, { x: 338, y: 204 }, { x: 431, y: 159 }, { x: 532, y: 211 },
  { x: 628, y: 166 }, { x: 725, y: 244 }, { x: 203, y: 275 }, { x: 291, y: 244 },
  { x: 382, y: 293 }, { x: 474, y: 256 }, { x: 576, y: 302 }, { x: 664, y: 273 },
  { x: 162, y: 371 }, { x: 265, y: 348 }, { x: 359, y: 400 }, { x: 464, y: 364 },
  { x: 582, y: 392 }, { x: 726, y: 359 },
];

export interface DotProtocolItem {
  memoryRedIndices: number[];
  swap: readonly [number, number] | null;
}

/** swap = [red-to-white index, white-to-red index]; positions are never moved. */
export const DOT_PROTOCOL: DotProtocolItem[] = [
  { memoryRedIndices: [0, 3, 5, 8, 10, 14, 17, 20, 24], swap: null },
  { memoryRedIndices: [1, 4, 6, 9, 12, 15, 18, 21, 25], swap: [4, 23] },
  { memoryRedIndices: [2, 5, 7, 10, 13, 16, 19, 22, 24], swap: null },
  { memoryRedIndices: [0, 4, 7, 11, 14, 17, 18, 22, 25], swap: [17, 8] },
  { memoryRedIndices: [1, 3, 6, 8, 12, 16, 20, 23, 24], swap: [3, 19] },
  { memoryRedIndices: [2, 4, 5, 9, 13, 15, 18, 21, 25], swap: null },
  { memoryRedIndices: [0, 3, 7, 10, 11, 16, 19, 22, 24], swap: null },
  { memoryRedIndices: [1, 5, 6, 8, 14, 17, 20, 21, 23], swap: [14, 9] },
  { memoryRedIndices: [2, 3, 7, 9, 12, 15, 18, 22, 25], swap: null },
  { memoryRedIndices: [0, 4, 6, 10, 13, 16, 19, 21, 24], swap: [6, 11] },
  { memoryRedIndices: [1, 2, 5, 8, 11, 14, 17, 20, 23], swap: null },
  { memoryRedIndices: [0, 3, 6, 9, 12, 15, 18, 22, 25], swap: [22, 7] },
  { memoryRedIndices: [1, 4, 7, 10, 13, 16, 19, 21, 24], swap: null },
  { memoryRedIndices: [2, 5, 8, 11, 14, 17, 20, 23, 25], swap: [11, 4] },
  { memoryRedIndices: [0, 3, 6, 9, 12, 15, 18, 21, 24], swap: null },
];

function dotsTrials(items: readonly DotProtocolItem[], practice = false): TrialDefinition[] {
  return items.map((item, index): TrialDefinition => {
    const probeRedIndices = item.swap
      ? item.memoryRedIndices.map(point => point === item.swap![0] ? item.swap![1] : point).sort((a, b) => a - b)
      : [...item.memoryRedIndices];
    return {
      id: `${practice ? 'dots-in-space-practice' : 'dots-in-space'}-${numberId(index)}`,
      stimulusId: `${practice ? 'DISP' : 'DIS'}-${numberId(index)}`,
      stimulus: {
        kind: 'dots-in-space', points: DOT_POINTS.map(point => ({ ...point })),
        memoryRedIndices: [...item.memoryRedIndices], probeRedIndices,
      },
      correctAnswer: item.swap ? 'different' : 'same',
      phases: [
        { kind: 'stimulus', durationMs: 5000, showStimulus: true, acceptsResponse: false },
        { kind: 'retention', durationMs: 10000, showStimulus: false, acceptsResponse: false },
        { kind: 'probe', durationMs: 5000, showStimulus: true, acceptsResponse: true, startsResponseClock: true },
      ],
      position: 'fixed-array',
      metadata: {
        memoryRedIndices: [...item.memoryRedIndices],
        probeRedIndices: [...probeRedIndices],
        changedRedToWhite: item.swap?.[0] ?? -1,
        changedWhiteToRed: item.swap?.[1] ?? -1,
      },
    };
  });
}

export const dotsInSpaceTask: TaskDefinition = {
  id: 'dots-in-space',
  name: 'Dots-in-Space',
  japaneseName: '点の位置の記憶',
  domain: 'spatial',
  description: '赤い点の位置を記憶し，後の配置が同じかを判断する課題．',
  instructions: [
    '赤い点9個と白い点17個を5 s間表示します．赤い点の位置を覚えてください．',
    '続く10 s間は中央の＋を見ながら，赤い点の位置を記憶してください．',
    '最後に全26点を5 s間表示します．赤い点の位置が異なるなら D，同じなら F を1回押してください．',
    '回答できるのは最後の判断画面だけです．回答後も表示時間は変わりません．',
  ],
  choices: [
    { value: 'different', label: '異なる', key: 'KeyD', keyLabel: 'D' },
    { value: 'same', label: '同じ', key: 'KeyF', keyLabel: 'F' },
  ],
  trials: dotsTrials(DOT_PROTOCOL),
  practiceTrials: dotsTrials([
    { memoryRedIndices: [0, 2, 6, 8, 11, 15, 17, 21, 24], swap: [6, 20] },
    { memoryRedIndices: [1, 4, 7, 9, 12, 16, 18, 20, 25], swap: null },
    { memoryRedIndices: [2, 3, 5, 10, 13, 14, 17, 22, 23], swap: [14, 12] },
  ], true),
  durationMs: 300_000,
  notes: [
    '15問を固定順で提示します．同じ8問，異なる7問です．',
    '異なる条件では，赤1点と白1点の色を交換します．26点の座標は変えません．',
    '座標・記憶対象・交換位置を固定し，全記録JSONに刺激データを保存します．',
    '不規則な26点の座標と色の割り当ては，本アプリで設計した固定刺激です．',
    '反応時間の起点は最後の判断画面の提示開始です．',
  ],
};

export const spatialTasks: TaskDefinition[] = [landmarkTask, cubeFoldingTask, dotsInSpaceTask];
