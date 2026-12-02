import { BatchPublish } from '../components/BatchPublish';
import Link from 'next/link';
import { database } from '@tuheng/database';
import * as domain from '@tuheng/domain';
import type { Actor } from '@tuheng/domain';
import { Panel, PageTitle, Empty, Badge } from '@tuheng/ui';
import { ClipboardList, ArrowRight } from 'lucide-react';
import { Stat, Status, date } from './shared';
import { assignmentOptions } from '../lib/assignment-questions';
import { AssignmentEditor } from '../components/AssignmentEditor';
import { ExportButton } from '../components/Actions';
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
export { QuestionsView } from './question-bank';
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
  const questions = await domain.listQuestions(database, a, schoolId);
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
        questions={assignmentOptions(questions)}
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
