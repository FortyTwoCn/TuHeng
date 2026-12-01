'use client';

import type { RosterImportMapping } from '@tuheng/contracts';

type Teacher = { id: string; name: string; loginId: string | null };
export function RosterMappings({
  groups,
  classKeys,
  teachers,
  classes,
  matches,
  mapping,
  onChange,
  teacher,
}: {
  groups: string[];
  classKeys: string[];
  teachers: Teacher[];
  classes: { id: string; name: string }[];
  matches: { group: string; teacherId: string }[];
  mapping: RosterImportMapping;
  onChange: (mapping: RosterImportMapping) => void;
  teacher: boolean;
}) {
  const byGroup = new Map(matches.map(({ group, teacherId }) => [group, teacherId]));
  const choices = groups.map((group) => ({
    group,
    choice: Object.hasOwn(mapping.teachers, group)
      ? mapping.teachers[group]
      : {
          teacherId: byGroup.get(group),
          confirmed: false,
        },
  }));
  const validIds = new Set(teachers.map(({ id }) => id));
  const matched = choices.filter(
    ({ choice }) => choice.teacherId && validIds.has(choice.teacherId),
  );
  const allMatched = matched.length > 0 && matched.every(({ choice }) => choice.confirmed);
  function confirmMatches(confirmed: boolean) {
    onChange({
      ...mapping,
      teachers: {
        ...mapping.teachers,
        ...Object.fromEntries(
          matched.map(({ group, choice }) => [group, { ...choice, confirmed }]),
        ),
      },
    });
  }
  function editTeacher(group: string, choice: RosterImportMapping['teachers'][string]) {
    onChange({ ...mapping, teachers: { ...mapping.teachers, [group]: choice } });
  }
  return (
    <>
      {!teacher && (
        <details open>
          <summary>教师分组确认</summary>
          <div className="roster-match-actions">
            <button
              className="button secondary"
              type="button"
              disabled={!matched.length || allMatched}
              onClick={() => confirmMatches(true)}
            >
              一键确认全部已有匹配 / 无歧义教师
            </button>
            <label className="org-select-check">
              <input
                type="checkbox"
                checked={allMatched}
                disabled={!matched.length}
                onChange={(event) => confirmMatches(event.target.checked)}
              />
              全部确认
            </label>
            <p className="muted">
              可批量确认 {matched.length} 组已有匹配。重名或新建教师请逐组核对。
            </p>
          </div>
          {choices.map(({ group, choice }) => (
            <div key={group} className="identity-panel">
              <strong>{group}</strong>
              <label>
                对应教师
                <select
                  value={choice.teacherId ?? 'NEW'}
                  onChange={(event) =>
                    editTeacher(group, {
                      teacherId: event.target.value === 'NEW' ? undefined : event.target.value,
                      createName: choice.createName,
                      confirmed: false,
                    })
                  }
                >
                  <option value="NEW">新建教师（姓名可修改）</option>
                  {teachers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.loginId}
                    </option>
                  ))}
                </select>
              </label>
              {!choice.teacherId && (
                <label>
                  新教师姓名
                  <input
                    value={choice.createName ?? group}
                    maxLength={100}
                    onChange={(event) =>
                      editTeacher(group, { createName: event.target.value, confirmed: false })
                    }
                  />
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={choice.confirmed}
                  onChange={(event) =>
                    editTeacher(group, {
                      ...choice,
                      createName: choice.teacherId ? undefined : (choice.createName ?? group),
                      confirmed: event.target.checked,
                    })
                  }
                />
                确认该组对应同一位教师
              </label>
            </div>
          ))}
        </details>
      )}
      <details>
        <summary>班级映射（同名班级需明确选择）</summary>
        {classKeys.map((key) => (
          <label key={key}>
            {JSON.parse(key)[1]}
            <select
              value={mapping.classes[key] ?? ''}
              onChange={(event) =>
                onChange({
                  ...mapping,
                  classes: { ...mapping.classes, [key]: event.target.value },
                })
              }
            >
              <option value="">使用唯一且获授权的同名班级</option>
              <option value="NEW">明确新建班级</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </details>
    </>
  );
}
