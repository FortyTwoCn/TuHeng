import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { OrganizationCommand, PeopleStatusFilter, organizationBatchLimit } from '@tuheng/contracts';
import {
  requireAccountActivationChange,
  rosterIssuesByRow,
  uniqueRosterTeacherMatches,
} from '@tuheng/domain';
import {
  auditActions,
  auditNameKey,
  presentAudit,
} from '../../packages/infrastructure/src/audit-presentation';

it('validates organization batch and status contracts at the input boundary', () => {
  const data = {
    operation: 'batch-set-account-active',
    schoolId: 'school',
    active: false,
    proof: 'proof',
  };
  expect(OrganizationCommand.safeParse({ ...data, accountIds: [] }).success).toBe(false);
  expect(
    OrganizationCommand.safeParse({
      ...data,
      accountIds: Array(organizationBatchLimit + 1).fill('a'),
    }).success,
  ).toBe(false);
  expect(
    OrganizationCommand.safeParse({ ...data, accountIds: Array(organizationBatchLimit).fill('a') })
      .success,
  ).toBe(true);
  expect(OrganizationCommand.safeParse({ ...data, proof: '', accountIds: ['a'] }).success).toBe(
    false,
  );
  expect(PeopleStatusFilter.safeParse('NOT_A_STATUS').success).toBe(false);
});

it('checks remaining active administrators across the entire selection', () => {
  const admins = ['a', 'b'].map((id) => ({ id, kind: 'SCHOOL_ADMIN', active: true }));
  expect(() => requireAccountActivationChange('a', admins, false, 3)).toThrow(
    'CANNOT_DISABLE_SELF',
  );
  expect(() => requireAccountActivationChange('root', admins, false, 2)).toThrow(
    'LAST_ACTIVE_SCHOOL_ADMIN',
  );
  expect(() => requireAccountActivationChange('root', [admins[0]], false, 2)).not.toThrow();
  expect(() => requireAccountActivationChange('root', admins, true, 0)).not.toThrow();
});

it('groups preview issues by source row and only proposes unique exact teacher matches', () => {
  const issues = [
    { row: 3, column: '学号', reason: '学号应使用文本' },
    { row: 6, column: '班级', reason: '班级未映射' },
    { row: 3, column: '姓名', reason: '姓名漏填' },
  ];
  expect([...rosterIssuesByRow(issues)]).toEqual([
    [3, [issues[0], issues[2]]],
    [6, [issues[1]]],
  ]);
  expect(
    uniqueRosterTeacherMatches(
      ['张老师', '张老师', '同名教师', '待新建'],
      [
        { id: 'a', name: '张老师' },
        { id: 'b', name: '同名教师' },
        { id: 'c', name: '同名教师' },
      ],
    ),
  ).toEqual([{ group: '张老师', teacherId: 'a' }]);
});

const dynamicActions = {
  'input.purpose': ['BIND_EMAIL', 'CHANGE_EMAIL'],
  'AI_${input.operation.toUpperCase()}_VERSION_CREATED': [
    'AI_PROVIDER_VERSION_CREATED',
    'AI_MODEL_VERSION_CREATED',
    'AI_BINDING_VERSION_CREATED',
  ],
  'SMTP_${action}': ['SMTP_VERIFY', 'SMTP_TEST', 'SMTP_ENABLE', 'SMTP_DISABLE', 'SMTP_REVOKE_KEY'],
} as const;

function actionsWrittenIn(source: ts.SourceFile) {
  const found: string[] = [];
  function collect(expression?: ts.Expression) {
    if (!expression) return;
    if (ts.isStringLiteral(expression)) found.push(expression.text);
    else if (ts.isConditionalExpression(expression)) {
      collect(expression.whenTrue);
      collect(expression.whenFalse);
    } else {
      const name = expression.getText(source).replace(/^`|`$/g, '');
      if (name in dynamicActions)
        found.push(...dynamicActions[name as keyof typeof dynamicActions]);
      else if (name === "'SMTP_' + action") found.push(...dynamicActions['SMTP_${action}']);
      else if (name !== 'action') throw Error('Unhandled audit action expression: ' + name);
    }
  }
  function property(node: ts.Expression | undefined, key: string) {
    if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
    const assignment = node.properties.find(
      (item): item is ts.PropertyAssignment =>
        ts.isPropertyAssignment(item) && item.name.getText(source) === key,
    );
    return assignment?.initializer;
  }
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(source);
      const args = node.arguments;
      if (name === 'audit' || name === 'domain.audit' || name === 'catalogWrite') collect(args[2]);
      if (name === 'recordChange' && source.fileName.endsWith('class-memberships.ts'))
        collect(args[3]);
      if (name.endsWith('.auditLog.create')) collect(property(property(args[0], 'data'), 'action'));
      if (name.endsWith('.create') && ts.isStringLiteral(args[0]) && args[0].text === 'auditLog')
        collect(property(args[1], 'action'));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

it('covers all audit actions written by the application and operations scripts', () => {
  const written = new Set<string>();
  for (const root of ['apps', 'packages', 'scripts']) {
    for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (
        !/\.tsx?$/.test(path) ||
        /(^|[\\/])(\.next|node_modules|geometry-eval)([\\/]|$)/.test(path)
      )
        continue;
      const file = join(root, path);
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      for (const action of actionsWrittenIn(source)) written.add(action);
    }
  }
  expect([...written].sort()).toEqual(Object.keys(auditActions).sort());
  for (const { label } of Object.values(auditActions)) expect(label).toMatch(/[\u4e00-\u9fff]/);
});

it('renders readable audit summaries while keeping arbitrary historical details private', () => {
  const event = {
    id: 'audit-1',
    action: 'CLASS_MEMBER_JOINED',
    resourceId: 'abcdefgh-class',
    details: {
      studentId: 'u1',
      token: 'DO_NOT_SHOW',
      password: 'DO_NOT_SHOW',
      rawResponse: 'DO_NOT_SHOW',
    },
    createdAt: new Date(),
    actorName: '张老师',
    actorKind: 'TEACHER',
    actorRoles: ['TEACHER'],
  };
  const names = new Map([
    [auditNameKey('account', 'u1'), '李明（20240101）'],
    [auditNameKey('class', event.resourceId), '机械2401班'],
  ]);
  const result = presentAudit(event, names);
  expect(result).toMatchObject({
    actorRole: '教师',
    resourceRef: 'abcdefgh',
    label: '学生加入班级',
    summary: '张老师 · 将 李明（20240101） 加入 「机械2401班」',
  });
  expect(JSON.stringify(result)).not.toMatch(/DO_NOT_SHOW|CLASS_MEMBER_JOINED/);
  expect(presentAudit({ ...event, action: 'UNKNOWN_LEGACY_EVENT' }, names).label).toBe('其他操作');
  expect(
    presentAudit(
      { ...event, action: 'ACCOUNTS_PASSWORD_RESET', details: { count: 12, kind: 'STUDENT' } },
      names,
    ).summary,
  ).toBe('张老师 · 批量重置了 12 位学生的临时密码');
});
