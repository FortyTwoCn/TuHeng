import type { AccountKind } from '@tuheng/contracts';
export type OrganizationIdentity = { id: string; kind: AccountKind; schoolId?: string | null };
export type ClassRelation = {
  classId: string;
  teachingClass: {
    name: string;
    archived: boolean;
    _count: { grants: number };
    offering: { term: string; archived: boolean; course: { title: string; archived: boolean } };
  };
};
export type Person = {
  id: string;
  name: string;
  loginId?: string;
  studentNumber?: string;
  active: boolean;
  mustChangePassword: boolean;
  emailVerifiedAt?: string;
  kind: string;
  lastLoginAt?: string;
  enrollments?: ClassRelation[];
  grants?: ClassRelation[];
};
export type School = {
  id: string;
  name: string;
  code: string;
  active: boolean;
  canActivate: boolean;
  _count: { users: number };
  counts: { teachers: number; students: number };
  administrators: {
    id: string;
    name: string;
    loginId: string | null;
    active: boolean;
    canDeactivate: boolean;
    mustChangePassword: boolean;
    emailVerifiedAt: string | null;
  }[];
};
export type OrganizationCommand = (
  operation: string,
  data: Record<string, unknown>,
) => Promise<unknown>;
