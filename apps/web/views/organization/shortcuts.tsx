import Link from 'next/link';
import type { Actor } from '@tuheng/domain';
import { Panel } from '@tuheng/ui';
import { pendingCredentialCount } from '../../../../packages/infrastructure/src/credential-queries';
export async function OrganizationShortcuts({ a, schoolId }: { a: Actor; schoolId?: string }) {
  const pending = await pendingCredentialCount(a, schoolId);
  const base = a.kind === 'SITE_ADMIN' ? '/admin/' : '/school/';
  return (
    <Panel title="快捷操作">
      <div className="org-shortcuts">
        {(
          [
            ['organization?action=course', '新增课程'],
            ['organization?action=offering', '新增开课'],
            ['classes?action=class', '新增教学班'],
            ['imports', '批量导入名单'],
            ['delivery', '前往凭据交付'],
          ] as const
        ).map(([url, label]) => (
          <Link className="button secondary" key={url} href={base + url}>
            {label}
          </Link>
        ))}
      </div>
      <p>
        {schoolId ? '本校' : '全平台'} 24 小时交付窗口内待领取 {pending.batches} 批 ·{' '}
        {pending.people} 人
      </p>
    </Panel>
  );
}
