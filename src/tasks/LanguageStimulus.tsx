import type { StimulusProps } from '../types';

/** 提示する語だけを描画する．時刻，回答受付，正誤表示は共通実行部で管理する． */
export function LanguageStimulus({ trial, phase }: StimulusProps) {
  if (!phase.showStimulus) return null;

  const stimulus = trial.stimulus;

  if (stimulus.kind === 'letter-fluency' || stimulus.kind === 'verb-generation') {
    const word = stimulus.kind === 'letter-fluency' ? stimulus.letter : stimulus.noun;
    return (
      <div className="language-stimulus language-stimulus--single" data-stimulus-kind={stimulus.kind}>
        <span className="language-single-word">{word}</span>
      </div>
    );
  }

  if (stimulus.kind === 'semantic-decision') {
    return (
      <div className="language-stimulus language-stimulus--semantic" data-stimulus-kind={stimulus.kind}>
        <div className="semantic-cue" aria-label={`基準語：${stimulus.cue}`}>
          {stimulus.cue}
        </div>
        <div className="semantic-choices">
          <div className="semantic-choice" data-side="left" aria-label={`左の選択肢：${stimulus.left}`}>
            <span className="semantic-choice-label">左</span>
            <span className="semantic-word">{stimulus.left}</span>
          </div>
          <div className="semantic-choice" data-side="right" aria-label={`右の選択肢：${stimulus.right}`}>
            <span className="semantic-choice-label">右</span>
            <span className="semantic-word">{stimulus.right}</span>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
