'use client';

import { useState } from 'react';
import type { RosterIssue, RosterRow } from '@tuheng/contracts';
import { rosterIssuesByRow } from '@tuheng/domain';
import { Download } from 'lucide-react';

const pageSize = 30;
export function RosterPreviewTable({
  rows,
  errors,
  teacher,
  busy,
  errorsOnly,
  onFilter,
  onExport,
  onGroupChange,
}: {
  rows: { row: RosterRow; group?: string }[];
  errors: RosterIssue[];
  teacher: boolean;
  busy: boolean;
  errorsOnly: boolean;
  onFilter: (errorsOnly: boolean) => void;
  onExport: () => void;
  onGroupChange?: (row: number, group: string) => void;
}) {
  const [page, setPage] = useState(0);
  const byRow = rosterIssuesByRow(errors);
  const visible = errorsOnly ? rows.filter(({ row }) => byRow.has(row.row)) : rows;
  const current = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
  function filter(only: boolean) {
    setPage(0);
    onFilter(only);
  }
  return (
    <>
      <div className="roster-preview-controls">
        <div className="org-filter-pills" role="group" aria-label="预检行筛选">
          <button type="button" aria-pressed={!errorsOnly} onClick={() => filter(false)}>
            全部行 ({rows.length})
          </button>
          <button type="button" aria-pressed={errorsOnly} onClick={() => filter(true)}>
            仅看异常行 ({byRow.size})
          </button>
        </div>
        {errors.length > 0 && (
          <button className="button secondary" type="button" disabled={busy} onClick={onExport}>
            <Download size={16} aria-hidden="true" /> 导出异常行清单 (.xlsx)
          </button>
        )}
      </div>
      <div className="identity-table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">行</th>
              {!teacher && <th scope="col">{onGroupChange ? '教师组（可拆分重名）' : '教师名'}</th>}
              <th scope="col">班级</th>
              <th scope="col">学号</th>
              <th scope="col">姓名</th>
            </tr>
          </thead>
          <tbody>
            {visible.slice(current * pageSize, (current + 1) * pageSize).map(({ row, group }) => {
              const issues = byRow.get(row.row);
              const cell = (column: string, value: React.ReactNode) => {
                const matches = issues?.filter((issue) => issue.column === column) ?? [];
                return (
                  <td data-invalid={matches.length > 0 || undefined}>
                    {value}
                    {matches.map(({ reason }) => (
                      <small className="field-error" key={reason}>
                        {reason}
                      </small>
                    ))}
                  </td>
                );
              };
              return (
                <tr key={row.row} data-invalid={!!issues || undefined}>
                  <th scope="row">{row.row}</th>
                  {!teacher &&
                    cell(
                      '教师名',
                      onGroupChange ? (
                        <input
                          aria-label={`第 ${row.row} 行教师组`}
                          value={group ?? ''}
                          disabled={busy}
                          onChange={(event) => onGroupChange(row.row, event.target.value)}
                        />
                      ) : (
                        row.teacher
                      ),
                    )}
                  {cell('班级', row.className)}
                  {cell('学号', row.studentNumber)}
                  {cell('学生姓名', row.name)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!visible.length && <p>没有异常行。</p>}
      {visible.length > pageSize && (
        <div className="identity-inline" aria-label="预检翻页">
          <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>
            上一页
          </button>
          <span>第 {current + 1} 页</span>
          <button
            type="button"
            disabled={(current + 1) * pageSize >= visible.length}
            onClick={() => setPage(current + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  );
}
