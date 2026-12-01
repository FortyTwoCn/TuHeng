import type { RosterIssue } from '@tuheng/contracts';

export function rosterIssuesByRow(issues: RosterIssue[]) {
  const rows = new Map<number, RosterIssue[]>();
  for (const issue of issues) {
    const existing = rows.get(issue.row);
    if (existing) existing.push(issue);
    else rows.set(issue.row, [issue]);
  }
  return rows;
}

export function uniqueRosterTeacherMatches(
  groups: string[],
  teachers: { id: string; name: string }[],
) {
  const byName = new Map<string, string | null>();
  for (const teacher of teachers)
    byName.set(teacher.name, byName.has(teacher.name) ? null : teacher.id);
  return [...new Set(groups)].flatMap((group) => {
    const teacherId = byName.get(group);
    return teacherId ? [{ group, teacherId }] : [];
  });
}
