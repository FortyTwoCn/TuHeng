'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type QuestionInput } from '@tuheng/contracts';
import { useConfirmation } from '@tuheng/ui';
import { Camera, PenLine } from 'lucide-react';
import { action, ActionError } from './Actions';
import { useLeaveGuard } from './useLeaveGuard';
import { ManualQuestionFields } from './question-bank/ManualQuestionFields';
import { PhotoQuestionImport } from './question-bank/PhotoQuestionImport';
import { QuestionConfirmReview } from './question-bank/QuestionConfirmReview';
import {
  initialDraft,
  formatFields,
  questionsHref,
  type Attachments,
  type Taxonomy,
  type Update,
} from './question-bank/model';
import { prepareQuestion, type QuestionIssue } from './question-bank/prepare-question';
import { useQuestionDraftSession } from './question-bank/useQuestionDraftSession';
import { QuestionModelStatus, useQuestionModels } from './question-bank/QuestionModelStatus';

type View = 'manual' | 'photo' | 'review';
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
  ownerId = '',
}: {
  area?: 'teacher' | 'school' | 'admin';
  taxonomy?: Taxonomy;
  knowledge?: Taxonomy['knowledgePoints'];
  selftest?: boolean;
  folders?: { id: string; title: string }[];
  initial?: QuestionInput & { id: string; ownerId: string };
  questionId?: string;
  schoolId?: string | null;
  initialAssets?: Attachments;
  lockScope?: boolean;
  ownerId?: string;
}) {
  const router = useRouter(),
    confirm = useConfirmation();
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
  const [files, setFiles] = useState<Attachments>(initialAssets ?? { stem: [], reference: [] });
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [svgOnly, setSvgOnly] = useState(
    !(
      initial?.stemSvg &&
      initialAssets?.stem.some(
        (f) => initial.assetIds.includes(f.id) && f.mime.startsWith('image/'),
      )
    ),
  );
  const [view, setView] = useState<View>('manual'),
    [tab, setTab] = useState<'problem' | 'answer'>('problem');
  const [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    submitting = useRef(false);
  const [uploads, setUploads] = useState(0),
    [generation, setGeneration] = useState(0);
  const [issue, setIssue] = useState<QuestionIssue>(),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [folderId, setFolder] = useState(''),
    [mode, setMode] = useState('SEPARATE');
  const snapshot = useMemo(
    () => ({ draft, files, svgOnly, suggestions }),
    [draft, files, svgOnly, suggestions],
  );
  const fingerprint = useMemo(() => JSON.stringify(snapshot), [snapshot]);
  const [baseline, setBaseline] = useState(fingerprint);
  const dirty = fingerprint !== baseline || !!folderId || mode !== 'SEPARATE';
  const session = useQuestionDraftSession(
    !selftest && !questionId && ownerId
      ? 'tuheng:question-draft:' + area + ':' + (schoolId ?? 'platform')
      : null,
    ownerId,
    snapshot,
    dirty,
  );
  const modelState = useQuestionModels(!selftest, schoolId);
  const modelStatus = <QuestionModelStatus {...modelState} admin={area === 'admin'} />;
  const pending = busy || saving || uploads > 0;
  const update: Update = (patch) => {
    setDraft((old) => ({ ...old, ...patch }));
    setIssue(undefined);
  };
  const mergeFiles = (patch: Partial<Attachments>) => setFiles((old) => ({ ...old, ...patch }));
  const onUploading = (active: boolean) => setUploads((n) => n + (active ? 1 : -1));
  const href = selftest ? '/student/selftests' : questionsHref(area, schoolId, draft.visibility);
  useLeaveGuard(dirty && !saving, (url) => {
    void confirm('题目尚未保存，确定离开当前页面？').then((leave) => {
      if (leave) router.push(url.pathname + url.search + url.hash);
    });
  });
  useEffect(() => {
    if (!issue || view !== 'manual') return;
    const el = document.getElementById('qb-' + issue.field);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [issue, view]);
  function show(next: View) {
    setView(next);
    setError('');
    setIssue(undefined);
    setNotice('');
    window.scrollTo(0, 0);
  }
  function locate(problem: QuestionIssue, photo = false) {
    show('manual');
    if (problem.field === 'drawing-answer') setTab('answer');
    if (problem.field === 'drawing-problem') setTab('problem');
    setIssue(problem);
    if (photo) setNotice('AI 已提取题干与图形，请人工核对补全后再提交。' + problem.message);
  }
  function review(value: QuestionInput, photo = false) {
    const result = prepareQuestion(value, files, { selftest, svgOnly });
    if (!result.ok) {
      locate(result.issue, photo);
      return result.issue;
    }
    setDraft(result.data);
    show('review');
  }
  async function save(intent: 'submit' | 'continue' | 'draft') {
    if (pending || submitting.current) return;
    const staging = intent === 'draft';
    const result = prepareQuestion(draft, files, { selftest, svgOnly, pending: staging });
    if (!result.ok) {
      locate(result.issue);
      return;
    }
    const v = result.data,
      stamp = Date.now();
    const visibility = staging && v.visibility === 'PUBLIC' ? 'PRIVATE' : v.visibility;
    const copyDraft =
      staging && initial && (initial.ownerId !== ownerId || initial.visibility !== visibility);
    setError('');
    setSaving(true);
    submitting.current = true;
    try {
      const question = {
        ...v,
        visibility,
        confirmed: !selftest && !staging,
        ...(staging ? { draft: true } : {}),
        reference: {
          ...v.reference,
          source: selftest ? 'STUDENT' : 'TEACHER',
          verified: !selftest && !staging,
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
      else
        await action(
          'question',
          {
            question,
            schoolId,
            questionId: copyDraft ? undefined : questionId,
            sourceVersionId: copyDraft ? initial?.id : undefined,
          },
          'STAFF',
        );
      session.clear();
      if (intent === 'continue') {
        const next = { ...initialDraft(v.chapter), ...formatFields(v.questionFormat), visibility };
        const fresh = {
          draft: next,
          files: { stem: [], reference: [] },
          svgOnly: true,
          suggestions: [],
        };
        setBaseline(JSON.stringify(fresh));
        setDraft(next);
        setFiles(fresh.files);
        setSvgOnly(true);
        setSuggestions([]);
        setGeneration((n) => n + 1);
        setTab('problem');
        show('manual');
        setNotice('已提交至题库，可以继续添加下一题。');
        setSaving(false);
        submitting.current = false;
      } else {
        const target = selftest ? href : questionsHref(area, schoolId, visibility);
        if (!selftest) {
          try {
            sessionStorage.setItem(
              'tuheng:question-notice',
              staging ? '已暂存为待确认草稿。' : '题目已正式提交至题库。',
            );
          } catch {
            /* Navigation still succeeds. */
          }
        }
        router.push(target);
        router.refresh();
      }
    } catch (e) {
      if (e instanceof ActionError && e.code === 'ANSWER_GEOMETRY_AUDIT_FAILED')
        locate({ field: 'drawing-answer', message: e.message });
      else setError((e as Error).message);
      setSaving(false);
      submitting.current = false;
    }
  }
  return (
    <div className="editor question-workbench">
      {session.recovery && (
        <section className="alert" role="status">
          <strong>检测到上次未提交的出题草稿</strong>
          <div className="button-row">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                const stored = session.recovery!;
                session.clear();
                setDraft(initialDraft('', stored.draft));
                setFiles(stored.files);
                setSvgOnly(stored.svgOnly);
                setSuggestions(stored.suggestions);
                show('manual');
                setNotice('已恢复上次的出题草稿。');
              }}
            >
              恢复草稿
            </button>
            <button type="button" className="button secondary" onClick={session.clear}>
              丢弃草稿
            </button>
          </div>
        </section>
      )}
      {session.storageError && (
        <p className="alert">浏览器暂存空间不足或不可用，请使用“暂存为待确认草稿”保存。</p>
      )}
      {notice && (
        <p role="status" className="alert qb-notice">
          {notice}
        </p>
      )}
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
          key={'photo-' + generation}
          uploading={uploads > 0}
          active={view === 'photo'}
          draft={draft}
          update={update}
          files={files}
          setFiles={mergeFiles}
          onUploading={onUploading}
          schoolId={schoolId}
          busy={busy || saving}
          setBusy={setBusy}
          onManual={() => show('manual')}
          onRepair={(issue) => locate(issue, true)}
          onPhoto={() => show('photo')}
          onReview={(v) => review(v, true)}
          onSuggestions={setSuggestions}
          modelStatus={modelStatus}
        />
      )}
      {view === 'manual' && (
        <fieldset key={generation} className="qb-fields" disabled={busy || saving}>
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
            issue={issue}
            tab={tab}
            setTab={setTab}
            legacy={
              !!initial && initial.questionFormat === 'DRAWING' && !initial.answerGeometryDocument
            }
            svgOnly={svgOnly}
            setSvgOnly={setSvgOnly}
            modelStatus={modelStatus}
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
          <QuestionConfirmReview draft={draft} catalog={catalog} edit={update} />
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
              <button
                className="button primary"
                disabled={pending}
                onClick={() => void save('submit')}
              >
                确认无误，正式提交至题库
              </button>
              {!questionId && (
                <button
                  className="button secondary"
                  disabled={pending}
                  onClick={() => void save('continue')}
                >
                  提交并继续添加下一题
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className="button primary"
                disabled={pending}
                onClick={() => (selftest ? void save('submit') : review(draft))}
              >
                {selftest
                  ? '保存私人题集'
                  : draft.questionFormat === 'DRAWING'
                    ? '下一步：预览 3D 与步骤并确认入库'
                    : '下一步：预览并确认入库'}
              </button>
              {!selftest && (
                <button
                  className="button secondary"
                  disabled={pending}
                  onClick={() => void save('draft')}
                >
                  暂存为待确认草稿
                </button>
              )}
              {!selftest && draft.visibility === 'PUBLIC' && (
                <small>待确认草稿存入私有题库。</small>
              )}
            </>
          )}
          <Link className="button ghost" href={href}>
            {selftest ? '返回我的自测' : '返回题库'}
          </Link>
        </div>
      )}
    </div>
  );
}
