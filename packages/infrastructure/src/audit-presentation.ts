export const auditCategories = {
  ALL: '全部',
  IDENTITY: '账号与凭据',
  ORGANIZATION: '教学组织',
  TEACHING: '作业与批改',
  SYSTEM: '系统与 AI',
} as const;
export type AuditCategory = keyof typeof auditCategories;
type Category = Exclude<AuditCategory, 'ALL'>;
export type AuditResource =
  | 'account'
  | 'school'
  | 'course'
  | 'offering'
  | 'class'
  | 'credential'
  | 'import'
  | 'assignment'
  | 'question'
  | 'questionVersion'
  | 'chapter'
  | 'knowledge'
  | 'attempt'
  | 'decision'
  | 'appeal'
  | 'announcement'
  | 'selfTest'
  | 'run'
  | 'provider'
  | 'model'
  | 'binding'
  | 'smtp';

type Definition = { category: Category; label: string; resource?: AuditResource };
const identity = (label: string, resource: AuditResource = 'account'): Definition => ({
  category: 'IDENTITY',
  label,
  resource,
});
const organization = (label: string, resource: AuditResource): Definition => ({
  category: 'ORGANIZATION',
  label,
  resource,
});
const teaching = (label: string, resource?: AuditResource): Definition => ({
  category: 'TEACHING',
  label,
  resource,
});
const system = (label: string, resource?: AuditResource): Definition => ({
  category: 'SYSTEM',
  label,
  resource,
});

export const auditActions = {
  SCHOOL_CREATED: organization('新建学校', 'school'),
  SCHOOL_RENAMED: organization('学校改名', 'school'),
  SCHOOL_ENABLED: organization('启用学校', 'school'),
  SCHOOL_DISABLED: organization('停用学校', 'school'),
  SCHOOL_ADMIN_CREATED: identity('新建学校管理员'),
  TEACHER_CREATED: identity('新建教师'),
  ACCOUNT_UPDATED: identity('更新账号'),
  ACCOUNT_PASSWORD_RESET: identity('重置临时密码'),
  ACCOUNTS_PASSWORD_RESET: identity('批量重置临时密码', 'credential'),
  ACCOUNTS_ENABLED: identity('批量启用账号', 'school'),
  ACCOUNTS_DISABLED: identity('批量停用账号', 'school'),
  PASSWORD_CHANGED: identity('修改密码'),
  PASSWORD_RECOVERED: identity('找回密码'),
  BIND_EMAIL: identity('绑定邮箱'),
  CHANGE_EMAIL: identity('更换邮箱'),
  SECURITY_NOTICE_FAILED: identity('安全通知发送失败'),
  ROOT_INSTALLED: identity('初始化站点管理员'),
  ROOT_CLI_RECOVERY: identity('恢复站点管理员账号'),
  ROOT_CLI_MAILBOX_RECOVERY: identity('恢复站点管理员邮箱'),
  INITIAL_CREDENTIALS_DOWNLOADED: identity('领取初始凭据', 'credential'),
  AVATAR_REPLACED: teaching('更新头像'),
  AVATAR_REMOVED: teaching('移除头像'),
  NOTIFICATION_PREFERENCES_UPDATED: identity('更新通知偏好'),
  COURSE_CREATED: organization('新建课程', 'course'),
  COURSE_UPDATED: organization('更新课程', 'course'),
  OFFERING_CREATED: organization('新建开课学期', 'offering'),
  OFFERING_UPDATED: organization('更新开课学期', 'offering'),
  CLASS_CREATED: organization('新建教学班', 'class'),
  CLASS_UPDATED: organization('更新教学班', 'class'),
  CLASS_MEMBER_JOINED: organization('学生加入班级', 'class'),
  CLASS_MEMBER_LEFT: organization('学生移出班级', 'class'),
  CLASS_MEMBERS_JOINED: organization('批量加入班级', 'class'),
  CLASS_MEMBERS_REMOVED: organization('批量移出班级', 'class'),
  CLASS_MEMBERS_TRANSFERRED: organization('批量转班', 'class'),
  CLASS_MEMBERS_PASTED: organization('粘贴名单入班', 'class'),
  STUDENT_TRANSFERRED: organization('学生转班', 'account'),
  STUDENT_MEMBERSHIP_UPSERTED: organization('录入学生', 'account'),
  CLASS_ROSTER_EXPORTED: organization('导出班级花名册', 'class'),
  PEOPLE_EXPORTED: organization('导出人员名单', 'school'),
  ROSTER_IMPORT_COMPLETED: organization('完成名单导入', 'import'),
  ROSTER_ISSUES_EXPORTED: organization('导出导入异常行', 'import'),
  CLASS_EXPORTED: teaching('导出班级成绩', 'class'),
  QUESTION_VERSION_CREATED: teaching('保存题目版本', 'questionVersion'),
  QUESTION_CHAPTER_CREATED: teaching('新建题库章节', 'chapter'),
  QUESTION_KNOWLEDGE_CREATED: teaching('新建题库知识点', 'knowledge'),
  QUESTION_DISABLED: teaching('停用题目', 'question'),
  ASSIGNMENT_CREATED: teaching('创建作业草稿', 'assignment'),
  ASSIGNMENT_PUBLISHED: teaching('发布作业', 'assignment'),
  ASSIGNMENT_AUDIENCE_FROZEN: teaching('冻结作业名单', 'assignment'),
  ASSIGNMENT_AUDIENCE_REVISED: teaching('调整作业名单', 'assignment'),
  LEGACY_AUDIENCE_INFERRED: teaching('补录历史作业名单', 'assignment'),
  ANSWER_SUBMITTED: teaching('提交作答', 'attempt'),
  GRADE_REVIEWED: teaching('复核作答', 'decision'),
  GRADE_PUBLISHED: teaching('发布正式成绩', 'decision'),
  APPEAL_CREATED: teaching('提交成绩申诉', 'appeal'),
  APPEAL_RESOLVED: teaching('处理成绩申诉', 'appeal'),
  SELFTEST_CREATED: teaching('创建自测题集', 'selfTest'),
  ERRORS_ARCHIVED: teaching('归档错题'),
  ASSET_UPLOADED: teaching('上传资料'),
  ASSET_TRANSFORMED: teaching('处理图片资料'),
  ANNOUNCEMENT_DRAFT_SAVED: organization('保存公告草稿', 'announcement'),
  ANNOUNCEMENT_PUBLISHED: organization('发布公告', 'announcement'),
  RUN_RETRIED: teaching('重试批改任务', 'run'),
  RUN_NEW_CONFIGURATION: teaching('按新配置重跑批改', 'run'),
  AI_PROVIDER_VERSION_CREATED: system('保存 AI 供应商版本', 'provider'),
  AI_MODEL_VERSION_CREATED: system('保存 AI 模型版本', 'model'),
  AI_BINDING_VERSION_CREATED: system('保存 AI 任务规则版本', 'binding'),
  AI_KEY_REVOKED: system('撤销 AI 密钥', 'provider'),
  AI_MODEL_TEST: system('测试 AI 模型', 'model'),
  LEGACY_AI_IMPORTED: system('迁移旧版 AI 配置'),
  SITE_SETTINGS_UPDATED: system('更新网站设置'),
  SMTP_VERSION_CREATED: system('保存邮件服务版本', 'smtp'),
  SMTP_VERIFY: system('验证邮件连接', 'smtp'),
  SMTP_TEST: system('发送测试邮件', 'smtp'),
  SMTP_ENABLE: system('启用邮件版本', 'smtp'),
  SMTP_DISABLE: system('停用邮件版本', 'smtp'),
  SMTP_REVOKE_KEY: system('撤销邮件授权码', 'smtp'),
} satisfies Record<string, Definition>;

export const auditDetailReferences = {
  schoolId: 'school',
  studentId: 'account',
  accountId: 'account',
  teacherId: 'account',
  fromTeacherId: 'account',
  removeTeacherId: 'account',
  classId: 'class',
  targetClassId: 'class',
  offeringId: 'offering',
  chapterId: 'chapter',
  modelId: 'model',
} as const;
export const auditDetailLists = {
  accountIds: 'account',
  studentIds: 'account',
  classIds: 'class',
} as const;

const other = system('其他操作');
export function auditDefinition(action: string): Definition {
  return Object.hasOwn(auditActions, action)
    ? auditActions[action as keyof typeof auditActions]
    : other;
}

const roleLabels = {
  SITE_ADMIN: '站点管理员',
  SCHOOL_ADMIN: '学校管理员',
  TEACHER: '教师',
  STUDENT: '学生',
  PLATFORM_OPERATOR: '平台运维',
  TEACHING_ASSISTANT: '助教',
} as const;
function roleLabel(kind: unknown, roles: string[] = []) {
  return Object.hasOwn(roleLabels, String(kind))
    ? roleLabels[kind as keyof typeof roleLabels]
    : roles.includes('PLATFORM_OPERATOR')
      ? '平台运维'
      : roles.includes('TEACHING_ASSISTANT')
        ? '助教'
        : '用户';
}
export type AuditEvent = {
  id: string;
  action: string;
  resourceId: string;
  details: unknown;
  createdAt: Date;
  actorName: string;
  actorKind: string | null;
  actorRoles: string[];
};
function detailsOf(event: AuditEvent) {
  return event.details && typeof event.details === 'object' && !Array.isArray(event.details)
    ? (event.details as Record<string, unknown>)
    : {};
}
export function auditReference(kind: AuditResource, value: unknown) {
  if (typeof value === 'string' && /^[\w-]{1,200}$/.test(value)) return { kind, id: value };
}
export function auditReferences(event: AuditEvent) {
  const detail = detailsOf(event);
  const { resource } = auditDefinition(event.action);
  const direct = resource ? [auditReference(resource, event.resourceId)] : [];
  return [
    ...direct,
    ...Object.entries(auditDetailReferences).map(([key, kind]) =>
      auditReference(kind, detail[key]),
    ),
    auditReference('class', Array.isArray(detail.classIds) ? detail.classIds[0] : undefined),
  ].filter((value) => value !== undefined);
}
export const auditNameKey = (kind: AuditResource, id: string) => kind + ':' + id;

function size(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
function withCount(count: unknown, unit: string) {
  const parsed = size(count);
  return parsed === undefined ? '' : '，共 ' + parsed + ' ' + unit;
}
function objectName(value: string, fallback: string) {
  return value ? '「' + value + '」' : fallback;
}

export function presentAudit(event: AuditEvent, names: ReadonlyMap<string, string>) {
  const definition = auditDefinition(event.action);
  const detail = detailsOf(event);
  const name = (kind: AuditResource, value: unknown) => {
    const ref = auditReference(kind, value);
    return ref ? (names.get(auditNameKey(ref.kind, ref.id)) ?? '') : '';
  };
  const main = definition.resource ? name(definition.resource, event.resourceId) : '';
  const cls = objectName(
    definition.resource === 'class' ? main : name('class', detail.classId),
    '该班级',
  );
  const target = objectName(name('class', detail.targetClassId), '目标班级');
  const student = name('account', detail.studentId) || '一位学生';
  let label = definition.label;
  let summary = main ? label + ' ' + objectName(main, '') : label;
  switch (event.action) {
    case 'CLASS_MEMBER_JOINED':
      summary = '将 ' + student + ' 加入 ' + cls;
      break;
    case 'CLASS_MEMBER_LEFT':
      summary = '将 ' + student + ' 移出 ' + cls;
      break;
    case 'CLASS_MEMBERS_JOINED':
    case 'CLASS_MEMBERS_REMOVED':
    case 'CLASS_MEMBERS_PASTED':
      summary = label + ' ' + cls + withCount(detail.count ?? detail.joined, '位学生');
      break;
    case 'CLASS_MEMBERS_TRANSFERRED':
      summary = '从 ' + cls + ' 转入 ' + target + withCount(detail.count, '位学生');
      break;
    case 'STUDENT_TRANSFERRED':
      summary = '将 ' + (main || '学生') + ' 从 ' + cls + ' 转入 ' + target;
      break;
    case 'STUDENT_MEMBERSHIP_UPSERTED': {
      const className = name(
        'class',
        Array.isArray(detail.classIds) ? detail.classIds[0] : undefined,
      );
      label = detail.created === true ? '新建学生' : '录入学生';
      summary = label + (main ? ' ' + main : '') + (className ? '，加入「' + className + '」' : '');
      break;
    }
    case 'CLASS_UPDATED': {
      const nextTeacher = name('account', detail.teacherId);
      const previousTeacher = name('account', detail.fromTeacherId);
      const removedTeacher = name('account', detail.removeTeacherId);
      if (previousTeacher && nextTeacher) {
        label = '交接教学班';
        summary = '将 ' + cls + ' 从 ' + previousTeacher + ' 交接给 ' + nextTeacher;
      } else if (removedTeacher) {
        label = '移除授课教师';
        summary = '解除 ' + removedTeacher + ' 在 ' + cls + ' 的授课关系';
      } else if (nextTeacher) {
        label = '新增联合授课教师';
        summary = '将 ' + nextTeacher + ' 加为 ' + cls + ' 的授课教师';
      } else if (typeof detail.archived === 'boolean') {
        label = detail.archived ? '归档教学班' : '恢复教学班';
        summary = label + ' ' + cls;
      }
      break;
    }
    case 'ACCOUNTS_PASSWORD_RESET': {
      const count = size(detail.count);
      summary =
        count === undefined ? label : `批量重置了 ${count} 位${roleLabel(detail.kind)}的临时密码`;
      if (detail.classId) summary += ' · ' + cls;
      else if (main) summary += ' · ' + main;
      break;
    }
    case 'ACCOUNTS_ENABLED':
    case 'ACCOUNTS_DISABLED':
      summary += withCount(detail.count, '位账号');
      break;
    case 'INITIAL_CREDENTIALS_DOWNLOADED': {
      const format =
        detail.format === 'cards' || detail.format === 'card' ? '查看交付卡' : '下载 Excel';
      summary += ' · ' + format + withCount(detail.available, '位' + roleLabel(detail.kind));
      break;
    }
    case 'SCHOOL_CREATED': {
      const admin = name('account', detail.accountId);
      if (admin) summary += '，创建管理员 ' + admin;
      break;
    }
    case 'CLASS_ROSTER_EXPORTED':
    case 'PEOPLE_EXPORTED':
      summary += withCount(detail.count, '人');
      break;
    case 'ROSTER_IMPORT_COMPLETED':
    case 'ROSTER_ISSUES_EXPORTED': {
      const offering = name('offering', detail.offeringId);
      if (!main && offering) summary += ' ' + objectName(offering, '');
      summary += withCount(detail.rows ?? detail.count, '行');
      break;
    }
    case 'ASSIGNMENT_AUDIENCE_FROZEN':
    case 'LEGACY_AUDIENCE_INFERRED':
    case 'ANNOUNCEMENT_PUBLISHED':
      summary += withCount(detail.count ?? detail.recipientCount, '位接收人');
      break;
    case 'ASSIGNMENT_AUDIENCE_REVISED':
      summary +=
        '，新增 ' +
        (Array.isArray(detail.added) ? detail.added.length : 0) +
        ' 人、移除 ' +
        (Array.isArray(detail.removed) ? detail.removed.length : 0) +
        ' 人';
      break;
    case 'LEGACY_AI_IMPORTED': {
      const model = name('model', detail.modelId);
      if (model) summary += ' ' + objectName(model, '');
      break;
    }
  }
  const actorRole = roleLabel(event.actorKind, event.actorRoles);
  const actorName = event.actorName || actorRole;
  return {
    id: event.id,
    time: event.createdAt,
    category: definition.category,
    label,
    actorName,
    actorRole,
    summary: actorName + ' · ' + summary,
    resourceRef: /^[\w-]{1,200}$/.test(event.resourceId) ? event.resourceId.slice(0, 8) : '',
  };
}
