import {
  type GeometryDocument,
  type GeometryEntity,
  type LayerRole,
  type LineStyle,
} from '@tuheng/contracts';

export type DrawingAppearance = NonNullable<GeometryEntity['appearance']>;
export type StrokePattern = NonNullable<DrawingAppearance['pattern']>;
export type GeometryEditRole = 'teacher' | 'student';
export type DrawingStyleOptions = { lineRole?: LayerRole; appearance?: DrawingAppearance };

export const defaultLineRole = (role: GeometryEditRole): LayerRole =>
  role === 'teacher' ? 'PROBLEM' : 'ANSWER';

export const defaultLineInk = (style: LineStyle) =>
  style === 'AI_CORRECTION'
    ? 'correction'
    : style.startsWith('PROBLEM_')
      ? 'stem'
      : 'ink';

export const linePattern = ({
  lineStyle,
  appearance,
}: Pick<GeometryEntity, 'lineStyle' | 'appearance'>) =>
  appearance?.pattern ??
  (lineStyle.endsWith('_HIDDEN') ? 'DASHED' : 'SOLID');

export function lineStyleForRole(role: LayerRole, pattern?: StrokePattern): LineStyle {
  if (role === 'AI_CORRECTION') return role;
  if (role === 'PROBLEM') return pattern === 'DASHED' ? 'PROBLEM_HIDDEN' : 'PROBLEM_VISIBLE';
  return pattern === 'DASHED' ? 'ANSWER_HIDDEN' : 'ANSWER_VISIBLE';
}

export const drawingLayer = (doc: GeometryDocument, role: LayerRole) =>
  doc.layers.find((layer) => layer.role === role)!;

export function isGeometryEditable(
  doc: GeometryDocument,
  e: GeometryEntity,
  role: GeometryEditRole,
) {
  return role === 'teacher' || e.layerId === drawingLayer(doc, 'ANSWER').id;
}

export function newDrawingStyle(
  doc: GeometryDocument,
  role: GeometryEditRole,
  options: DrawingStyleOptions = {},
  fallbackPattern?: StrokePattern,
) {
  const lineRole = checkedLineRole(role, options.lineRole);
  const { appearance } = options;
  return {
    layerId: drawingLayer(doc, lineRole).id,
    lineStyle: lineStyleForRole(lineRole, appearance?.pattern ?? fallbackPattern),
    ...(appearance && Object.keys(appearance).length ? { appearance } : {}),
  };
}

export function checkedLineRole(role: GeometryEditRole, lineRole = defaultLineRole(role)) {
  if (role === 'student' && lineRole !== 'ANSWER') throw Error('学生只能编辑作答线');
  return lineRole;
}

export function canShareDrawingPoint(doc: GeometryDocument, layerId: string, pointLayerId: string) {
  if (layerId === pointLayerId) return true;
  return layerId === drawingLayer(doc, 'ANSWER').id && pointLayerId === drawingLayer(doc, 'PROBLEM').id;
}
