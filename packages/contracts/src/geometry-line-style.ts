import { z } from 'zod';

export const LayerRole = z.enum(['PROBLEM', 'ANSWER', 'AI_CORRECTION']);
export type LayerRole = z.infer<typeof LayerRole>;

export const LineStyle = z.enum([
  'PROBLEM_VISIBLE',
  'PROBLEM_HIDDEN',
  'ANSWER_VISIBLE',
  'ANSWER_HIDDEN',
  'AI_CORRECTION',
]);
export type LineStyle = z.infer<typeof LineStyle>;

export function lineStyleRole(style: LineStyle): LayerRole {
  if (style === 'AI_CORRECTION') return 'AI_CORRECTION';
  return style.startsWith('PROBLEM_') ? 'PROBLEM' : 'ANSWER';
}

export function isSubmissionGeometry({ lineStyle }: { lineStyle: LineStyle }) {
  return lineStyleRole(lineStyle) === 'ANSWER';
}
