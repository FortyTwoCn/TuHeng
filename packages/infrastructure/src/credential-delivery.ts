import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import { prisma } from '@tuheng/database';
import { ensure, requireIdentityManager, requireSchoolScope, type Actor } from '@tuheng/domain';
import {
  AccountKind,
  credentialCardLimit,
  type CredentialCard,
  type DeliveryKind,
} from '@tuheng/contracts';
import { deliveryItems } from './credential-queries';
import { lockOrganization } from './teaching-catalog';
export { listCredentialDeliveries } from './credential-queries';
import { requireRecentAuthentication, requireCurrentReauthentication } from './identity-security';
import { securityDigest } from './security-throttle';
import { readSecret } from './secret-store';
import { requireManagedAccount } from './organization';
export async function requireCredentialBatch(actor: Actor, batchId: string) {
  const batch = await prisma.credentialDeliveryBatch.findUnique({ where: { id: batchId } });
  ensure(batch?.schoolId && batch.expiresAt > new Date(), 'CREDENTIAL_DELIVERY_EXPIRED', 410);
  requireSchoolScope(actor, batch.schoolId);
  ensure(
    actor.kind !== 'STUDENT' && (actor.kind !== 'TEACHER' || batch.creatorId === actor.id),
    'FORBIDDEN',
    403,
  );
  return batch;
}
export async function prepareCredentialDownload(
  actor: Actor,
  batchId: string,
  kind: DeliveryKind,
  proof: string,
) {
  const batch = await requireCredentialBatch(actor, batchId);
  const authorization = await requireRecentAuthentication(actor, proof);
  requireIdentityManager(actor, batch.schoolId!, kind);
  const token = randomBytes(32).toString('base64url');
  const issuedAt = Date.now();
  const expiresAt = new Date(Math.min(issuedAt + 120000, authorization.expiresAt.getTime()));
  await prisma.credentialDownload.create({
    data: {
      id: securityDigest(token),
      batchId,
      actorId: actor.id,
      kind,
      reauthenticationId: authorization.id,
      expiresAt,
    },
  });
  return { token, expiresInSeconds: Math.ceil((expiresAt.getTime() - issuedAt) / 1000) };
}
export type SchoolCredentialCard = {
  school: string;
  name: string;
  loginId: string;
  password: string;
  expiresAt: string;
};
type CredentialFile = { bytes: Buffer; filename: string };
export function downloadCredentials(actor: Actor, token: string): Promise<CredentialFile>;
export function downloadCredentials(
  actor: Actor,
  token: string,
  format: 'card',
): Promise<SchoolCredentialCard>;
export function downloadCredentials(
  actor: Actor,
  token: string,
  format: 'cards',
): Promise<CredentialCard[]>;
export async function downloadCredentials(
  actor: Actor,
  token: string,
  format: 'xlsx' | 'card' | 'cards' = 'xlsx',
): Promise<CredentialFile | SchoolCredentialCard | CredentialCard[]> {
  const ticket = await prisma.$transaction(async (tx) => {
    const id = securityDigest(token);
    await tx.$queryRaw`SELECT id FROM "CredentialDownload" WHERE id = ${id} FOR UPDATE`;
    const row = await tx.credentialDownload.findUnique({ where: { id } });
    ensure(
      row && row.actorId === actor.id && !row.consumedAt && row.expiresAt > new Date(),
      'DOWNLOAD_EXPIRED',
      410,
    );
    await tx.credentialDownload.update({ where: { id }, data: { consumedAt: new Date() } });
    return row;
  });
  ensure(format !== 'card' || ticket.kind === 'SCHOOL_ADMIN', 'CARD_KIND_FORBIDDEN', 403);
  const batch = await requireCredentialBatch(actor, ticket.batchId);
  requireIdentityManager(actor, batch.schoolId!, AccountKind.parse(ticket.kind));
  const { cards, code } = await prisma.$transaction(
    async (tx) => {
      await lockOrganization(tx, actor, batch.schoolId!, { allowDisabledSchool: true });
      await requireCurrentReauthentication(actor, ticket.reauthenticationId, tx);
      const current = await tx.credentialDeliveryBatch.findUniqueOrThrow({
        where: { id: batch.id },
        include: { items: true },
      });
      ensure(current.expiresAt > new Date(), 'CREDENTIAL_DELIVERY_EXPIRED', 410);
      const school = await tx.school.findUniqueOrThrow({ where: { id: batch.schoolId! } });
      const items = (await deliveryItems(actor, [current], tx, false)).get(batch.id)!;
      ensure(
        format !== 'cards' || items.filter((i) => i.available).length <= credentialCardLimit,
        'CARD_BATCH_TOO_LARGE',
        409,
      );
      const permitted = items.filter((i) => i.account.kind === ticket.kind);
      const ready = permitted.filter((i) => i.available);
      const available = format === 'card' ? ready.slice(0, 1) : ready;
      const accountIds = available.map((i) => i.account.id);
      ensure(available.length, 'NO_AVAILABLE_INITIAL_CREDENTIALS', 410);
      const classFilter = {
        schoolId: school.id,
        ...(actor.kind === 'TEACHER' ? { grants: { some: { userId: actor.id } } } : {}),
      };
      const classes = await tx.teachingClass.findMany({
        where: {
          ...classFilter,
          OR: [
            { enrollments: { some: { userId: { in: accountIds } } } },
            { grants: { some: { userId: { in: accountIds } } } },
          ],
        },
        select: {
          name: true,
          enrollments: { where: { userId: { in: accountIds } }, select: { userId: true } },
          grants: { where: { userId: { in: accountIds } }, select: { userId: true } },
        },
      });
      const classesByAccount = new Map<string, string[]>();
      for (const cls of classes)
        for (const { userId } of [...cls.enrollments, ...cls.grants]) {
          const list = classesByAccount.get(userId) ?? [];
          list.push(cls.name);
          classesByAccount.set(userId, list);
        }
      const cards: CredentialCard[] = [];
      for (const { account, item } of available) {
        await requireManagedAccount(actor, account.id, tx, school.id);
        cards.push({
          school: school.name,
          kind: ticket.kind as DeliveryKind,
          name: account.name,
          loginId: (account.studentNumber ?? account.loginId)!,
          password: await readSecret(item.secretId, 'TEMPORARY_PASSWORD', tx),
          classes: classesByAccount.get(account.id) ?? [],
          expiresAt: account.passwordExpiresAt!.toISOString(),
        });
      }
      await tx.credentialDeliveryItem.updateMany({
        where: { id: { in: available.map((i) => i.item.id) }, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'INITIAL_CREDENTIALS_DOWNLOADED',
          resourceId: batch.id,
          details: {
            kind: ticket.kind,
            format,
            available: cards.length,
            unavailable: permitted.length - ready.length,
          },
        },
      });
      return { cards, code: school.code };
    },
    { timeout: 60000 },
  );
  if (format === 'cards') return cards;
  if (format === 'card') {
    const { school, name, loginId, password, expiresAt } = cards[0];
    return { school, name, loginId, password, expiresAt };
  }
  const rows = cards.map((c) =>
    c.kind === 'STUDENT'
      ? [
          c.school,
          code,
          c.classes.join('、'),
          c.loginId,
          c.name,
          c.password,
          c.expiresAt,
          '首次登录必须改密；邮箱可选绑定',
        ]
      : [c.school, c.name, c.loginId, c.password, c.expiresAt, '首次登录必须改密并验证邮箱'],
  );
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('初始凭据');
  const headers =
    ticket.kind === 'STUDENT'
      ? ['学校', '学校编号', '班级', '学号', '学生姓名', '临时密码', '密码有效期', '首次设置说明']
      : ['学校', '姓名', '登录 ID', '临时密码', '密码有效期', '首次设置说明'];
  sheet.addRow(['含敏感初始凭据，请安全交付。服务器过期无法撤回已下载的本地副本。']);
  sheet.addRow(headers);
  rows.forEach((r) => sheet.addRow(r));
  sheet.columns.forEach((c) => {
    c.width = 24;
    c.numFmt = '@';
  });
  return {
    bytes: Buffer.from(await workbook.xlsx.writeBuffer()),
    filename:
      ticket.kind === 'STUDENT'
        ? 'student-initial-credentials.xlsx'
        : ticket.kind === 'TEACHER'
          ? 'teacher-initial-credentials.xlsx'
          : 'school-administrator-credentials.xlsx',
  };
}
