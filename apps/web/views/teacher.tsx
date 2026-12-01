import { BatchPublish } from '../components/BatchPublish';
import Link from 'next/link';
import { database } from '@tuheng/database';
import * as domain from '@tuheng/domain';
import type { Actor } from '@tuheng/domain';
import { Panel, PageTitle, Empty, Badge } from '@tuheng/ui';
import { formatPoints } from '@tuheng/contracts';
import { ClipboardList, ArrowRight } from 'lucide-react';
import { Stat, Status, date } from './shared';
import { QuestionEditor } from '../components/QuestionEditor';
import { AssignmentEditor } from '../components/AssignmentEditor';
import { ActionButton, ExportButton } from '../components/Actions';
import { recentTeachingAudit } from '../../../packages/infrastructure/src/audit-queries';
export async function TeacherDashboard({ a }: { a: Actor }) {
  const [classes, assignments, reviews, recent] = await Promise.all([
    domain.visibleClasses(database, a),
    domain.listAssignments(database, a),
    domain.listReviews(database, a),
    recentTeachingAudit(a),
  ]);
  const appeals = await database.list('appeal', {
    attemptId: { in: reviews.map((r) => r.attempt.id) },
    status: 'OPEN',
  });
  const pending = reviews.filter((r) => !r.attempt.publishedDecisionId);
  return (
    <>
      <PageTitle
        eyebrow="TEACHING WORKSPACE"
        title={`${a.name}，教学工作台`}
        description="优先处理需要你判断的作答，让反馈及时回到学生手中。"
        action={
          <Link className="button primary" href="/teacher/assignments/new">
            ＋ 布置作业
          </Link>
        }
      />
      <div className="stats">
        <Stat title="负责教学班" value={classes.length} unit="个" foot="仅显示当前授权范围" />
        <Stat
          title="已发布作业"
          value={assignments.filter((a) => a.status === 'PUBLISHED').length}
          unit="份"
          foot="题目与细则版本已固定"
        />
        <Stat
          title="待复核作答"
          value={pending.length}
          unit="份"
          foot="包含 AI 建议及人工处理任务"
        />
        <Stat title="待处理申诉" value={appeals.length} unit="条" foot="维护每一次成绩更正记录" />
      </div>
      <div className="dashboard-grid">
        <div>
          <div className="hero-banner">
            <p className="eyebrow">HUMAN JUDGMENT · AI ASSISTANCE</p>
            <h2>把判断留给教师，把证据摆在眼前。</h2>
            <p>图纸、逐项建议与历史记录集中复核。你确认后，正式成绩才会向学生发布。</p>
          </div>
          <Panel title="待办 · 作答复核" action={<Link href="/teacher/reviews">全部复核 →</Link>}>
            {pending.length ? (
              pending.slice(0, 8).map((r) => (
                <Link
                  className="list-item"
                  href={`/teacher/reviews/${r.attempt.id}`}
                  key={r.attempt.id}
                >
                  <span className="list-icon">
                    <ClipboardList size={17} />
                  </span>
                  <span className="grow">
                    <strong>
                      {r.owner} · {r.question?.title}
                    </strong>
                    <p>
                      {date(r.attempt.submittedAt)} · 作答 v{r.attempt.version}
                    </p>
                  </span>
                  {r.run && <Status status={r.run.status} />}
                  <ArrowRight size={14} />
                </Link>
              ))
            ) : (
              <Empty
                title="当前没有待复核作答"
                description="学生提交后，将按实际处理状态出现在这里。"
              />
            )}
          </Panel>
        </div>
        <aside>
          <Panel title="我的教学班">
            {classes.map((c) => (
              <Link className="list-item" key={c.id} href={`/teacher/classes/${c.id}`}>
                <span className="grow">
                  <strong>{c.name}</strong>
                  <p>学生名单 · 完成记录</p>
                </span>
                <ArrowRight size={14} />
              </Link>
            ))}
          </Panel>
          <Panel title="最近教学操作">
            {recent.map((log) => (
              <div className="list-item" key={log.id}>
                <div>
                  <strong>{log.label}</strong>
                  <p>{log.summary}</p>
                  <small className="muted">
                    {date(log.time)}
                    {log.resourceRef ? ' · 编号 ' + log.resourceRef : ''}
                  </small>
                </div>
              </div>
            ))}
            {!recent.length && <p className="muted">暂无教学操作。</p>}
          </Panel>
        </aside>
      </div>
    </>
  );
}
export async function QuestionsView({
  a,
  segments,
  selectedSchool,
}: {
  a: Actor;
  segments: string[];
  selectedSchool?: string;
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
  const knowledge = await database.list('knowledgePoint');
  if (segments[1] === 'new')
    return (
      <>
        <PageTitle
          eyebrow="QUESTION LIBRARY"
          title="创建题目"
          description="先确认题意、参考答案与评分细则，再用于正式作业。"
        />
        <QuestionEditor area={area} schoolId={schoolId} knowledge={knowledge} />
      </>
    );
  const questions = await domain.listQuestions(database, a);
  if (segments[1]) {
    const q = questions.find((q) => q.id === segments[1]);
    domain.ensure(q, 'NOT_FOUND', 404);
    const parent = await database.get('question', q.questionId);
    domain.ensure(
      parent && (a.kind !== 'SITE_ADMIN' || parent.schoolId === schoolId),
      'NOT_FOUND',
      404,
    );
    const attachments = await database.list('storedAsset', {
      id: { in: [...q.assetIds, ...q.reference.assetIds] },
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
          area={area}
          knowledge={knowledge}
          initial={q}
          questionId={q.questionId}
          schoolId={parent.schoolId}
          initialAssets={{ stem: metadata(q.assetIds), reference: metadata(q.reference.assetIds) }}
        />
      </>
    );
  }
  const ownedIds = new Set(
    (await database.list('question', { ownerId: a.id, schoolId, selfTest: false })).map(
      (row) => row.id,
    ),
  );
  const latest = questions.filter(
    (q) =>
      ownedIds.has(q.questionId) &&
      !questions.some((v) => v.questionId === q.questionId && v.version > q.version),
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
      <Panel title={`个人题库 · ${latest.length} 道`}>
        {latest.length ? (
          <div className="table-scroll">
            <table className="score-table">
              <thead>
                <tr>
                  <th>题目 / 章节</th>
                  <th>版本</th>
                  <th>状态</th>
                  <th>满分</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((q) => (
                  <tr key={q.id}>
                    <td>
                      <strong>{q.title}</strong>
                      <p className="small muted">{q.chapter}</p>
                    </td>
                    <td>v{q.version}</td>
                    <td>
                      <Badge tone={q.confirmed ? 'green' : 'amber'}>
                        {q.confirmed ? '教师已确认' : '待确认'}
                      </Badge>
                    </td>
                    <td>{formatPoints(q.maxPoints)}</td>
                    <td>
                      <Link className="button ghost" href={`/${area}/questions/${q.id}${query}`}>
                        编辑新版本
                      </Link>
                      <ActionButton
                        name="question"
                        data={{
                          schoolId,
                          sourceVersionId: q.id,
                          question: { ...q, title: `${q.title}（副本）` },
                        }}
                      >
                        复制
                      </ActionButton>
                      <ActionButton
                        name="question-disable"
                        data={{ id: q.questionId }}
                        confirm="停用后不能加入新作业，历史作业保留。"
                        className="button ghost"
                      >
                        停用
                      </ActionButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="创建第一道工程图学题目"
            description="上传题干与参考答案，设置可核验的评分细则。"
          />
        )}
      </Panel>
    </>
  );
}
export async function NewAssignment({
  a,
  selectedSchool,
  classId,
}: {
  a: Actor;
  selectedSchool?: string;
  classId?: string;
}) {
  domain.ensure(a.kind, 'IDENTITY_REQUIRED', 403);
  const schoolId = a.schoolId ?? selectedSchool;
  const classes = schoolId ? (await domain.teachingScope(database, a, schoolId)).classes : [];
  const initialClassId = classes.find((cls) => cls.id === classId)?.id;
  const questions = await domain.listQuestions(database, a);
  const scope = new Map(
    (await database.list('question', { ownerId: a.id, selfTest: false })).map((q) => [
      q.id,
      q.schoolId,
    ]),
  );
  return (
    <>
      <PageTitle
        eyebrow="TEACHING · PUBLISH"
        title="创建课程作业"
        description="保存草稿后检查题目与发布对象，再正式发布。"
      />
      <AssignmentEditor
        key={schoolId + ':' + initialClassId}
        identity={{ id: a.id, kind: a.kind, schoolId: a.schoolId }}
        classes={classes}
        initialSchool={selectedSchool}
        initialClassId={initialClassId}
        questions={questions
          .filter((q) => scope.has(q.questionId))
          .map((q) => ({ ...q, schoolId: scope.get(q.questionId) ?? null }))}
      />
    </>
  );
}
export async function ReviewsView({ a }: { a: Actor }) {
  const reviews = await domain.listReviews(database, a);
  const decisions = await Promise.all(
    reviews.map(async (r) => {
      const decision = (
        await database.list(
          'gradeDecision',
          { attemptId: r.attempt.id },
          { orderBy: 'revision', desc: true, take: 1 },
        )
      )[0];
      return decision && !decision.publishedAt
        ? { id: decision.id, label: `${r.owner} · ${r.question?.title}` }
        : null;
    }),
  );
  return (
    <>
      <PageTitle
        eyebrow="GRADING & REVIEW"
        title="批改复核"
        description="对照原始图纸、AI 建议与评分细则，逐项确认正式结果。"
      />
      {a.roles.includes('TEACHER') && (
        <BatchPublish decisions={decisions.filter((d) => d !== null)} />
      )}
      <Panel title="学生作答">
        {reviews.length ? (
          reviews.map((r) => (
            <Link
              className="list-item"
              href={`/teacher/reviews/${r.attempt.id}`}
              key={r.attempt.id}
            >
              <span className="grow">
                <strong>
                  {r.owner} · {r.question?.title}
                </strong>
                <p>
                  {date(r.attempt.submittedAt)} · 版本 {r.attempt.version}
                </p>
              </span>
              {r.attempt.publishedDecisionId ? (
                <Badge tone="green">正式成绩已发布</Badge>
              ) : r.run ? (
                <Status status={r.run.status} />
              ) : (
                <Badge>等待处理</Badge>
              )}
              <ArrowRight size={15} />
            </Link>
          ))
        ) : (
          <Empty title="尚无学生作答" description="发布作业并收到提交后，即可开始复核。" />
        )}
      </Panel>
    </>
  );
}
export async function AnalyticsView({ a }: { a: Actor }) {
  const classes = await domain.visibleClasses(database, a);
  const reviews = await domain.listReviews(database, a);
  const published = reviews.filter((r) => r.attempt.publishedDecisionId);
  const decisions = await database.list('gradeDecision', {
    id: { in: published.map((r) => r.attempt.publishedDecisionId!) },
  });
  const avg = decisions.length
    ? decisions.reduce((s, d) => s + d.points, 0) / decisions.length / 10
    : null;
  const submissions = reviews.length;
  const assignments = await domain.listAssignments(database, a);
  const bins = [0, 0, 0, 0, 0];
  for (const d of decisions) {
    const q = reviews.find((r) => r.attempt.id === d.attemptId)?.question;
    if (q) bins[Math.min(4, Math.floor((d.points / q.maxPoints) * 5))]++;
  }
  return (
    <>
      <PageTitle
        eyebrow="EVIDENCE-BASED TEACHING"
        title="基础学情"
        description="统计仅使用授权班级实际作答与当前正式发布成绩。"
      />
      <div className="stats">
        <Stat title="授权教学班" value={classes.length} foot="按当前教学授权统计" />
        <Stat title="已收到作答" value={submissions} unit="份" foot="包含保留的提交版本" />
        <Stat
          title="正式成绩均分"
          value={avg === null ? '—' : avg.toFixed(1)}
          foot="不同满分题目需分别比较"
        />
        <Stat
          title="已发布成绩"
          value={decisions.length}
          unit="份"
          foot={`${assignments.length} 份作业记录`}
        />
      </div>
      <div className="two-col">
        <Panel title="成绩分布 · 得分率">
          {decisions.length ? (
            <>
              <div
                className="histogram"
                role="img"
                aria-label={bins.map((n, i) => `${i * 20}至${(i + 1) * 20}%：${n}份`).join('；')}
              >
                {bins.map((n, i) => (
                  <div
                    className="bar"
                    key={i}
                    style={{ height: `${(n / Math.max(...bins, 1)) * 130}px` }}
                  >
                    <span>{n}</span>
                    <small>
                      {i * 20}–{(i + 1) * 20}%
                    </small>
                  </div>
                ))}
              </div>
              <p className="muted small" style={{ marginTop: 40 }}>
                依据各题满分计算得分率；包括最新发布的更正成绩。
              </p>
            </>
          ) : (
            <Empty title="尚无正式成绩" description="教师复核发布后生成真实统计。" />
          )}
        </Panel>
        <Panel title="班级提交与导出">
          {await Promise.all(
            classes.map(async (c) => {
              const enrollment = await database.list('enrollment', { classId: c.id });
              const recipients = a.schoolId
                ? (
                    await database.list('assignmentRecipient', {
                      schoolId: a.schoolId,
                      active: true,
                    })
                  ).filter((r) => r.classIds.includes(c.id) && r.reviewerIds.includes(a.id))
                : [];
              const ass = assignments.filter(
                (x) =>
                  (x.classId === c.id || recipients.some((r) => r.assignmentId === x.id)) &&
                  x.status === 'PUBLISHED',
              );
              const its = await database.list('assignmentItem', {
                assignmentId: { in: ass.map((x) => x.id) },
              });
              const allSubs = await database.list('submission', {
                itemId: { in: its.map((x) => x.id) },
              });
              const subs = allSubs.filter((s) => {
                const assignmentId = its.find((i) => i.id === s.itemId)?.assignmentId;
                return (
                  !ass.find((a) => a.id === assignmentId)?.audienceRevision ||
                  recipients.some(
                    (r) => r.assignmentId === assignmentId && r.studentId === s.userId,
                  )
                );
              });
              const at = await database.list('submissionAttempt', {
                submissionId: { in: subs.map((s) => s.id) },
              });
              const submitted = new Set(at.map((at) => at.submissionId)).size,
                expected = its.reduce(
                  (count, item) =>
                    count +
                    (ass.find((a) => a.id === item.assignmentId)?.audienceRevision
                      ? recipients.filter((r) => r.assignmentId === item.assignmentId).length
                      : enrollment.length),
                  0,
                );
              return (
                <div className="list-item" key={c.id}>
                  <div className="grow">
                    <strong>{c.name}</strong>
                    <p>
                      {submitted} / {expected} 题次 · 提交率{' '}
                      {expected ? Math.round((submitted / expected) * 100) : 0}%
                    </p>
                  </div>
                  <ExportButton classId={c.id} />
                </div>
              );
            }),
          )}
        </Panel>
      </div>
    </>
  );
}
