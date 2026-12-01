'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { useConfirmation } from '@tuheng/ui';
import { OrganizationSelect } from '../identity/OrganizationSelect';
import { CommandForm } from './OrganizationCommands';
import { useOrganizationCommands } from './command-context';

const Selection = createContext<{
  ids: string[];
  selected: string[];
  toggle: (ids: string[]) => void;
  busy: boolean;
} | null>(null);

export function PeopleCheckbox({ id, name }: { id?: string; name?: string }) {
  const selection = useContext(Selection);
  if (!selection || !selection.ids.length) return null;
  const { ids, selected, toggle, busy } = selection;
  const checked = id ? selected.includes(id) : ids.length === selected.length;
  return (
    <label className="org-select-check">
      <input
        ref={(input) => {
          if (input) input.indeterminate = !id && selected.length > 0 && !checked;
        }}
        type="checkbox"
        aria-label={id ? '选择 ' + name : '全选当前页'}
        checked={checked}
        disabled={busy}
        onChange={() =>
          toggle(
            id
              ? checked
                ? selected.filter((item) => item !== id)
                : [...selected, id]
              : checked
                ? []
                : ids,
          )
        }
      />
      {!id && <span>全选当前页</span>}
    </label>
  );
}

export function BatchPeople({
  ids,
  classId,
  student,
  children,
}: {
  ids: string[];
  classId?: string;
  student: boolean;
  children: ReactNode;
}) {
  const { command, busy, schoolId } = useOrganizationCommands();
  const confirm = useConfirmation();
  const [selection, setSelection] = useState<string[]>([]);
  const selected = selection.filter((id) => ids.includes(id));
  const count = selected.length;
  const clear = () => setSelection([]);

  async function execute(
    operation: string,
    label: string,
    description: string,
    data: Record<string, unknown>,
  ) {
    if ((await confirm(description, label)) && (await command(operation, data))) clear();
  }

  return (
    <Selection.Provider value={{ ids, selected, toggle: setSelection, busy }}>
      {children}
      {count > 0 && (
        <section className="org-batch-toolbar" aria-label="批量操作">
          <span role="status">已选 {count} 人</span>
          <button className="button ghost" type="button" disabled={busy} onClick={clear}>
            取消全选
          </button>
          <div className="row-actions">
            {student && (
              <CommandForm
                label={classId ? '批量转班' : '批量加入班级'}
                operation={classId ? 'batch-transfer-members' : 'batch-class-membership'}
                data={{ ...(classId ? { classId } : {}), studentIds: selected }}
                submitLabel={classId ? '确认转班' : '确认加入'}
                onSaved={clear}
              >
                <OrganizationSelect
                  schoolId={schoolId}
                  kind="classes"
                  name={classId ? 'targetClassId' : 'classId'}
                  label="目标班级"
                  exclude={classId ? [classId] : undefined}
                  required
                />
                <p>
                  {classId
                    ? `将 ${count} 位学生从本班转入所选班级。`
                    : `将 ${count} 位学生加入所选班级。`}
                </p>
              </CommandForm>
            )}
            {classId && (
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() =>
                  void execute(
                    'batch-remove-members',
                    '批量移出本班',
                    `确认将 ${count} 位学生移出本班？其他班级和历史作业保留。`,
                    { classId, studentIds: selected },
                  )
                }
              >
                批量移出本班
              </button>
            )}
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() =>
                void execute(
                  'batch-reset-password',
                  '批量重置临时密码',
                  `为 ${count} 位账号生成新的临时密码，撤销旧凭据和会话？`,
                  { classId, accountIds: selected },
                )
              }
            >
              批量重置临时密码
            </button>
            {!classId &&
              [false, true].map((active) => {
                const label = active ? '批量启用' : '批量停用';
                return (
                  <button
                    key={label}
                    className="button secondary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void execute(
                        'batch-set-account-active',
                        label,
                        `确认${active ? '启用' : '停用'}所选 ${count} 位账号？受影响账号的现有会话将失效。`,
                        { active, accountIds: selected },
                      )
                    }
                  >
                    {label}
                  </button>
                );
              })}
          </div>
        </section>
      )}
    </Selection.Provider>
  );
}
