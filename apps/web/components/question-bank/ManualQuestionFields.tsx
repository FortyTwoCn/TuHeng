import { type QuestionFormat } from '@tuheng/contracts';
import { useConfirmation } from '@tuheng/ui';
import { Uploader } from '../Uploader';
import { assetHref } from '../../lib/resource-links';
import { ScopePicker } from './ScopePicker';
import { ObjectiveQuestionFields } from './ObjectiveQuestionFields';
import { DrawingQuestionFields } from './DrawingQuestionFields';
import { TaxonomyPicker } from './TaxonomyPicker';
import { RubricFields } from './RubricFields';
import { ManualAIFields, StemVectorFields } from './ManualAIFields';
import type { QuestionIssue, QuestionField } from './prepare-question';
import type { ReactNode } from 'react';
import {
  formats,
  formatFields,
  type Attachments,
  type Draft,
  type Taxonomy,
  type Update,
} from './model';

type Props = {
  draft: Draft;
  update: Update;
  catalog: Taxonomy;
  setCatalog: (c: Taxonomy) => void;
  files: Attachments;
  setFiles: (v: Partial<Attachments>) => void;
  onUploading: (active: boolean) => void;
  schoolId?: string | null;
  questionId?: string;
  selftest: boolean;
  lockScope: boolean;
  suggestions: string[];
  working: (v: boolean) => void;
  issue?: QuestionIssue;
  tab: 'problem' | 'answer';
  setTab: (tab: 'problem' | 'answer') => void;
  legacy: boolean;
  svgOnly: boolean;
  setSvgOnly: (on: boolean) => void;
  modelStatus: ReactNode;
};
export function ManualQuestionFields({
  draft: d,
  update,
  catalog,
  setCatalog,
  files,
  setFiles,
  schoolId,
  questionId,
  selftest,
  lockScope,
  suggestions,
  working,
  onUploading,
  issue,
  tab,
  setTab,
  legacy,
  svgOnly,
  setSvgOnly,
  modelStatus,
}: Props) {
  const confirm = useConfirmation();
  const drawing = d.questionFormat === 'DRAWING',
    realm = selftest ? 'STUDENT' : 'STAFF',
    target = selftest ? { selfTest: true as const } : { schoolId, questionId };
  const anchor = (field: QuestionField, children: ReactNode) => (
    <div
      id={'qb-' + field}
      tabIndex={-1}
      className={issue?.field === field ? 'qb-invalid' : undefined}
    >
      {issue?.field === field && <p className="qb-field-note">{issue.message}</p>}
      {children}
    </div>
  );
  async function changeFormat(f: QuestionFormat) {
    if (f === d.questionFormat) return;
    if (
      (d.answerGeometryDocument ||
        d.geometryDocument?.entities.length ||
        d.explanation ||
        (d.objectivePayload &&
          ('options' in d.objectivePayload
            ? d.objectivePayload.options.some((o) => o.text)
            : d.objectivePayload.blanks.some((b) => b.acceptedAnswers.some(Boolean))))) &&
      !(await confirm('切换题型将重置专属答案、讲解与评分细则。继续吗？'))
    )
      return;
    update(formatFields(f));
  }
  return (
    <>
      <section className="panel">
        <h2>题目基本信息</h2>
        {!selftest && (
          <>
            <fieldset>
              <legend>题型</legend>
              <div className="qb-tabs">
                {(Object.keys(formats) as QuestionFormat[]).map((f) => (
                  <button
                    type="button"
                    key={f}
                    aria-pressed={d.questionFormat === f}
                    onClick={() => void changeFormat(f)}
                  >
                    {formats[f]}
                  </button>
                ))}
              </div>
            </fieldset>
            <ScopePicker
              value={d.visibility}
              onChange={(visibility) => update({ visibility })}
              schoolId={schoolId}
              locked={lockScope}
            />
          </>
        )}
        {anchor(
          'title',
          <label>
            题目名称
            <input
              name="title"
              maxLength={200}
              value={d.title}
              onChange={(e) => update({ title: e.target.value })}
              placeholder="例如：根据三视图绘制正等轴测图"
            />
          </label>,
        )}
        {anchor(
          'content',
          <label>
            题目要求
            <textarea
              name="content"
              maxLength={12000}
              rows={3}
              value={d.content}
              onChange={(e) => update({ content: e.target.value })}
            />
          </label>,
        )}
        {drawing && (
          <label>
            作图类别
            <select
              value={d.type}
              onChange={(e) => update({ type: e.target.value as Draft['type'] })}
            >
              {Object.entries({
                POINT_PROJECTION: '点的投影',
                LINE_PROJECTION: '直线的投影',
                PLANE_PROJECTION: '平面投影',
                PROJECTION_RELATION: '投影关系判断',
                THREE_VIEWS: '基础三视图',
                GEOMETRIC_CONSTRUCTION: '简单几何作图',
                OTHER: '其他（人工复核）',
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {anchor(
          'figure',
          <div className={drawing ? undefined : 'qb-stem-media'}>
            {!drawing && <h3>题目配图与矢量图</h3>}
            <Uploader
              onUploading={onUploading}
              realm={realm}
              target={{ ...target, kind: 'QUESTION' }}
              label={drawing ? '上传题干图或 PDF 资料' : '上传题目配图'}
              value={files.stem}
              onChange={(stem) => setFiles({ stem })}
            />
            {!drawing && (
              <StemVectorFields
                draft={d}
                update={update}
                schoolId={schoolId}
                setWorking={working}
                assets={files.stem}
                svgOnly={svgOnly}
                setSvgOnly={setSvgOnly}
              />
            )}
          </div>,
        )}
      </section>
      {drawing ? (
        <>
          {anchor(
            tab === 'answer' ? 'drawing-answer' : 'drawing-problem',
            <DrawingQuestionFields
              draft={d}
              update={update}
              selftest={selftest}
              tab={tab}
              setTab={setTab}
              legacy={legacy}
              issue={issue}
            />,
          )}
          {legacy && !selftest && (d.reference.content || files.reference.length > 0) && (
            <details className="panel">
              <summary>查看旧版本参考资料</summary>
              <p>{d.reference.content}</p>
              <div className="button-row">
                {files.reference.map((file) => (
                  <a
                    key={file.id}
                    className="button secondary"
                    href={assetHref(file.id, 'STAFF')}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {file.name}
                  </a>
                ))}
              </div>
            </details>
          )}
          {selftest &&
            anchor(
              'reference',
              <section className="panel">
                <h2>参考答案</h2>
                <label>
                  参考作图与关键步骤
                  <textarea
                    value={d.reference.content}
                    onChange={(e) =>
                      update({ reference: { ...d.reference, content: e.target.value } })
                    }
                  />
                </label>
                <Uploader
                  onUploading={onUploading}
                  realm={realm}
                  target={{ ...target, kind: 'REFERENCE' }}
                  label="上传参考答案"
                  value={files.reference}
                  onChange={(reference) => setFiles({ reference })}
                />
              </section>,
            )}
        </>
      ) : (
        d.objectivePayload &&
        anchor(
          'objective',
          <ObjectiveQuestionFields
            value={d.objectivePayload}
            onChange={(objectivePayload) => update({ objectivePayload })}
          />,
        )
      )}
      {selftest ? (
        <section className="panel">
          <label>
            章节
            <input value={d.chapter} onChange={(e) => update({ chapter: e.target.value })} />
          </label>
          <div className="check-row">
            {catalog.knowledgePoints.map((k) => (
              <label key={k.id}>
                <input
                  type="checkbox"
                  checked={d.knowledgeIds.includes(k.id)}
                  onChange={(e) =>
                    update({
                      knowledgeIds: e.target.checked
                        ? [...d.knowledgeIds, k.id]
                        : d.knowledgeIds.filter((id) => id !== k.id),
                    })
                  }
                />
                {k.title}
              </label>
            ))}
          </div>
        </section>
      ) : (
        anchor(
          'chapter',
          <TaxonomyPicker
            catalog={catalog}
            onCatalog={setCatalog}
            working={working}
            draft={d}
            update={update}
            schoolId={schoolId}
            suggestions={suggestions}
          />,
        )
      )}
      {anchor(
        'rubric',
        <RubricFields
          value={d.rubric}
          change={(rubric) => update({ rubric })}
          objective={!drawing}
          knowledge={catalog.knowledgePoints.filter((k) => d.knowledgeIds.includes(k.id))}
        />,
      )}
      {!selftest &&
        anchor(
          'explanation',
          <>
            {modelStatus}
            <ManualAIFields draft={d} update={update} schoolId={schoolId} setWorking={working} />
          </>,
        )}
    </>
  );
}
