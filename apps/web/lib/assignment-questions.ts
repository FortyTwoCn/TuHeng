import type { QuestionFormat, QuestionVisibility } from '@tuheng/contracts';
export type AssignmentOption = {
  id: string;
  title: string;
  version: number;
  maxPoints: number;
  visibility: QuestionVisibility;
  questionFormat: QuestionFormat;
};
export function assignmentOptions(
  rows: (AssignmentOption & { confirmed: boolean; reference: { verified: boolean } })[],
): AssignmentOption[] {
  return rows
    .filter((q) => q.confirmed && q.reference.verified)
    .map(({ id, title, version, maxPoints, visibility, questionFormat }) => ({
      id,
      title,
      version,
      maxPoints,
      visibility,
      questionFormat,
    }));
}
