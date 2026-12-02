import { useState } from 'react';
import type { Draft, Update } from './model';
import type { UploadedAsset } from '../Uploader';
import { explanationCommand, questionAI } from './question-client';
import { ExplanationFields } from './ExplanationFields';
import { StemFigure } from './QuestionContent';

type Props = {
  draft: Draft;
  update: Update;
  schoolId?: string | null;
  setWorking: (value: boolean) => void;
};
function useModelAction(setWorking: Props['setWorking']) {
  const [message, setMessage] = useState(''),
    [error, setError] = useState('');
  async function run(action: () => Promise<{ modelName: string; warnings: string[] }>) {
    setWorking(true);
    setMessage('模型正在处理…');
    setError('');
    try {
      const result = await action();
      setMessage([result.modelName, ...result.warnings].join(' · '));
    } catch (e) {
      setMessage('');
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return {
    run,
    feedback: (
      <>
        {message && (
          <p role="status" className="muted small">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="alert error">
            {error}
          </p>
        )}
      </>
    ),
  };
}
export function StemVectorFields({
  draft,
  update,
  schoolId,
  assets,
  svgOnly,
  setSvgOnly,
  setWorking,
}: Props & {
  assets: UploadedAsset[];
  svgOnly: boolean;
  setSvgOnly: (on: boolean) => void;
}) {
  const [selected, setSelected] = useState('');
  const { run, feedback } = useModelAction(setWorking);
  const images = assets.filter((a) => a.mime.startsWith('image/'));
  const image = images.find((a) => a.id === selected) ?? images[0];
  return (
    <>
      {images.length > 1 && (
        <label>
          待转换图片
          <select value={image.id} onChange={(e) => setSelected(e.target.value)}>
            {images.map((a) => (
              <option value={a.id} key={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="button-row">
        {image && (
          <button
            type="button"
            className="button primary"
            onClick={() =>
              void run(async () => {
                const result = await questionAI({
                  action: 'image-to-svg',
                  questionAssetId: image.id,
                  schoolId,
                });
                update({ stemSvg: result.stemSvg });
                return result;
              })
            }
          >
            {draft.stemSvg ? '重新生成 SVG' : '一键 AI 转为 SVG 矢量图'}
          </button>
        )}
        {draft.stemSvg && (
          <button type="button" className="button ghost" onClick={() => update({ stemSvg: null })}>
            清除 SVG
          </button>
        )}
      </div>
      {feedback}
      <StemFigure svg={draft.stemSvg} />
      {draft.stemSvg && (
        <label className="check">
          <input type="checkbox" checked={svgOnly} onChange={(e) => setSvgOnly(e.target.checked)} />
          仅以 SVG 向学生展示题干图（不附加原始草图下载）
        </label>
      )}
      <details>
        <summary>微调 SVG 代码</summary>
        <textarea
          aria-label="SVG 源代码"
          rows={4}
          value={draft.stemSvg ?? ''}
          onChange={(e) => update({ stemSvg: e.target.value || null })}
        />
      </details>
    </>
  );
}
export function ManualAIFields({ draft, update, schoolId, setWorking }: Props) {
  const { run, feedback } = useModelAction(setWorking);
  const drawing = draft.questionFormat === 'DRAWING';
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{drawing ? '答案作图步骤' : '题目讲解'}</h2>
        <button
          type="button"
          className="button secondary"
          onClick={() =>
            void run(async () => {
              const result = await questionAI(explanationCommand(draft, schoolId));
              update({ explanation: result.explanation });
              return result;
            })
          }
        >
          {drawing ? 'AI 生成答案作图步骤讲解' : 'AI 生成题目讲解'}
        </button>
      </div>
      <ExplanationFields
        value={draft.explanation}
        change={(explanation) => update({ explanation })}
      />
      {feedback}
    </section>
  );
}
