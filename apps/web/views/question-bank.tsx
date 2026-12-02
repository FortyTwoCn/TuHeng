import Link from 'next/link';
import { database } from '@tuheng/database';
import * as domain from '@tuheng/domain';
import type { Actor } from '@tuheng/domain';
import { PageTitle } from '@tuheng/ui';
import { QuestionBankList } from '../components/question-bank/QuestionBankList';
import { QuestionEditor } from '../components/QuestionEditor';
import { QuestionConfirmReview } from '../components/question-bank/QuestionConfirmReview';
export async function QuestionsView({
  a,
  segments,
  selectedSchool,
  bank,
}: {
  a: Actor;
  segments: string[];
  selectedSchool?: string;
  bank?: string;
}) {
  domain.ensure(
    a.kind === 'TEACHER' || a.kind === 'SCHOOL_ADMIN' || a.kind === 'SITE_ADMIN',
    'FORBIDDEN',
    403,
  );
  const area = a.kind === 'SCHOOL_ADMIN' ? 'school' : a.kind === 'SITE_ADMIN' ? 'admin' : 'teacher';
  const schoolId = a.schoolId ?? (a.kind === 'SITE_ADMIN' ? (selectedSchool ?? null) : null);
  const school = schoolId ? await database.get('school', schoolId) : null;
  if (schoolId) domain.ensure(school?.active, 'SCHOOL_DISABLED', 403);
  const query =
    area === 'admin'
      ? schoolId
        ? '?schoolId=' + encodeURIComponent(schoolId)
        : '?scope=platform'
      : '';
  const taxonomy = await domain.listQuestionTaxonomy(database, a, schoolId);
  if (segments[1] === 'new')
    return (
      <>
        <PageTitle
          eyebrow="QUESTION LIBRARY"
          title="创建题目"
          description="先确认题意、参考答案与评分细则，再用于正式作业。"
        />
        <QuestionEditor
          key={area + ':' + a.id + ':' + schoolId}
          ownerId={a.id}
          area={area}
          schoolId={schoolId}
          taxonomy={taxonomy}
        />
      </>
    );
  const questions = await domain.listQuestions(database, a, schoolId);
  if (segments[1]) {
    const q = questions.find((q) => q.id === segments[1]);
    domain.ensure(q, 'NOT_FOUND', 404);
    const parent = await database.get('question', q.questionId);
    domain.ensure(parent, 'NOT_FOUND', 404);
    if (segments[2] === 'detail' || !q.canEdit) {
      const points = await database.list('knowledgePoint', { id: { in: q.knowledgeIds } });
      return (
        <>
          <PageTitle title="题目详情" description={'版本 v' + q.version} />
          <QuestionConfirmReview
            draft={{
              ...q,
              reference: { ...q.reference, assetIds: q.canEdit ? q.reference.assetIds : [] },
            }}
            catalog={{ chapters: taxonomy.chapters, knowledgePoints: points }}
          />
          <Link className="button secondary" href={'/' + area + '/questions' + query}>
            返回题库
          </Link>
        </>
      );
    }
    const stemIds = [...new Set([...q.assetIds, ...(q.reference.privateStemAssetIds ?? [])])];
    const attachments = await database.list('storedAsset', {
      id: { in: [...stemIds, ...q.reference.assetIds] },
    });
    const metadata = (ids: string[]) =>
      ids.flatMap((id) => {
        const asset = attachments.find((row) => row.id === id);
        return asset ? [{ id, name: asset.name, mime: asset.mime }] : [];
      });
    return (
      <>
        <PageTitle
          eyebrow="QUESTION VERSION"
          title="编辑题目 · 保存新版本"
          description={`当前版本 v${q.version}。已有作业仍引用原版本。`}
        />
        <QuestionEditor
          key={q.id}
          ownerId={a.id}
          area={area}
          taxonomy={
            schoolId === parent.schoolId
              ? taxonomy
              : await domain.listQuestionTaxonomy(database, a, parent.schoolId)
          }
          lockScope={parent.ownerId !== a.id && a.kind !== 'SITE_ADMIN'}
          initial={q}
          questionId={q.questionId}
          schoolId={parent.schoolId}
          initialAssets={{ stem: metadata(stemIds), reference: metadata(q.reference.assetIds) }}
        />
      </>
    );
  }
  const latestByQuestion = new Map<string, (typeof questions)[number]>();
  for (const q of questions) {
    if ((latestByQuestion.get(q.questionId)?.version ?? 0) < q.version)
      latestByQuestion.set(q.questionId, q);
  }
  const latest = [...latestByQuestion.values()];
  const points = new Map(
    (
      await database.list(
        'knowledgePoint',
        { id: { in: [...new Set(latest.flatMap((q) => q.knowledgeIds))] } },
        { take: null },
      )
    ).map((p) => [p.id, p.title]),
  );
  return (
    <>
      <PageTitle
        eyebrow="REUSABLE & VERSIONED"
        title="题库管理"
        description="以版本保存题目、答案与评分依据，让历史作答可追溯。"
        action={
          <Link className="button primary" href={`/${area}/questions/new${query}`}>
            ＋ 创建题目
          </Link>
        }
      />
      {area === 'admin' && (
        <div className="button-row">
          {!school && (
            <Link prefetch={false} className="button secondary" href="/admin/questions?choose=1">
              选择学校题库
            </Link>
          )}
          {school && (
            <Link className="button secondary" href="/admin/questions?scope=platform">
              返回平台题库
            </Link>
          )}
        </div>
      )}
      <QuestionBankList
        rows={latest.map((q) => ({
          id: q.id,
          questionId: q.questionId,
          title: q.title,
          content: q.content,
          chapter: q.chapter,
          visibility: q.visibility,
          questionFormat: q.questionFormat,
          version: q.version,
          confirmed: q.confirmed && q.reference.verified,
          maxPoints: q.maxPoints,
          canEdit: q.canEdit,
          own: q.ownerId === a.id,
          points: q.knowledgeIds.flatMap((id) =>
            points.has(id) ? [{ id, title: points.get(id)! }] : [],
          ),
        }))}
        initial={bank === 'PUBLIC' || (bank === 'SCHOOL' && schoolId) ? bank : 'PRIVATE'}
        area={area}
        query={query}
        schoolId={schoolId}
      />
    </>
  );
}
