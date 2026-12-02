import { Prisma } from '@prisma/client';
import { AITaskRegistry } from '@tuheng/contracts';
import { prisma } from '@tuheng/database';
import { requireRole, type Actor } from '@tuheng/domain';
import {
  auditActions,
  auditCategories,
  auditDetailLists,
  auditDetailReferences,
  auditNameKey,
  auditReferences,
  presentAudit,
  type AuditCategory,
  type AuditEvent,
  type AuditResource,
} from './audit-presentation';

// These projections contain display names and identifiers only.
const sources: Record<AuditResource, Prisma.Sql> = {
  account: Prisma.sql`SELECT id, name, COALESCE("studentNumber", "loginId") AS identifier, "schoolId" AS school_id FROM "User"`,
  school: Prisma.sql`SELECT id, name, code AS identifier, id AS school_id FROM "School"`,
  course: Prisma.sql`SELECT id, title AS name, code AS identifier, "schoolId" AS school_id FROM "Course"`,
  offering: Prisma.sql`SELECT o.id, c.title || ' · ' || o.term AS name, NULL::text AS identifier, c."schoolId" AS school_id
    FROM "CourseOffering" o JOIN "Course" c ON c.id = o."courseId"`,
  class: Prisma.sql`SELECT id, name, NULL::text AS identifier, "schoolId" AS school_id FROM "TeachingClass"`,
  credential: Prisma.sql`SELECT b.id, s.name || '凭据批次' AS name, NULL::text AS identifier, b."schoolId" AS school_id
    FROM "CredentialDeliveryBatch" b JOIN "School" s ON s.id = b."schoolId"`,
  import: Prisma.sql`SELECT b.id, COALESCE(c.title || ' · ' || o.term, s.name) AS name, NULL::text AS identifier, b."schoolId" AS school_id
    FROM "RosterImportBatch" b JOIN "School" s ON s.id = b."schoolId"
    LEFT JOIN "CourseOffering" o ON o.id = b.scope->>'offeringId'
    LEFT JOIN "Course" c ON c.id = o."courseId" AND c."schoolId" = b."schoolId"`,
  assignment: Prisma.sql`SELECT a.id, a.title AS name, NULL::text AS identifier,
    COALESCE(a."schoolId", c."schoolId") AS school_id FROM "Assignment" a
    LEFT JOIN "TeachingClass" c ON c.id = a."classId"`,
  question: Prisma.sql`SELECT q.id, v.title AS name, NULL::text AS identifier, q."schoolId" AS school_id
    FROM "Question" q JOIN LATERAL (SELECT title FROM "QuestionVersion" v
      WHERE v."questionId" = q.id ORDER BY v.version DESC LIMIT 1) v ON TRUE`,
  questionVersion: Prisma.sql`SELECT v.id, v.title || ' v' || v.version AS name, NULL::text AS identifier, q."schoolId" AS school_id
    FROM "QuestionVersion" v JOIN "Question" q ON q.id = v."questionId"`,
  chapter: Prisma.sql`SELECT id, title AS name, NULL::text AS identifier, "schoolId" AS school_id FROM "QuestionChapter"`,
  knowledge: Prisma.sql`SELECT id, title AS name, NULL::text AS identifier, "schoolId" AS school_id FROM "KnowledgePoint"`,
  attempt: Prisma.sql`SELECT a.id, q.title || ' · 作答 v' || a.version AS name, NULL::text AS identifier, u."schoolId" AS school_id
    FROM "SubmissionAttempt" a JOIN "QuestionVersion" q ON q.id = a."questionVersionId"
    JOIN "User" u ON u.id = a."ownerId"`,
  decision: Prisma.sql`SELECT d.id, u.name || ' · ' || q.title AS name, u."studentNumber" AS identifier, u."schoolId" AS school_id
    FROM "GradeDecision" d JOIN "SubmissionAttempt" a ON a.id = d."attemptId"
    JOIN "QuestionVersion" q ON q.id = a."questionVersionId" JOIN "User" u ON u.id = a."ownerId"`,
  appeal: Prisma.sql`SELECT p.id, u.name || ' · ' || q.title AS name, u."studentNumber" AS identifier, u."schoolId" AS school_id
    FROM "Appeal" p JOIN "SubmissionAttempt" a ON a.id = p."attemptId"
    JOIN "QuestionVersion" q ON q.id = a."questionVersionId" JOIN "User" u ON u.id = p."userId"`,
  announcement: Prisma.sql`SELECT id, title AS name, NULL::text AS identifier, "schoolId" AS school_id FROM "Announcement"`,
  selfTest: Prisma.sql`SELECT s.id, s.title AS name, NULL::text AS identifier, u."schoolId" AS school_id
    FROM "SelfTestSet" s JOIN "User" u ON u.id = s."ownerId"`,
  run: Prisma.sql`SELECT r.id, q.title || ' · 作答 v' || a.version AS name, NULL::text AS identifier, u."schoolId" AS school_id
    FROM "GradingRun" r JOIN "SubmissionAttempt" a ON a.id = r."attemptId"
    JOIN "QuestionVersion" q ON q.id = a."questionVersionId" JOIN "User" u ON u.id = a."ownerId"`,
  provider: Prisma.sql`SELECT id, name, NULL::text AS identifier, NULL::text AS school_id FROM "AIProvider"`,
  model: Prisma.sql`SELECT id, name, NULL::text AS identifier, NULL::text AS school_id FROM "AIModel"`,
  binding: Prisma.sql`SELECT id, CASE "taskKey"
      WHEN 'grading.assignment' THEN '正式作业批改'
      WHEN 'grading.selftest' THEN '自测批改'
      ${Prisma.join(
        Object.entries(AITaskRegistry)
          .filter(([key]) => key.startsWith('question.'))
          .map(([key, task]) => Prisma.sql`WHEN ${key}::text THEN ${task.name}::text`),
        ' ',
      )}
      ELSE '任务规则' END || ' v' || version AS name,
    NULL::text AS identifier, NULL::text AS school_id FROM "AITaskBindingVersion"`,
  smtp: Prisma.sql`SELECT id, '邮件服务 v' || version AS name, NULL::text AS identifier, NULL::text AS school_id FROM "SMTPConfigurationVersion"`,
};

type DisplayName = { kind: AuditResource; id: string; name: string; identifier: string | null };
async function readNames(events: AuditEvent[], schoolId?: string | null) {
  const refs = new Map<AuditResource, Set<string>>();
  for (const event of events)
    for (const { kind, id } of auditReferences(event)) {
      const ids = refs.get(kind) ?? new Set();
      ids.add(id);
      refs.set(kind, ids);
    }
  if (!refs.size) return new Map<string, string>();
  const queries = [...refs].map(
    ([kind, ids]) => Prisma.sql`
    SELECT ${kind}::text AS kind, r.id, r.name, r.identifier FROM (${sources[kind]}) r
    WHERE r.id IN (${Prisma.join([...ids])})
    ${schoolId ? Prisma.sql`AND r.school_id = ${schoolId}` : Prisma.empty}
  `,
  );
  const rows = await prisma.$queryRaw<DisplayName[]>(Prisma.join(queries, ' UNION ALL '));
  return new Map(
    rows.map((row) => [
      auditNameKey(row.kind, row.id),
      row.kind === 'account' && row.identifier ? row.name + '（' + row.identifier + '）' : row.name,
    ]),
  );
}

const definitions = Object.entries(auditActions);
const sourceColumns = Prisma.sql`
  SELECT l.id, l.action, l."resourceId", l.details, l."createdAt",
    u.name AS "actorName", u.kind AS "actorKind", u.roles AS "actorRoles"
  FROM "AuditLog" l JOIN "User" u ON u.id = l."actorId"
`;
const actionGroups = new Map<AuditResource, string[]>();
for (const [action, definition] of definitions) {
  if (!definition.resource) continue;
  const actions = actionGroups.get(definition.resource) ?? [];
  actions.push(action);
  actionGroups.set(definition.resource, actions);
}
const primaryTest = [...actionGroups].map(
  ([kind, actions]) => Prisma.sql`
  (m.kind = ${kind} AND m.id = l."resourceId" AND l.action IN (${Prisma.join(actions)}))
`,
);
const detailTests = [
  ...Object.entries(auditDetailReferences).map(
    ([field, kind]) => Prisma.sql`
    (m.kind = ${kind} AND m.id = l.details->>${field}::text)
  `,
  ),
  ...Object.entries(auditDetailLists).map(
    ([field, kind]) => Prisma.sql`
    (m.kind = ${kind} AND (l.details->${field}::text) ? m.id)
  `,
  ),
];
function keywordConditions(q: string) {
  const text = q.toLowerCase();
  const keyword = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const actions = definitions
    .filter(
      ([, def]) =>
        def.label.toLowerCase().includes(text) ||
        auditCategories[def.category].toLowerCase().includes(text),
    )
    .map(([action]) => action);
  const matches = Object.entries(sources).map(
    ([kind, source]) => Prisma.sql`
    SELECT ${kind}::text AS kind, r.id FROM (${source}) r
    WHERE r.name ILIKE ${keyword} OR r.identifier ILIKE ${keyword}
  `,
  );
  return {
    cte: Prisma.sql`WITH matching_resources AS (${Prisma.join(matches, ' UNION ALL ')})`,
    where: Prisma.sql`(
      u.name ILIKE ${keyword} OR u."studentNumber" ILIKE ${keyword} OR u."loginId" ILIKE ${keyword}
      OR left(l."resourceId", 8) ILIKE ${keyword}
      ${actions.length ? Prisma.sql`OR l.action IN (${Prisma.join(actions)})` : Prisma.empty}
      OR EXISTS (
        SELECT 1 FROM matching_resources m WHERE ${Prisma.join([...primaryTest, ...detailTests], ' OR ')}
      )
    )`,
  };
}

export async function adminAudit(
  actor: Actor,
  search: { category?: string; q?: string; page?: string },
  pageSize = 20,
) {
  requireRole(actor, 'ADMIN', 'PLATFORM_OPERATOR');
  const category: AuditCategory = Object.hasOwn(auditCategories, search.category ?? '')
    ? (search.category as AuditCategory)
    : 'ALL';
  const q = (search.q ?? '').trim().slice(0, 100);
  const page = Math.min(100000, Math.max(0, Math.trunc(Number(search.page) || 0)));
  const categoryCondition =
    category === 'ALL'
      ? Prisma.sql`TRUE`
      : category === 'SYSTEM'
        ? Prisma.sql`l.action NOT IN (${Prisma.join(
            definitions.filter(([, def]) => def.category !== 'SYSTEM').map(([key]) => key),
          )})`
        : Prisma.sql`l.action IN (${Prisma.join(definitions.filter(([, def]) => def.category === category).map(([key]) => key))})`;
  const keyword = q ? keywordConditions(q) : null;
  const cte = keyword?.cte ?? Prisma.empty;
  const where = Prisma.sql`WHERE ${categoryCondition} AND ${keyword?.where ?? Prisma.sql`TRUE`}`;
  const [events, counts] = await Promise.all([
    prisma.$queryRaw<AuditEvent[]>`
      ${cte} ${sourceColumns} ${where}
      ORDER BY l."createdAt" DESC, l.id DESC LIMIT ${pageSize} OFFSET ${page * pageSize}
    `,
    prisma.$queryRaw<{ total: bigint }[]>`
      ${cte} SELECT count(*) AS total FROM "AuditLog" l
      JOIN "User" u ON u.id = l."actorId" ${where}
    `,
  ]);
  const names = await readNames(events);
  return {
    items: events.map((event) => presentAudit(event, names)),
    category,
    q,
    page,
    total: Number(counts[0].total),
  };
}

export async function recentTeachingAudit(actor: Actor) {
  requireRole(actor, 'TEACHER', 'TEACHING_ASSISTANT');
  const actions = definitions
    .filter(([, def]) => ['TEACHING', 'ORGANIZATION'].includes(def.category))
    .map(([action]) => action);
  const events = await prisma.$queryRaw<AuditEvent[]>`
    ${sourceColumns} WHERE l."actorId" = ${actor.id}
    AND l.action IN (${Prisma.join([...actions, 'ACCOUNT_PASSWORD_RESET', 'ACCOUNTS_PASSWORD_RESET'])})
    ORDER BY l."createdAt" DESC, l.id DESC LIMIT 6
  `;
  const names = await readNames(events, actor.schoolId);
  return events.map((event) => presentAudit(event, names));
}
