import { studentRow, classBatchLimit, type StudentRow } from '@tuheng/contracts';
export function parseStudentPaste(value: string) {
  const rows: StudentRow[] = [],
    errors: string[] = [],
    seen = new Set<string>();
  for (const [index, line] of value.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue;
    const content = line.trim();
    const cells = /[\t,，]/.test(content) ? content.split(/[\t,，]/) : content.split(/\s+/);
    const result = studentRow.safeParse({ studentNumber: cells[0], name: cells[1] });
    if (cells.length !== 2 || !result.success)
      errors.push('第 ' + (index + 1) + ' 行需填写学号和姓名。');
    else if (seen.has(result.data.studentNumber))
      errors.push('第 ' + (index + 1) + ' 行学号重复。');
    else {
      rows.push(result.data);
      seen.add(result.data.studentNumber);
    }
  }
  if (rows.length > classBatchLimit) errors.push('每次最多加入 ' + classBatchLimit + ' 人。');
  return { rows, errors };
}
