import type { AccountKind, AuthRealm, StudentRow } from '@tuheng/contracts';
import type { Actor } from './entities';
import { ensure } from './policy';

export const realmForKind = (kind: AccountKind): AuthRealm =>
  kind === 'STUDENT' ? 'STUDENT' : 'STAFF';
export function accountRoles(kind: AccountKind) {
  return [kind === 'SITE_ADMIN' ? 'ADMIN' : kind] as Actor['roles'];
}
export function requiresVerifiedEmail(account: { kind: string; realm: string }) {
  return account.realm === 'STAFF' && account.kind !== 'SITE_ADMIN';
}
export function needsOnboarding(account: {
  kind: string;
  mustChangePassword: boolean;
  realm: string;
  emailVerifiedAt: Date | null;
}) {
  return account.mustChangePassword || (requiresVerifiedEmail(account) && !account.emailVerifiedAt);
}
export function requireSchoolScope(actor: Actor, schoolId: string) {
  ensure(!actor.onboarding, 'ONBOARDING_REQUIRED', 403);
  ensure(
    actor.kind === 'SITE_ADMIN' || (!!schoolId && actor.schoolId === schoolId),
    'SCHOOL_FORBIDDEN',
    403,
  );
}
export function requireIdentityManager(actor: Actor, schoolId: string, target: AccountKind) {
  requireSchoolScope(actor, schoolId);
  const allowed =
    actor.kind === 'SITE_ADMIN' ||
    (actor.kind === 'SCHOOL_ADMIN' && ['TEACHER', 'STUDENT'].includes(target)) ||
    (actor.kind === 'TEACHER' && target === 'STUDENT');
  ensure(allowed && target !== 'SITE_ADMIN', 'IDENTITY_FORBIDDEN', 403);
}
/** Count enabled SCHOOL_ADMIN accounts in the same school, including onboarding accounts. */
export function schoolAdministratorPolicy(activeCount: number) {
  return { canDisable: activeCount > 1, canEnableSchool: activeCount > 0 };
}
/** The same account state gates delivery metadata and the sensitive download. */
export function initialCredentialIsAvailable(
  account:
    | {
        active: boolean;
        mustChangePassword: boolean;
        credentialVersion: number;
        passwordExpiresAt: Date | null;
      }
    | undefined,
  item: { credentialVersion: number; expiresAt: Date },
  secret: { purpose: string; revokedAt: Date | null; expiresAt: Date | null } | undefined,
  batchExpiresAt: Date,
  now = new Date(),
) {
  return (
    !!account &&
    !!secret &&
    account.active &&
    account.mustChangePassword &&
    account.credentialVersion === item.credentialVersion &&
    !!account.passwordExpiresAt &&
    account.passwordExpiresAt > now &&
    item.expiresAt > now &&
    batchExpiresAt > now &&
    secret.purpose === 'TEMPORARY_PASSWORD' &&
    !secret.revokedAt &&
    (!secret.expiresAt || secret.expiresAt > now)
  );
}
export function requireSMTPManager(actor: Actor) {
  ensure(actor.kind === 'SITE_ADMIN' && !actor.onboarding, 'FORBIDDEN', 403);
}

export function organizationRequiresProof(operation: string, fields: Record<string, unknown>) {
  if (operation === 'update-account')
    return !fields.name || fields.active !== undefined || fields.studentNumber !== undefined;
  if (operation === 'update-class')
    return (
      !fields.name ||
      ['teacherId', 'fromTeacherId', 'removeTeacherId', 'archived'].some(
        (field) => fields[field] !== undefined,
      )
    );
  return [
    'create-school',
    'create-school-admin',
    'rename-school',
    'set-school-active',
    'reset-password',
    'batch-reset-password',
    'batch-set-account-active',
  ].includes(operation);
}

export function requireAccountActivationChange(
  actorId: string,
  accounts: { id: string; kind: string; active: boolean }[],
  active: boolean,
  activeSchoolAdmins: number,
) {
  if (active) return;
  ensure(!accounts.some((account) => account.id === actorId), 'CANNOT_DISABLE_SELF', 403);
  const disabledAdmins = accounts.filter(
    (account) => account.kind === 'SCHOOL_ADMIN' && account.active,
  );
  if (disabledAdmins.length)
    ensure(
      schoolAdministratorPolicy(activeSchoolAdmins - disabledAdmins.length).canEnableSchool,
      'LAST_ACTIVE_SCHOOL_ADMIN',
      409,
    );
}

export function requireRemainingClassTeacher(remaining: number) {
  ensure(remaining > 0, 'LAST_CLASS_TEACHER', 409);
}

/** Resolve a school roster before any account, credential or membership is written. */
export function planStudentAdmissions(
  rows: StudentRow[],
  accounts: {
    id: string;
    studentNumber: string | null;
    name: string;
    active: boolean;
    kind: string;
  }[],
) {
  const byNumber = new Map(accounts.map((account) => [account.studentNumber, account]));
  return rows.map((row) => {
    const account = byNumber.get(row.studentNumber);
    ensure(
      !account || (account.kind === 'STUDENT' && account.active && account.name === row.name),
      'STUDENT_IDENTITY_CONFLICT',
      409,
    );
    return { row, accountId: account?.id };
  });
}
