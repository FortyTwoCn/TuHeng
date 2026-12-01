'use client';
import { useState } from 'react';
import { classBatchLimit } from '@tuheng/contracts';
import { FormDrawer } from '../identity/FormDrawer';
import { useOrganizationOptions } from '../identity/useOrganizationOptions';
import { useOrganizationCommands } from './command-context';
import { parseStudentPaste } from './parse-students';
export function ClassStudents({ classId }: { classId: string }) {
  const { busy } = useOrganizationCommands();
  return (
    <FormDrawer trigger="加入学生" title="加入学生" primary busy={busy}>
      {(done) => <StudentPicker classId={classId} done={done} />}
    </FormDrawer>
  );
}
function StudentPicker({ classId, done }: { classId: string; done: () => void }) {
  const { schoolId, busy, command, identity } = useOrganizationCommands();
  const [mode, setMode] = useState<'existing' | 'create'>('existing'),
    [paste, setPaste] = useState(false);
  const [query, setQuery] = useState(''),
    [page, setPage] = useState(0),
    [unassigned, setUnassigned] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [text, setText] = useState('');
  const { items, loading, more, error } = useOrganizationOptions({
    schoolId,
    kind: 'class-candidates',
    query,
    page,
    classId,
    unassigned,
    open: mode === 'existing',
  });
  const parsed = parseStudentPaste(text);
  return (
    <div className="student-picker">
      <div className="org-mode-tabs" role="group" aria-label="加入方式">
        <button
          type="button"
          aria-pressed={mode === 'existing'}
          onClick={() => setMode('existing')}
        >
          已有学生库
        </button>
        <button type="button" aria-pressed={mode === 'create'} onClick={() => setMode('create')}>
          新建 / 粘贴
        </button>
      </div>
      {mode === 'existing' ? (
        <div className="identity-dialog-form">
          <label>
            搜索姓名或学号
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </label>
          {identity.kind !== 'TEACHER' ? (
            <label className="inline-choice">
              <input
                type="checkbox"
                checked={unassigned}
                onChange={(e) => {
                  setUnassigned(e.target.checked);
                  setPage(0);
                }}
              />
              仅看未分班学生
            </label>
          ) : (
            <p>可选择本人授课范围内的学生。其他学生可凭学号和姓名加入。</p>
          )}
          <div className="org-candidates">
            {items.map((s) => (
              <label className="inline-choice" key={s.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  disabled={!selected.includes(s.id) && selected.length >= classBatchLimit}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id),
                    )
                  }
                />
                {s.name} · {s.studentNumber}
              </label>
            ))}
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : loading ? (
            <p role="status">正在查询…</p>
          ) : (
            !items.length && <p>没有可加入的匹配学生。</p>
          )}
          {(page > 0 || more) && (
            <div className="choice-pagination">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                上一页
              </button>
              <button disabled={!more} onClick={() => setPage(page + 1)}>
                下一页
              </button>
            </div>
          )}
          <button
            className="button primary"
            disabled={busy || !selected.length}
            onClick={async () => {
              if (await command('batch-class-membership', { classId, studentIds: selected }))
                done();
            }}
          >
            加入所选学生（{selected.length}）
          </button>
        </div>
      ) : (
        <form
          className="identity-dialog-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = paste
              ? await command('paste-class-members', { classId, rows: parsed.rows })
              : await command('upsert-student', {
                  classIds: [classId],
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
            if (result) done();
          }}
        >
          <div className="org-mode-tabs" role="group" aria-label="录入方式">
            <button type="button" aria-pressed={!paste} onClick={() => setPaste(false)}>
              单人录入
            </button>
            <button type="button" aria-pressed={paste} onClick={() => setPaste(true)}>
              多行批量粘贴
            </button>
          </div>
          {paste ? (
            <>
              <label>
                粘贴学号与姓名
                <textarea
                  value={text}
                  rows={5}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={'001 张华\n002 李明'}
                />
              </label>
              <p role="status">
                已解析 {parsed.rows.length} 行 · {parsed.errors.length} 处错误
              </p>
              {parsed.errors.length > 0 && (
                <ul role="alert">
                  {parsed.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
              {parsed.rows.length > 0 && (
                <ul className="org-paste-preview">
                  {parsed.rows.map((r) => (
                    <li key={r.studentNumber}>
                      {r.studentNumber} · {r.name}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <label>
                学号
                <input name="studentNumber" required maxLength={100} />
              </label>
              <label>
                学生姓名
                <input name="name" required maxLength={100} />
              </label>
            </>
          )}
          <button
            className="button primary"
            disabled={busy || (paste && (!parsed.rows.length || !!parsed.errors.length))}
          >
            {paste ? '确认批量入班' : '保存'}
          </button>
        </form>
      )}
    </div>
  );
}
