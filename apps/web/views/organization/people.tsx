import Link from 'next/link';
import type { Actor } from '@tuheng/domain';
import { PeopleStatusFilter } from '@tuheng/contracts';
import { Panel, PageTitle } from '@tuheng/ui';
import {
  searchSchools,
  people,
  schoolOverview,
} from '../../../../packages/infrastructure/src/organization-queries';
import {
  CreateAccount,
  PersonActions,
  SchoolActions,
} from '../../components/organization/OrganizationCommands';
import { OrganizationShortcuts } from './shortcuts';
import { Pagination, SearchForm, href, type Params } from './navigation';
import {
  OrganizationPanel,
  OrganizationEmpty,
  OrganizationHint,
} from '../../components/organization/OrganizationPresentation';
import { Download, GraduationCap, Users } from 'lucide-react';
import { BatchPeople, PeopleCheckbox } from '../../components/organization/BatchPeople';

const statusLabels: Record<PeopleStatusFilter, string> = {
  ALL: '全部',
  UNASSIGNED: '未分班',
  PENDING_PASSWORD: '待首次改密',
  UNVERIFIED_EMAIL: '邮箱未绑定',
  DISABLED: '账号已停用',
};
export async function Schools({ a, path, search }: { a: Actor; path: string; search: Params }) {
  const list = await searchSchools(a, search);
  return (
    <>
      <PageTitle
        title="学校管理"
        description="学校及其独立的管理账号"
        action={<CreateAccount tab="schools" />}
      />
      <Panel>
        <SearchForm path={path} search={search} label="搜索学校" />
        {list.items.map((s) => (
          <SchoolActions key={s.id} school={s} />
        ))}
        <Pagination path={path} search={search} {...list} />
      </Panel>
    </>
  );
}
export async function People({
  a,
  path,
  search,
  schoolId,
}: {
  a: Actor;
  path: string;
  search: Params;
  schoolId: string;
}) {
  const kind = search.kind === 'STUDENT' ? 'STUDENT' : 'TEACHER';
  const filters = {
    schoolId,
    kind,
    q: search.q?.trim().slice(0, 100),
    statusFilter: search.statusFilter,
    page: search.page,
  };
  const list = await people(a, schoolId, filters);
  return (
    <>
      <PageTitle
        title={a.kind === 'SITE_ADMIN' ? '用户管理' : '人员管理'}
        description="维护本校账号身份、状态和班级关系。"
        action={
          <div className="row-actions org-heading-actions">
            <a
              className="button secondary"
              download
              href={href('/api/organization/export-people', {
                schoolId,
                kind,
                q: filters.q,
                statusFilter: list.statusFilter,
              })}
            >
              <Download size={16} aria-hidden="true" /> 导出当前名单 (.xlsx)
            </a>
            <CreateAccount tab={kind === 'TEACHER' ? 'teachers' : 'students'} />
          </div>
        }
      />
      <OrganizationPanel title="学校人员" count={list.total}>
        <nav className="org-person-tabs" aria-label="人员类型">
          <Link
            aria-current={kind === 'TEACHER' ? 'page' : undefined}
            href={href(path, { schoolId, kind: 'TEACHER' })}
          >
            <GraduationCap size={18} aria-hidden="true" />
            教师
          </Link>
          <Link
            aria-current={kind === 'STUDENT' ? 'page' : undefined}
            href={href(path, { schoolId, kind: 'STUDENT' })}
          >
            <Users size={18} aria-hidden="true" />
            学生
          </Link>
        </nav>
        <SearchForm
          path={path}
          search={filters}
          label={'搜索' + (kind === 'TEACHER' ? '教师' : '学生')}
        />
        <nav className="org-filter-pills" aria-label="账号状态快捷筛选">
          {PeopleStatusFilter.options.map((statusFilter) => (
            <Link
              key={statusFilter}
              href={href(path, { ...filters, statusFilter, page: undefined })}
              aria-current={list.statusFilter === statusFilter ? 'page' : undefined}
            >
              {statusLabels[statusFilter]} <span>{list.counts[statusFilter] ?? 0}</span>
            </Link>
          ))}
        </nav>
        <BatchPeople
          key={href(path, filters)}
          ids={list.items.map((person) => person.id)}
          student={kind === 'STUDENT'}
        >
          <div className="org-person-heading org-selectable-heading">
            <div>
              <PeopleCheckbox />
              <span>姓名 / {kind === 'STUDENT' ? '学号' : '登录 ID'}</span>
            </div>
            <span>教学班</span>
            <span>账号状态</span>
            <span>操作</span>
          </div>
          {list.items.map((p) => (
            <PersonActions
              key={p.id}
              person={p}
              selection={<PeopleCheckbox id={p.id} name={p.name} />}
            />
          ))}
        </BatchPeople>
        {!list.total && <OrganizationEmpty>暂无匹配账号。</OrganizationEmpty>}
        <Pagination path={path} search={filters} {...list} />
      </OrganizationPanel>
      <OrganizationHint>在人员详情中维护班级成员和授课关系。</OrganizationHint>
    </>
  );
}
export async function SchoolDashboard({ a, schoolId }: { a: Actor; schoolId: string }) {
  const v = await schoolOverview(a, schoolId);
  return (
    <>
      <PageTitle title="学校概览" description={v.school.name + ' · ' + v.school.code} />
      <div className="stats">
        {(
          [
            ['在职教师', v.teachers, '/school/users'],
            ['在籍学生', v.students, '/school/users?kind=STUDENT'],
            ['在用课程', v.courses, '/school/organization'],
            ['在用开课', v.offerings, '/school/organization'],
            ['在用教学班', v.classes, '/school/classes'],
          ] as const
        ).map(([label, count, url]) => (
          <Link className="panel" key={label} href={url}>
            <h3>{label}</h3>
            <strong>{count}</strong>
          </Link>
        ))}
      </div>
      <OrganizationShortcuts a={a} schoolId={schoolId} />
    </>
  );
}
