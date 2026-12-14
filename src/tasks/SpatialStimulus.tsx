import { useId } from 'react';
import type { CubeArrow, CubeCell, StimulusProps } from '../types';

const WIDTH = 900;
const HEIGHT = 480;
const centerX = WIDTH / 2;
const centerY = HEIGHT / 2;
const ink = '#172524';
const dotBackground = '#202625';

function Fixation({ light = false }: { light?: boolean }) {
  return <g stroke={light ? '#fafaf7' : ink} strokeWidth={2} aria-label="注視点">
    <line x1={centerX - 9} y1={centerY} x2={centerX + 9} y2={centerY} />
    <line x1={centerX} y1={centerY - 9} x2={centerX} y2={centerY + 9} />
  </g>;
}

function arrowCoordinates(cell: CubeCell, edge: CubeArrow['edge'], size: number) {
  const x = cell.x * size;
  const y = cell.y * size;
  const length = size * 0.4;
  switch (edge) {
    case 'top': return { x1: x + size / 2, y1: y - length, x2: x + size / 2, y2: y };
    case 'right': return { x1: x + size + length, y1: y + size / 2, x2: x + size, y2: y + size / 2 };
    case 'bottom': return { x1: x + size / 2, y1: y + size + length, x2: x + size / 2, y2: y + size };
    case 'left': return { x1: x - length, y1: y + size / 2, x2: x, y2: y + size / 2 };
  }
}

/** Keep the same coordinate field through all phases, including retention. */
export function SpatialStimulus({ trial, phase }: StimulusProps) {
  const markerId = `cube-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const stimulus = trial.stimulus;
  if (!['landmark', 'cube-folding', 'dots-in-space'].includes(stimulus.kind)) return null;
  const dark = stimulus.kind === 'dots-in-space';
  const label = stimulus.kind === 'landmark' ? '水平線と縦線の中央判断刺激'
    : stimulus.kind === 'cube-folding' ? '2本の矢印を付けた立方体の展開図'
      : phase.kind === 'retention' ? '記憶保持中の注視点' : '赤い点9個と白い点17個の配置';
  return <svg
    className="spatial-stimulus"
    xmlns="http://www.w3.org/2000/svg"
    width={WIDTH}
    height={HEIGHT}
    viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    role="img"
    aria-label={phase.showStimulus ? label : phase.kind === 'blank' || phase.kind === 'padding' ? '空白画面' : '中央の注視点'}
    data-stimulus-kind={stimulus.kind}
    data-phase={phase.kind}
    style={{ display: 'block', width: WIDTH, height: HEIGHT, minWidth: WIDTH, flexShrink: 0, overflow: 'visible' }}
  >
    <rect width={WIDTH} height={HEIGHT} fill={dark ? dotBackground : '#fff'} />
    {stimulus.kind === 'landmark' && phase.showStimulus && <g stroke={ink} strokeWidth={stimulus.strokePx} strokeLinecap="butt">
      <line x1={centerX - stimulus.linePx / 2} y1={centerY} x2={centerX + stimulus.linePx / 2} y2={centerY} />
      <line
        x1={centerX + stimulus.linePx * stimulus.offsetRatio} y1={centerY - stimulus.verticalPx / 2}
        x2={centerX + stimulus.linePx * stimulus.offsetRatio} y2={centerY + stimulus.verticalPx / 2}
      />
    </g>}
    {stimulus.kind === 'cube-folding' && <>
      <Fixation />
      {phase.showStimulus && (() => {
        const size = 42;
        const maxX = Math.max(...stimulus.cells.map(cell => cell.x));
        const maxY = Math.max(...stimulus.cells.map(cell => cell.y));
        const visualCenter = stimulus.visualField === 'left' ? 225 : 675;
        const originX = visualCenter - (maxX + 1) * size / 2;
        const originY = centerY - (maxY + 1) * size / 2;
        return <g transform={`translate(${originX} ${originY})`} data-visual-field={stimulus.visualField}>
          <defs>
            <marker id={markerId} viewBox="0 0 8 8" refX={8} refY={4} markerWidth={8} markerHeight={8} orient="auto" markerUnits="userSpaceOnUse">
              <path d="M 0 0 L 8 4 L 0 8 Z" fill={ink} />
            </marker>
          </defs>
          {stimulus.cells.map((cell, index) => <rect
            key={index} x={cell.x * size} y={cell.y * size} width={size} height={size}
            fill="#fff" stroke={ink} strokeWidth={2}
          />)}
          {stimulus.arrows.map((arrow, index) => <line
            key={index}
            {...arrowCoordinates(stimulus.cells[arrow.cell], arrow.edge, size)}
            stroke={ink} strokeWidth={2.4} markerEnd={`url(#${markerId})`}
          />)}
        </g>;
      })()}
    </>}
    {stimulus.kind === 'dots-in-space' && (phase.showStimulus ? (() => {
      const red = new Set(phase.kind === 'probe' ? stimulus.probeRedIndices : stimulus.memoryRedIndices);
      return <g data-dot-count={stimulus.points.length}>
        {stimulus.points.map((point, index) => <circle
          key={index} cx={point.x} cy={point.y} r={8}
          fill={red.has(index) ? '#f15b57' : '#fafaf7'}
          data-dot-index={index} data-dot-color={red.has(index) ? 'red' : 'white'}
        />)}
      </g>;
    })() : <Fixation light />)}
  </svg>;
}
