import {
  ArrowRight,
  ArrowUpRight,
  Axis3D,
  Circle,
  CircleDot,
  Copy,
  Crosshair,
  Diameter,
  Dot,
  DraftingCompass,
  Eraser,
  FlipHorizontal,
  Frame,
  Hand,
  Layers2,
  MousePointer2,
  Move,
  MoveDiagonal,
  MoveHorizontal,
  PenLine,
  Pentagon,
  Radius,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanLine,
  Scissors,
  Slash,
  Spline,
  SquareDashed,
  Tangent,
  TriangleRight,
  Type,
  createLucideIcon,
  type LucideIcon,
} from 'lucide-react';
import type { GeometryDocument } from '@tuheng/contracts';
import type { CommandId } from '../../commands/commands';
import type { CadId } from '../../commands/useCadCommand';

export type RailId = Exclude<CommandId, 'construct-parallel' | 'construct-perpendicular'> | CadId;
export interface RailControls {
  active: string;
  editorType: GeometryDocument['editorType'];
  readOnly: boolean;
  run: (id: CommandId) => void;
  start: (id: CadId) => void;
  selectionMode: 'replace' | 'add' | 'remove';
  setSelectionMode: (mode: RailControls['selectionMode']) => void;
}

// 对相近的工具用不同轮廓显示关键几何差别，便于辨认。
const arcIcon = createLucideIcon('CadArc', [
  ['path', { key: 'contour', d: 'M3 20A16 16 0 0 1 19 4' }],
]);
const ellipseIcon = createLucideIcon('CadEllipse', [
  [
    'ellipse',
    { key: 'contour', cx: '12', cy: '12', rx: '9', ry: '5.5', transform: 'rotate(-24 12 12)' },
  ],
]);
const chamferIcon = createLucideIcon('CadChamfer', [
  ['path', { key: 'contour', d: 'M3 19V10L9 4H21' }],
]);
const filletIcon = createLucideIcon('CadFillet', [
  ['path', { key: 'contour', d: 'M3 19V13A9 9 0 0 1 12 4H21' }],
]);
const hatchIcon = createLucideIcon('CadHatch', [
  ['path', { key: 'contour', d: 'M3 5H21V19H3ZM3 11L9 5M4 19L18 5M13 19L21 11' }],
]);
export const toolIcons: Record<RailId, LucideIcon> = {
  select: MousePointer2,
  pan: Hand,
  box: SquareDashed,
  point: Dot,
  segment: Slash,
  line: MoveDiagonal,
  rectangle: RectangleHorizontal,
  circle: Circle,
  arc: arcIcon,
  arc3: Tangent,
  ellipse: ellipseIcon,
  spline: Spline,
  polygon: Pentagon,
  text: Type,
  direction: ArrowRight,
  leftDirection: RotateCcw,
  rightDirection: RotateCw,
  pen: PenLine,
  compass: DraftingCompass,
  linearDimension: MoveHorizontal,
  alignedDimension: Ruler,
  angularDimension: TriangleRight,
  radiusDimension: Radius,
  diameterDimension: Diameter,
  datum: Frame,
  roughness: Tangent,
  toleranceFrame: RectangleHorizontal,
  toleranceText: Type,
  move: Move,
  copy: Copy,
  rotate: RotateCw,
  mirror: FlipHorizontal,
  trim: Scissors,
  extend: ArrowUpRight,
  chamfer: chamferIcon,
  fillet: filletIcon,
  hatch: hatchIcon,
  erase: Eraser,
  clear: Eraser,
  connect: CircleDot,
  projection: Layers2,
  'relation-parallel': ScanLine,
  'relation-perpendicular': Axis3D,
  'new-axis': Crosshair,
};
export const shortToolNames: Partial<Record<RailId, string>> = {
  segment: '直线',
  arc3: '三点弧',
  spline: '样条',
  polygon: '多边形',
  line: '辅助线',
  linearDimension: '线性',
  alignedDimension: '对齐',
  angularDimension: '角度',
  radiusDimension: '半径',
  diameterDimension: '直径',
  copy: '复制',
  fillet: '圆角',
  toleranceFrame: '形位公差',
  datum: '基准',
  roughness: '粗糙度',
  clear: '清空',
  box: '框选',
};
