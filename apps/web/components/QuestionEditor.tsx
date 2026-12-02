'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type QuestionInput } from '@tuheng/contracts';
import { Camera, PenLine } from 'lucide-react';
import { action } from './Actions';
import { ManualQuestionFields } from './question-bank/ManualQuestionFields';
import { PhotoQuestionImport } from './question-bank/PhotoQuestionImport';
import { QuestionConfirmReview } from './question-bank/QuestionConfirmReview';
import {
  initialDraft,
  questionsHref,
  type Attachments,
  type Taxonomy,
  type Update,
} from './question-bank/model';
import { prepareQuestion } from './question-bank/prepare-question';

export function QuestionEditor({
  area = 'teacher',
  taxonomy,
  knowledge = [],
  selftest = false,
  folders = [],
  initial,
  questionId,
  schoolId,
  initialAssets,
  lockScope = false,
}: {
  area?: 'teacher' | 'school' | 'admin';
  taxonomy?: Taxonomy;
  knowledge?: Taxonomy['knowledgePoints'];
  selftest?: boolean;
  folders?: { id: string; title: string }[];
  initial?: QuestionInput;
  questionId?: string;
  schoolId?: string | null;
  initialAssets?: Attachments;
  lockScope?: boolean;
}) {
  const router = useRouter();
  const [catalog, setCatalog] = useState<Taxonomy>(
    taxonomy ?? { knowledgePoints: knowledge, chapters: [] },
  );
  const [draft, setDraft] = useState(() =>
    initialDraft(
      catalog.chapters[0]?.title ?? catalog.knowledgePoints[0]?.chapter ?? '',
      initial,
      selftest,
    ),
  );
  const [files, setFiles] = useState<Attachments>(initialAssets ?? { stem: [], reference: [] }),
    [suggestions, setSuggestions] = useState<string[]>([]);
  const [view, setView] = useState<'manual' | 'photo' | 'review'>('manual'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [folderId, setFolder] = useState(''),
    [mode, setMode] = useState('SEPARATE');
  const [uploads, setUploads] = useState(0);
  const onUploading = (active: boolean) => setUploads((n) => n + (active ? 1 : -1));
  const mergeFiles = (patch: Partial<Attachments>) => setFiles((old) => ({ ...old, ...patch }));
  const pending = busy || uploads > 0;
  const update: Update = (patch) => setDraft((old) => ({ ...old, ...patch }));
  const href = selftest ? '/student/selftests' : questionsHref(area, schoolId, draft.visibility);
  function show(v: typeof view) {
    setView(v);
    setError('');
    window.scrollTo(0, 0);
  }
  function prepare(v: QuestionInput) {
    return prepareQuestion(
      v,
      files,
      !selftest &&
        (!initial?.geometryDocument ||
          !!initial.answerGeometryDocument ||
          v.continueOnProblem === false),
    );
  }
  function review(v: QuestionInput) {
    setDraft(prepare(v));
    show('review');
  }
  async function save() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const v = prepare(draft),
        stamp = Date.now();
      const question = {
        ...v,
        confirmed: !selftest,
        reference: {
          ...v.reference,
          source: selftest ? 'STUDENT' : 'TEACHER',
          verified: !selftest,
          version: 'ref-' + stamp,
        },
        rubric: { ...v.rubric, version: 'rubric-' + stamp },
      };
      if (selftest)
        await action(
          'selftest',
          { title: v.title, folderId: folderId || null, mode, question },
          'STUDENT',
        );
      else await action('question', { question, questionId, schoolId }, 'STAFF');
      router.push(href);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="editor question-workbench">
      {!selftest && !questionId && view !== 'review' && (
        <div className="qb-tabs qb-entry" aria-label="录入模式">
          {(['manual', 'photo'] as const).map((v, i) => (
            <button
              key={v}
              type="button"
              disabled={pending}
              aria-pressed={view === v}
              onClick={() => show(v)}
            >
              {i ? <Camera size={18} /> : <PenLine size={18} />} {i ? '拍照 AI 录入' : '手动录入'}
            </button>
          ))}
        </div>
      )}
      {!selftest && !questionId && (
        <PhotoQuestionImport
          uploading={uploads > 0}
          active={view === 'photo'}
          draft={draft}
          update={update}
          files={files}
          setFiles={mergeFiles}
          onUploading={onUploading}
          schoolId={schoolId}
          busy={busy}
          setBusy={setBusy}
          onManual={() => show('manual')}
          onReview={review}
          onSuggestions={setSuggestions}
        />
      )}
      {view === 'manual' && (
        <fieldset className="qb-fields" disabled={busy}>
          <ManualQuestionFields
            draft={draft}
            update={update}
            files={files}
            setFiles={mergeFiles}
            onUploading={onUploading}
            catalog={catalog}
            setCatalog={setCatalog}
            schoolId={schoolId}
            questionId={questionId}
            selftest={selftest}
            lockScope={lockScope}
            suggestions={suggestions}
            working={setBusy}
          />
          {selftest && (
            <section className="panel">
              <h2>题集归属与材料关系</h2>
              <label>
                文件夹
                <select value={folderId} onChange={(e) => setFolder(e.target.value)}>
                  <option value="">未分组</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                材料关系
                <select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="SEPARATE">题目和参考答案分别上传</option>
                  <option value="COMBINED">题目和答案在同一文件</option>
                  <option value="QUESTION_ONLY">只有题目（参考答案尚未验证）</option>
                </select>
              </label>
            </section>
          )}
        </fieldset>
      )}
      {view === 'review' && (
        <>
          <h2>教师终审确认</h2>
          <QuestionConfirmReview
            draft={draft}
            catalog={catalog}
            edit={(explanation) => update({ explanation })}
          />
        </>
      )}
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
      {view !== 'photo' && (
        <div className="button-row">
          {view === 'review' ? (
            <>
              <button
                className="button secondary"
                disabled={pending}
                onClick={() => show('manual')}
              >
                返回修改
              </button>
              <button className="button primary" disabled={pending} onClick={() => void save()}>
                确认无误，正式提交至题库
              </button>
            </>
          ) : (
            <button
              className="button primary"
              disabled={pending}
              onClick={() => {
                if (selftest) void save();
                else
                  try {
                    review(draft);
                  } catch (e) {
                    setError((e as Error).message);
                  }
              }}
            >
              {selftest
                ? '保存私人题集'
                : draft.questionFormat === 'DRAWING'
                  ? '下一步：预览 3D 与步骤并确认入库'
                  : '下一步：预览并确认入库'}
            </button>
          )}
          <Link className="button ghost" href={href}>
            {selftest ? '返回我的自测' : '返回题库'}
          </Link>
        </div>
      )}
    </div>
  );
}
