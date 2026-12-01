import Link from 'next/link';
import { Building2 } from 'lucide-react';
import type { Actor } from '@tuheng/domain';
import { organizationSchool } from '../../../../packages/infrastructure/src/organization-queries';
import { SchoolSwitcher } from '../../components/organization/SchoolSwitcher';
import { href } from './navigation';
export async function OrganizationScope({
  a,
  schoolId,
  path,
  kind,
}: {
  a: Actor;
  schoolId: string;
  path: string;
  kind?: string;
}) {
  const school = await organizationSchool(a, schoolId);
  return (
    <nav className="org-scope" aria-label="当前管理范围">
      <Building2 size={21} aria-hidden="true" />
      <div>
        <small>当前学校</small>
        <strong>{school.name}</strong>
      </div>
      <span className="org-school-code">{school.code}</span>
      {a.kind === 'SITE_ADMIN' && (
        <>
          <SchoolSwitcher key={schoolId} path={path} kind={kind} />
          <Link prefetch={false} href={href(path, { choose: '1', kind })}>
            全部学校列表
          </Link>
        </>
      )}
    </nav>
  );
}
export function WorkspaceTabs({
  area,
  section,
  schoolId,
}: {
  area: string;
  section: string;
  schoolId: string;
}) {
  const roster = section === 'imports' || section === 'delivery';
  if (!roster && (area === 'teacher' || !['organization', 'classes'].includes(section)))
    return null;
  const tabs = roster
    ? [
        ['imports', '名单导入'],
        ['delivery', '凭据交付'],
      ]
    : [
        ['organization', '课程与学期'],
        ['classes', '教学班及成员'],
      ];
  return (
    <nav className="org-person-tabs" aria-label={roster ? '名单与凭据' : '教学组织'}>
      {tabs.map(([route, label]) => (
        <Link
          key={route}
          aria-current={route === section ? 'page' : undefined}
          href={href('/' + area + '/' + route, { schoolId })}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
