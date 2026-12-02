import { useState } from 'react';
import type { Draft, Update } from './model';
import type { UploadedAsset } from '../Uploader';
import { explanationCommand, questionAI } from './question-client';
import { ExplanationFields } from './ExplanationFields';
import { StemFigure } from './QuestionContent';

export function ManualAIFields({
  draft,
  update,
  assets,
  schoolId,
  setWorking,
}: {
  draft: Draft;
  update: Update;
  assets: UploadedAsset[];
  schoolId?: string | null;
  setWorking: (v: boolean) => void;
}) {
  const [selected, setSelected] = useState(''),
    [status, setStatus] = useState(''),
    [error, setError] = useState('');
  const images = assets.filter((a) => a.mime.startsWith('image/'));
  const image = images.find((a) => a.id === selected) ?? images[0];
  const drawing = draft.questionFormat === 'DRAWING';
  async function generate(svg: boolean) {
    setWorking(true);
    setStatus('模型正在处理…');
    setError('');
    try {
      const cmd = svg
        ? { action: 'image-to-svg' as const, questionAssetId: image!.id, schoolId }
        : explanationCommand(draft, schoolId);
      if (cmd.action === 'image-to-svg') {
        const result = await questionAI(cmd);
        update({ stemSvg: result.stemSvg });
        setStatus([result.modelName, ...result.warnings].join(' · '));
      } else {
        const result = await questionAI(cmd);
        update({ explanation: result.explanation });
        setStatus([result.modelName, ...result.warnings].join(' · '));
      }
    } catch (e) {
      setStatus('');
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <section className="panel">
      {!drawing && (
        <>
          <h2>题目矢量插图</h2>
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
            <button
              type="button"
              className="button secondary"
              disabled={!image}
              onClick={() => void generate(true)}
            >
              {draft.stemSvg ? '重新生成 SVG' : 'AI 转为 SVG 矢量图'}
            </button>
            {draft.stemSvg && (
              <button
                type="button"
                className="button ghost"
                onClick={() => update({ stemSvg: null })}
              >
                清除 SVG
              </button>
            )}
          </div>
          <StemFigure svg={draft.stemSvg} />
          <details>
            <summary>微调 SVG 代码</summary>
            <textarea
              aria-label="SVG 源代码"
              rows={5}
              value={draft.stemSvg ?? ''}
              onChange={(e) => update({ stemSvg: e.target.value || null })}
            />
          </details>
        </>
      )}
      <div className="panel-heading">
        <h2>{drawing ? '答案作图步骤' : '题目讲解'}</h2>
        <button type="button" className="button secondary" onClick={() => void generate(false)}>
          {drawing ? 'AI 生成答案作图步骤讲解' : 'AI 生成题目讲解'}
        </button>
      </div>
      <ExplanationFields
        value={draft.explanation}
        change={(explanation) => update({ explanation })}
      />
      {status && (
        <p role="status" className="muted small">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
    </section>
  );
}
