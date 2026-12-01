import { hash } from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import { accountRoles, type Actor } from '@tuheng/domain';
import { temporaryPassword } from './identity-security';
import { encryptSecret } from './secret-store';
export async function nextLoginId(tx: Prisma.TransactionClient, prefix: 'S' | 'T') {
  const pattern = '^' + prefix + '[0-9]+$';
  const maxima = await tx.$queryRaw<
    { value: number }[]
  >`SELECT COALESCE(MAX(substring(identifier from 2)::integer),0)::integer AS value FROM (
    SELECT "loginId" AS identifier FROM "User" WHERE "loginId" ~ ${pattern}
    UNION ALL SELECT code FROM "School" WHERE code ~ ${pattern}
  ) existing`;
  const baseline = maxima[0].value;
  const rows = await tx.$queryRaw<
    { value: number }[]
  >`INSERT INTO "IdentitySequence" (id,value) VALUES (${prefix},${baseline + 1}) ON CONFLICT (id) DO UPDATE SET value=GREATEST("IdentitySequence".value,${baseline})+1 RETURNING value`;
  return prefix + String(rows[0].value).padStart(6, '0');
}
type BatchSource = 'ACCOUNT_CREATED' | 'PASSWORD_RESET' | 'ROSTER_IMPORT' | 'CLASS_PASTE';
export async function createDeliveryBatch(
  tx: Prisma.TransactionClient,
  actor: Actor,
  schoolId: string,
  source: BatchSource = 'ACCOUNT_CREATED',
  rosterImportId?: string,
) {
  return tx.credentialDeliveryBatch.create({
    data: {
      creatorId: actor.id,
      schoolId,
      source,
      rosterImportId,
      expiresAt: new Date(Date.now() + 86400000),
    },
  });
}
export async function createAccountInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    name: string;
    kind: 'SCHOOL_ADMIN' | 'TEACHER' | 'STUDENT';
    schoolId: string;
    studentNumber?: string;
    loginId?: string;
  },
  batchId: string,
) {
  const password = temporaryPassword();
  const secret = encryptSecret(password, 'TEMPORARY_PASSWORD');
  const user = await tx.user.create({
    data: {
      name: input.name,
      kind: input.kind,
      realm: input.kind === 'STUDENT' ? 'STUDENT' : 'STAFF',
      schoolId: input.schoolId,
      studentNumber: input.studentNumber,
      loginId: input.loginId ?? (input.kind === 'TEACHER' ? await nextLoginId(tx, 'T') : null),
      email: '',
      roles: accountRoles(input.kind),
      passwordHash: await hash(password, 12),
      mustChangePassword: true,
      credentialVersion: 1,
      passwordExpiresAt: new Date(Date.now() + 7 * 86400000),
    },
  });
  const expiresAt = new Date(Date.now() + 86400000);
  await tx.secretRecord.create({ data: { ...secret, expiresAt } });
  await tx.credentialDeliveryItem.create({
    data: { batchId, accountId: user.id, credentialVersion: 1, secretId: secret.id, expiresAt },
  });
  return user;
}
