import Link from 'next/link';
import { database } from '@tuheng/database';
import { assignmentDetails, type Actor } from '@tuheng/domain';
import { Panel, PageTitle, Badge } from '@tuheng/ui';
import { formatPoints } from '@tuheng/contracts';
import { ReviseAudience } from '../components/identity/ReviseAudience';
import { PublishAudience } from '../components/identity/PublishAudience';
import { ActionButton } from '../components/Actions';
import { SubmissionEditor } from '../components/SubmissionEditor';
import { DrawingViewer } from '../components/DrawingViewer';
import { GeometryEditor } from '@tuheng/geometry-editor';
import { StemFigure, ObjectiveReadout } from '../components/question-bank/QuestionContent';
import { studentFields, formats } from '../components/question-bank/model';
import { date, Status } from './shared';
export async function AssignmentDetails({
  a,
  id,
  selectedSchool,
}: {
  a: Actor;
  id: string;
  selectedSchool?: string;
}) {
  const detail = await assignmentDetails(database, a, id, selectedSchool);
  const { assignment, teacher, manager, items } = detail;
  return (
    <>
      <PageTitle
        eyebrow="ASSIGNMENT DETAIL"
        title={assignment.title}
        description={`开始 ${date(assignment.startsAt)} · 截止 ${date(assignment.dueAt)} · 北京时间`}
        action={<Status status={assignment.status} />}
      />
      <Panel>
        <div className="metadata">
          <span>{items.length} 道题</span>
          <span>总分 {formatPoints(items.reduce((s, i) => s + i.question.maxPoints, 0))}</span>
          <span>{assignment.allowLate ? '允许迟交' : '不允许迟交'}</span>
          <span>最多提交 {assignment.maxAttempts} 次</span>
        </div>
        {(teacher || manager) &&
          assignment.status === 'DRAFT' &&
          (assignment.audience ? (
            <PublishAudience assignmentId={id} />
          ) : (
            <ActionButton
              name="assignment-publish"
              data={{ id }}
              confirm="发布后将固定题目和评分细则版本，是否发布？"
              className="button primary"
            >
              正式发布作业
            </ActionButton>
          ))}
        {manager && assignment.status === 'PUBLISHED' && assignment.audience && (
          <ReviseAudience
            assignmentId={id}
            canAssign={a.kind !== 'TEACHER'}
            initial={assignment.audience}
            revision={assignment.audienceRevision ?? 0}
          />
        )}
        {teacher && (
          <p className="small muted">版本已冻结。学生提交后，在批改复核工作台逐项确认。</p>
        )}
      </Panel>
      {await Promise.all(
        items.map(async (item, index) => {
          const assets = await database.list('storedAsset', { id: { in: item.question.assetIds } });
          const own = item.submissions.find((s) => s.userId === a.id);
          const draft = own
            ? await database.list('storedAsset', { id: { in: own.draftAssetIds } })
            : [];
          const details = (
            <>
              <div className="metadata">
                <span>{formats[item.question.questionFormat]}</span>
                <span>题目版本 v{item.question.version}</span>
                {item.question.chapter && <span>{item.question.chapter}</span>}
              </div>
              <StemFigure svg={item.question.stemSvg} />
              {assets.length > 0 && !item.question.stemSvg && (
                <DrawingViewer assets={assets} realm={a.kind === 'STUDENT' ? 'STUDENT' : 'STAFF'} />
              )}
              <details>
                <summary>查看评分细则</summary>
                <table className="score-table">
                  <tbody>
                    {item.question.rubric.items.map((c) => (
                      <tr key={c.id}>
                        <td>
                          {c.name}
                          <p className="muted small">{c.correctness}</p>
                        </td>
                        <td>{formatPoints(c.maxPoints)} 分</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          );
          const versions = item.attempts.length > 0 && (
            <details className="submission-versions">
              <summary>我的提交版本（{item.attempts.length}）</summary>
              {item.attempts.map((at) => (
                <Link className="list-item" key={at.id} href={`/student/results/${at.id}`}>
                  <strong>作答 v{at.version}</strong>
                  <span>{date(at.submittedAt)}</span>
                  <Badge tone={at.publishedDecisionId ? 'green' : 'blue'}>
                    {at.publishedDecisionId ? '查看成绩' : '查看处理状态'}
                  </Badge>
                </Link>
              ))}
            </details>
          );
          const acceptsAnswer =
            item.attempts.length < assignment.maxAttempts &&
            (assignment.allowLate || new Date() <= assignment.dueAt);
          if (
            !teacher &&
            !manager &&
            acceptsAnswer &&
            (item.question.geometryDocument || item.question.studentEditorType)
          )
            return (
              <SubmissionEditor
                key={item.id}
                itemId={item.id}
                initial={draft}
                requiresCadAnswer={item.requiresCadAnswer}
                problemGeometry={item.question.geometryDocument}
                draftGeometry={own?.draftGeometry}
                independentEditor={
                  item.question.continueOnProblem ? null : item.question.studentEditorType
                }
                assignmentTask={{
                  number: index + 1,
                  count: items.length,
                  title: item.question.title,
                  content: item.question.content,
                  maxPoints: formatPoints(item.question.maxPoints),
                  attempts: item.attempts.length,
                  maxAttempts: assignment.maxAttempts,
                  hasDraft: !!(own?.draftGeometry || own?.draftAssetIds.length),
                }}
              >
                {details}
                {versions}
              </SubmissionEditor>
            );
          return (
            <Panel
              key={item.id}
              title={`${String(index + 1).padStart(2, '0')} · ${item.question.title}`}
              action={<Badge>{formatPoints(item.question.maxPoints)} 分</Badge>}
            >
              <p>{item.question.content}</p>
              {details}
              {item.question.geometryDocument && (
                <GeometryEditor
                  value={item.question.geometryDocument}
                  readOnly
                  role="teacher"
                  documentName="题干图纸"
                />
              )}
              {item.question.objectivePayload && (teacher || manager || !acceptsAnswer) && (
                <ObjectiveReadout payload={item.question.objectivePayload} standard />
              )}
              {teacher ? (
                <>
                  <h3>学生提交</h3>
                  {item.attempts.length ? (
                    item.attempts.map((at) => (
                      <Link className="list-item" key={at.id} href={`/teacher/reviews/${at.id}`}>
                        <strong>
                          {at.ownerId.slice(0, 8)} · 作答 v{at.version}
                        </strong>
                        <span>{date(at.submittedAt)}</span>
                        <Badge tone={at.publishedDecisionId ? 'green' : 'amber'}>
                          {at.publishedDecisionId ? '成绩已发布' : '待复核'}
                        </Badge>
                      </Link>
                    ))
                  ) : (
                    <p className="muted">尚无学生提交。</p>
                  )}
                </>
              ) : manager ? (
                <p>此作业由指定教师复核；管理权限不开放学生私有作答。</p>
              ) : (
                <>
                  {versions}
                  {acceptsAnswer ? (
                    <SubmissionEditor
                      itemId={item.id}
                      objective={studentFields(item.question.objectivePayload)}
                      draftObjective={own?.draftObjectiveAnswer}
                      initial={draft}
                      requiresCadAnswer={item.requiresCadAnswer}
                      problemGeometry={item.question.geometryDocument}
                      draftGeometry={own?.draftGeometry}
                      independentEditor={
                        item.question.continueOnProblem ? null : item.question.studentEditorType
                      }
                    />
                  ) : (
                    <div className="alert">当前不开放新提交。已有作答和成绩可以继续查看。</div>
                  )}
                </>
              )}
            </Panel>
          );
        }),
      )}
    </>
  );
}
