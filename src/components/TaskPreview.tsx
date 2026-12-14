import type { TaskId } from '../types';

export function TaskPreview({ id }: { id: TaskId }) {
  if (id === 'landmark') return <svg viewBox="0 0 260 110" aria-hidden="true"><line x1="38" y1="55" x2="222" y2="55" /><line x1="130" y1="36" x2="130" y2="74" /><circle className="preview-soft" cx="130" cy="55" r="30" /></svg>;
  if (id === 'letter-fluency') return <div className="preview-letter" aria-hidden="true">し<span>ことばを，思い浮かべる</span></div>;
  if (id === 'verb-generation') return <div className="preview-word" aria-hidden="true">りんご<span>名詞から動詞へ</span></div>;
  if (id === 'semantic-decision') return <div className="preview-semantic" aria-hidden="true"><strong>はさみ</strong><div><span>紙</span><span>雨</span></div></div>;
  if (id === 'cube-folding') return <svg viewBox="0 0 260 110" aria-hidden="true">{[[101,10],[101,35],[101,60],[101,85],[76,35],[126,60]].map(([x,y])=><rect key={`${x}-${y}`} x={x} y={y-5} width="25" height="25" />)}<path className="preview-arrow" d="M72 61 L83 50 M75 51 L83 50 L82 58 M154 84 L145 73 M145 81 L145 73 L153 74" /></svg>;
  return <svg viewBox="0 0 260 110" aria-hidden="true">{[[50,20],[84,33],[119,17],[163,30],[201,18],[44,63],[77,86],[107,59],[142,77],[188,65],[214,88],[59,95],[153,50],[202,43],[95,12]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="5" className={i%3===0?'preview-dot-red':'preview-dot-neutral'} />)}</svg>;
}
