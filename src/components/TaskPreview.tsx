import type { TaskId } from '../types';

export function TaskPreview({ id }: { id: TaskId }) {
  if (id === 'landmark') return <svg viewBox="0 0 260 110" aria-hidden="true"><line x1="38" y1="55" x2="222" y2="55" /><line x1="130" y1="36" x2="130" y2="74" /><circle className="preview-soft" cx="130" cy="55" r="30" /></svg>;
  if (id === 'letter-fluency') return <div className="preview-letter" aria-hidden="true">し<span>ことばを，思い浮かべる</span></div>;
  if (id === 'verb-generation') return <div className="preview-word" aria-hidden="true">りんご<span>名詞から動詞へ</span></div>;
  if (id === 'semantic-decision') return <div className="preview-semantic" aria-hidden="true"><strong>はさみ</strong><div><span>紙</span><span>雨</span></div></div>;
  if (id === 'cube-folding') return <svg viewBox="0 0 260 110" aria-hidden="true">
    {[[1,0],[1,1],[1,2],[1,3],[0,1],[2,2]].map(([x,y]) =>
      <rect key={`${x}-${y}`} x={94 + x * 24} y={7 + y * 24} width="24" height="24" />)}
    <path className="preview-arrow" d="M78 43 H93 M87 38 L93 43 L87 48 M182 67 H167 M173 62 L167 67 L173 72" />
  </svg>;
  return <svg viewBox="0 0 260 110" aria-hidden="true">{[[50,20],[84,33],[119,17],[163,30],[201,18],[44,63],[77,86],[107,59],[142,77],[188,65],[214,88],[59,95],[153,50],[202,43],[95,12]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="5" className={i%3===0?'preview-dot-red':'preview-dot-neutral'} />)}</svg>;
}
