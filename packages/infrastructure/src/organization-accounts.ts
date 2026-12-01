import { hash } from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import { AccountKind } from '@tuheng/contracts';
import { prisma } from '@tuheng/database';
import {
  ensure,
  requireAccountActivationChange,
  requireIdentityManager,
  requireSchoolScope,
  type Actor,
} from '@tuheng/domain';
import { requireClassMembers } from './class-memberships';
import {
  invalidateCredentials,
  requireCurrentReauthentication,
  requireRecentAuthentication,
  temporaryPassword,
} from './identity-security';
import {
  organizationBatchIds,
  requireActiveSchool,
  requireManagedClass,
} from './organization-access';
import { createDeliveryBatch } from './organization-provisioning';
import { encryptSecret } from './secret-store';
import { lockOrganization } from './teaching-catalog';

type Tx = Prisma.TransactionClient;
type AccountSelection = { schoolId: string; accountIds: string[] };

function requireAccountAdministrator(actor: Actor, schoolId: string) {
  requireSchoolScope(actor, schoolId);
  ensure(actor.kind === 'SITE_ADMIN' || actor.kind === 'SCHOOL_ADMIN', 'IDENTITY_FORBIDDEN', 403);
}

async function selectedAccounts(tx: Tx, actor: Actor, schoolId: string, ids: string[]) {
  const accounts = await tx.user.findMany({
    where: { schoolId, id: { in: ids } },
    select: { id: true, kind: true, active: true },
  });
  ensure(accounts.length === ids.length, 'BATCH_ACCOUNTS_INVALID', 403);
  for (const account of accounts) {
    ensure(account.id !== actor.id, 'ACCOUNT_FORBIDDEN', 403);
    requireIdentityManager(actor, schoolId, AccountKind.parse(account.kind));
  }
  return accounts;
}

export async function preparePasswordReset(id: string) {
  const password = temporaryPassword();
  return {
    id,
    passwordHash: await hash(password, 12),
    secret: encryptSecret(password, 'TEMPORARY_PASSWORD'),
  };
}

export async function writePasswordReset(
  tx: Tx,
  reset: Awaited<ReturnType<typeof preparePasswordReset>>,
  batch: { id: string; expiresAt: Date },
) {
  await invalidateCredentials(tx, reset.id);
  const account = await tx.user.update({
    where: { id: reset.id },
    data: {
      passwordHash: reset.passwordHash,
      credentialVersion: { increment: 1 },
      tokenVersion: { increment: 1 },
      mustChangePassword: true,
      passwordExpiresAt: new Date(Date.now() + 7 * 86400000),
    },
    select: { credentialVersion: true },
  });
  await tx.secretRecord.create({ data: { ...reset.secret, expiresAt: batch.expiresAt } });
  await tx.credentialDeliveryItem.create({
    data: {
      batchId: batch.id,
      accountId: reset.id,
      credentialVersion: account.credentialVersion,
      secretId: reset.secret.id,
      expiresAt: batch.expiresAt,
    },
  });
}

async function requireResetTargets(
  tx: Tx,
  actor: Actor,
  schoolId: string,
  ids: string[],
  classId?: string,
) {
  if (classId) {
    const cls = await requireManagedClass(actor, classId, tx);
    ensure(cls.schoolId === schoolId, 'SCOPE_MISMATCH', 403);
    await requireClassMembers(tx, schoolId, classId, ids, true);
    return 'STUDENT' as const;
  }
  const accounts = await selectedAccounts(tx, actor, schoolId, ids);
  const kind = AccountKind.parse(accounts[0].kind);
  ensure(
    kind !== 'SITE_ADMIN' && accounts.every((row) => row.kind === kind && row.active),
    'BATCH_RESET_TARGETS_INVALID',
    409,
  );
  return kind;
}

export async function batchResetAccountPasswords(
  actor: Actor,
  { schoolId, accountIds, classId, proof }: AccountSelection & { classId?: string; proof: string },
) {
  if (!classId) requireAccountAdministrator(actor, schoolId);
  await requireActiveSchool(actor, schoolId);
  const ids = organizationBatchIds(accountIds);
  const authentication = await requireRecentAuthentication(actor, proof);
  const kind = await requireResetTargets(prisma, actor, schoolId, ids, classId);
  // Hash before holding the school lock. Verify the scope and proof again before writing.
  const resets: Awaited<ReturnType<typeof preparePasswordReset>>[] = [];
  for (const id of ids) resets.push(await preparePasswordReset(id));
  return prisma.$transaction(
    async (tx) => {
      await lockOrganization(tx, actor, schoolId);
      await requireCurrentReauthentication(actor, authentication.id, tx);
      const currentKind = await requireResetTargets(tx, actor, schoolId, ids, classId);
      ensure(kind === currentKind, 'BATCH_RESET_TARGETS_INVALID', 409);
      const batch = await createDeliveryBatch(tx, actor, schoolId, 'PASSWORD_RESET');
      for (const reset of resets) await writePasswordReset(tx, reset, batch);
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'ACCOUNTS_PASSWORD_RESET',
          resourceId: batch.id,
          details: {
            schoolId,
            accountIds: ids,
            kind,
            count: ids.length,
            ...(classId ? { classId } : {}),
          },
        },
      });
      return { credentialBatchId: batch.id, credentialKind: kind, count: ids.length };
    },
    { timeout: 60000 },
  );
}

export async function batchSetAccountActive(
  actor: Actor,
  { schoolId, accountIds, active, proof }: AccountSelection & { active: boolean; proof: string },
) {
  requireAccountAdministrator(actor, schoolId);
  const ids = organizationBatchIds(accountIds);
  ensure(active || !ids.includes(actor.id), 'CANNOT_DISABLE_SELF', 403);
  const authentication = await requireRecentAuthentication(actor, proof);
  return prisma.$transaction(async (tx) => {
    await lockOrganization(tx, actor, schoolId);
    await requireCurrentReauthentication(actor, authentication.id, tx);
    const accounts = await selectedAccounts(tx, actor, schoolId, ids);
    const activeSchoolAdmins =
      accounts.some((account) => account.kind === 'SCHOOL_ADMIN' && account.active) && !active
        ? await tx.user.count({ where: { schoolId, kind: 'SCHOOL_ADMIN', active: true } })
        : 0;
    requireAccountActivationChange(actor.id, accounts, active, activeSchoolAdmins);
    const changed = accounts
      .filter((account) => account.active !== active)
      .map((account) => account.id);
    if (changed.length) {
      await tx.user.updateMany({
        where: { id: { in: changed }, schoolId },
        data: { active, tokenVersion: { increment: 1 } },
      });
      await tx.school.update({
        where: { id: schoolId },
        data: { rosterVersion: { increment: 1 } },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: active ? 'ACCOUNTS_ENABLED' : 'ACCOUNTS_DISABLED',
        resourceId: schoolId,
        details: {
          schoolId,
          accountIds: ids,
          count: changed.length,
          unchanged: ids.length - changed.length,
        },
      },
    });
    return { count: changed.length, unchanged: ids.length - changed.length };
  });
}
