import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundaryEdges, CUBE_EDGE_NAMES, foldCubeNet, foldedEdgeKeyFromFaces, foldedEdgesMeet } from '../src/stimuli/cubeGeometry';
import { CUBE_NETS, cubeFoldingTask, DOT_POINTS, DOT_PROTOCOL, dotsInSpaceTask, landmarkTask, spatialTasks } from '../src/stimuli/spatial';
import type { CubeCell } from '../src/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SpatialStimulus } from '../src/tasks/SpatialStimulus';

function canonicalNet(cells: readonly CubeCell[]) {
  const forms: string[] = [];
  for (let reflect = 0; reflect < 2; reflect += 1) {
    for (let turn = 0; turn < 4; turn += 1) {
      const transformed = cells.map(cell => {
        let x = reflect ? -cell.x : cell.x;
        let y = cell.y;
        for (let count = 0; count < turn; count += 1) [x, y] = [-y, x];
        return { x, y };
      });
      const minX = Math.min(...transformed.map(cell => cell.x));
      const minY = Math.min(...transformed.map(cell => cell.y));
      forms.push(transformed.map(cell => `${cell.x - minX},${cell.y - minY}`).sort().join(';'));
    }
  }
  return forms.sort()[0];
}

test('all eleven cube nets are distinct under rotation/reflection and fold into six unique faces', () => {
  assert.equal(CUBE_NETS.length, 11);
  assert.equal(new Set(CUBE_NETS.map(net => canonicalNet(net.cells))).size, 11);
  for (const net of CUBE_NETS) {
    const faces = foldCubeNet(net.cells);
    assert.equal(new Set(faces.map(face => face.normal.join(','))).size, 6, net.id);
    const cubeEdges = new Map<string, number>();
    for (let cell = 0; cell < 6; cell += 1) {
      for (const edge of CUBE_EDGE_NAMES) {
        const key = foldedEdgeKeyFromFaces(faces, { cell, edge });
        cubeEdges.set(key, (cubeEdges.get(key) ?? 0) + 1);
      }
    }
    assert.equal(cubeEdges.size, 12, net.id);
    assert.ok([...cubeEdges.values()].every(count => count === 2), `${net.id}: each cube edge joins two faces`);
    const outer = boundaryEdges(net.cells);
    assert.equal(outer.length, 14, net.id);
    const seams = new Map<string, number>();
    for (const arrow of outer) {
      const key = foldedEdgeKeyFromFaces(faces, arrow);
      seams.set(key, (seams.get(key) ?? 0) + 1);
    }
    assert.equal(seams.size, 7, net.id);
    assert.ok([...seams.values()].every(count => count === 2));
  }
});

test('invalid six-square shapes cannot silently create cube answers', () => {
  assert.throws(() => foldCubeNet(Array.from({ length: 6 }, (_, x) => ({ x, y: 0 }))));
  assert.throws(() => foldCubeNet([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }]));
  assert.throws(() => foldCubeNet(Array.from({ length: 6 }, (_, x) => ({ x: x * 2, y: 0 }))));
});

test('spatial instructions and choices follow the keyboard from D to F without remapping responses', () => {
  for (const task of spatialTasks) {
    assert.deepEqual(task.choices.map(c => [c.key, c.keyLabel, c.value]), [
      ['KeyD', 'D', task.id === 'dots-in-space' ? 'different' : 'no'],
      ['KeyF', 'F', task.id === 'dots-in-space' ? 'same' : 'yes'],
    ]);
    assert.match(task.instructions.join(' '), / D，.* F /);
  }
});

test('self-paced cube pool covers the full five minutes and each complete block balances both answers', () => {
  assert.equal(cubeFoldingTask.selfPaced, true);
  assert.equal(cubeFoldingTask.durationMs, 300_000);
  const practice = cubeFoldingTask.practiceTrials!;
  assert.equal(practice.length, 10);
  assert.equal(cubeFoldingTask.trials.length, 600);
  const nets = new Set<string>();
  const drawings = new Set<string>();
  const ids = new Set<string>();
  for (const trials of [cubeFoldingTask.trials, practice]) {
    for (let i = 0; i < trials.length; i += 10) {
      const block = trials.slice(i, i + 10);
      assert.equal(block.filter(t => t.correctAnswer === 'yes').length, 5);
      assert.equal(block.filter(t => t.correctAnswer === 'no').length, 5);
    }
    for (const trial of trials) {
      const stimulus = trial.stimulus;
      assert.equal(stimulus.kind, 'cube-folding');
      if (stimulus.kind !== 'cube-folding') throw new Error('wrong stimulus kind');
      assert.equal(trial.position, 'center');
      assert.equal(stimulus.visualField, 'center');
      assert.equal(stimulus.arrows.length, 2);
      const allowed = boundaryEdges(stimulus.cells);
      const [a, b] = stimulus.arrows;
      assert.ok(stimulus.arrows.every(arrow => allowed.some(e => e.cell === arrow.cell && e.edge === arrow.edge)));
      assert.notEqual(a.cell, b.cell);
      assert.equal(foldedEdgesMeet(stimulus.cells, a, b), trial.correctAnswer === 'yes');
      assert.equal(trial.metadata?.foldedEdgeA === trial.metadata?.foldedEdgeB, trial.correctAnswer === 'yes');
      nets.add(stimulus.netId);
      const faces = stimulus.cells.map(c => [c.x, c.y].join(','));
      const arrows = stimulus.arrows.map(mark => faces[mark.cell] + ':' + mark.edge);
      const drawing = JSON.stringify([faces.sort(), arrows.sort()]);
      assert.ok(!drawings.has(drawing), trial.stimulusId);
      drawings.add(drawing);
      assert.ok(!ids.has(trial.stimulusId));
      ids.add(trial.stimulusId);
      assert.deepEqual(trial.phases.map(p => [p.kind, p.durationMs, p.showStimulus, p.acceptsResponse]), [
        ['fixation', 500, false, false], ['stimulus', 0, true, true],
      ]);
      assert.equal(trial.phases.findIndex(phase => phase.startsResponseClock), 1);
    }
  }
  assert.equal(nets.size, 11);
});

test('cube displays the cross only during fixation, then two arrows on a centered drawing', () => {
  const trial = cubeFoldingTask.trials[0];
  const render = (index: number) => renderToStaticMarkup(createElement(SpatialStimulus, { trial, phase: trial.phases[index] }));
  const fixation = render(0);
  assert.match(fixation, /aria-label="注視点"/);
  assert.doesNotMatch(fixation, /data-visual-field/);
  const shown = render(1);
  assert.doesNotMatch(shown, /aria-label="注視点"/);
  assert.equal(shown.match(/marker-end=/g)?.length, 2);
  const stimulus = trial.stimulus;
  if (stimulus.kind !== 'cube-folding') throw new Error('wrong stimulus kind');
  const x = 450 - (1 + Math.max(...stimulus.cells.map(c => c.x))) * 42 / 2;
  const y = 240 - (1 + Math.max(...stimulus.cells.map(c => c.y))) * 42 / 2;
  assert.ok(shown.includes(`transform="translate(${x} ${y})" data-visual-field="center"`));
});

test('dots keep all positions and counts, with only one red/white exchange in different trials', () => {
  assert.equal(DOT_POINTS.length, 26);
  assert.equal(new Set(DOT_POINTS.map(point => `${point.x},${point.y}`)).size, 26);
  assert.equal(dotsInSpaceTask.trials.length, 15);
  let sameCount = 0;
  for (const [index, trial] of dotsInSpaceTask.trials.entries()) {
    const stimulus = trial.stimulus;
    if (stimulus.kind !== 'dots-in-space') throw new Error('wrong stimulus kind');
    assert.deepEqual(stimulus.points, DOT_POINTS);
    const memory = new Set(stimulus.memoryRedIndices);
    const probe = new Set(stimulus.probeRedIndices);
    assert.equal(memory.size, 9);
    assert.equal(probe.size, 9);
    assert.ok([...memory, ...probe].every(point => Number.isInteger(point) && point >= 0 && point < 26));
    const removed = [...memory].filter(point => !probe.has(point));
    const added = [...probe].filter(point => !memory.has(point));
    if (trial.correctAnswer === 'same') {
      sameCount += 1;
      assert.deepEqual(removed, []);
      assert.deepEqual(added, []);
    } else {
      assert.equal(removed.length, 1);
      assert.equal(added.length, 1);
      assert.deepEqual([removed[0], added[0]], DOT_PROTOCOL[index].swap);
    }
    assert.deepEqual(trial.phases.map(phase => phase.durationMs), [5000, 10000, 5000]);
    assert.deepEqual(trial.phases.map(phase => phase.acceptsResponse), [false, false, true]);
    assert.equal(trial.phases.findIndex(phase => phase.startsResponseClock), 2);
  }
  assert.equal(sameCount, 8);
});

test('landmark uses the existing geometry, balanced central decisions, and exact five-minute plans', () => {
  assert.equal(landmarkTask.trials.length, 166);
  assert.equal(landmarkTask.trials.filter(trial => trial.correctAnswer === 'yes').length, 83);
  const shiftedCounts = new Map<number, number>();
  for (const trial of landmarkTask.trials) {
    const stimulus = trial.stimulus;
    if (stimulus.kind !== 'landmark') throw new Error('wrong stimulus kind');
    assert.deepEqual([stimulus.linePx, stimulus.verticalPx, stimulus.strokePx], [600, 40, 2]);
    assert.equal(trial.correctAnswer === 'yes', stimulus.offsetRatio === 0);
    if (stimulus.offsetRatio !== 0) shiftedCounts.set(stimulus.offsetRatio, (shiftedCounts.get(stimulus.offsetRatio) ?? 0) + 1);
  }
  assert.equal(shiftedCounts.size, 6);
  assert.ok([...shiftedCounts.values()].every(count => count === 13 || count === 14));
  for (const task of [landmarkTask, dotsInSpaceTask]) {
    const planned = task.trials.reduce((sum, trial) => sum + trial.phases.reduce((duration, phase) => duration + phase.durationMs, 0), 0)
      + (task.endPaddingMs ?? 0);
    assert.equal(planned, 300_000, task.id);
    assert.equal(task.durationMs, planned, task.id);
  }
});
