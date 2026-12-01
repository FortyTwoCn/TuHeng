import { z } from 'zod';

export const LayerRole = z.enum(['PROBLEM', 'ANSWER', 'AI_CORRECTION']);
export type LayerRole = z.infer<typeof LayerRole>;

export const StoredLayerRole = z.enum([
  ...LayerRole.options,
  'PROBLEM_STEM',
  'STUDENT_ANSWER',
  'CONSTRUCTION',
]);
export type StoredLayerRole = z.infer<typeof StoredLayerRole>;

export const LineStyle = z.enum([
  'PROBLEM_VISIBLE',
  'PROBLEM_HIDDEN',
  'ANSWER_VISIBLE',
  'ANSWER_HIDDEN',
  'AI_CORRECTION',
  'CONSTRUCTION',
]);
export type LineStyle = z.infer<typeof LineStyle>;

export function businessLayerRole(role: StoredLayerRole | undefined): LayerRole | undefined {
  switch (role) {
    case 'PROBLEM_STEM':
      return 'PROBLEM';
    case 'STUDENT_ANSWER':
      return 'ANSWER';
    case 'CONSTRUCTION':
      return undefined;
    default:
      return role;
  }
}

export function lineStyleRole(style: LineStyle): LayerRole | undefined {
  if (style === 'CONSTRUCTION') return;
  if (style === 'AI_CORRECTION') return 'AI_CORRECTION';
  return style.startsWith('PROBLEM_') ? 'PROBLEM' : 'ANSWER';
}

export function isSubmissionGeometry({ lineStyle }: { lineStyle: LineStyle }) {
  const role = lineStyleRole(lineStyle);
  return role === 'ANSWER' || role === undefined;
}
