import type { Vec2 } from '@tuheng/contracts';

export type AuditCategory =
  'VIEWS' | 'LENGTH' | 'HEIGHT' | 'DEPTH' | 'CONTOUR' | 'OVERLAP' | 'LINE_STYLE';
export type DrawingAuditMarker = { viewId: string; position: Vec2; label?: string };
export type DrawingAuditCheck = {
  id: string;
  category: AuditCategory;
  severity: 'PASS' | 'WARN' | 'ERROR';
  title: string;
  detail: string;
  viewIds: string[];
  entityIds: string[];
  markers: DrawingAuditMarker[];
};
export type DrawingAuditReport = {
  ok: boolean;
  status: 'PASS' | 'WARN' | 'FAIL';
  canReconstruct3D: boolean;
  reconstructionKind?: 'SOLID' | 'DESCRIPTIVE_GEOMETRY';
  toleranceMm: number;
  summary: string;
  checks: DrawingAuditCheck[];
};

export function drawingAuditReport(
  toleranceMm: number,
  checks: DrawingAuditCheck[],
  eligible: boolean,
  reconstructionKind: DrawingAuditReport['reconstructionKind'],
): DrawingAuditReport {
  const errors = checks.filter(({ severity }) => severity === 'ERROR').length;
  const warnings = checks.filter(({ severity }) => severity === 'WARN').length;
  return {
    ok: errors === 0,
    status: errors ? 'FAIL' : warnings ? 'WARN' : 'PASS',
    canReconstruct3D: eligible && !errors,
    reconstructionKind,
    toleranceMm,
    checks,
    summary: errors
      ? `有 ${errors} 项问题需要修正。`
      : warnings
        ? `通过基础检查，有 ${warnings} 项需核对。`
        : '已通过适用的制图检查。',
  };
}
