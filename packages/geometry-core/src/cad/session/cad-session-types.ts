import type { GeometryDocument, GeometryEntity, LayerRole, Vec2 } from '@tuheng/contracts';
import type { SnapCandidate } from '../../snapping/snap-types';
import type { CadCommandId } from './cad-registry';

/* 基线、取点和已提交线段历史随命令一起流转。 */
export interface CadSession {
  id: string;
  commandId: CadCommandId;
  viewId: string;
  role: 'student' | 'teacher';
  baseDocument: GeometryDocument;
  prefix: string;
  points: Vec2[];
  pointIds: (string | undefined)[];
  rawPoints?: Vec2[];
  hiddenLayers?: readonly string[];
  hatchSpans?: Extract<GeometryEntity, { kind: 'hatch' }>['spans'];
  pointSnaps?: (SnapCandidate | undefined)[];
  lineChain?: {
    steps: {
      segmentId: string;
      start: Vec2;
      startPointId?: string;
      rawStart?: Vec2;
      snap?: SnapCandidate;
    }[];
    applied: number;
  };
  ids: string[];
  phase: 'setup' | 'selection' | 'points' | 'confirm';
  parameters: Record<string, string>;
  appearance?: GeometryEntity['appearance'];
  lineRole?: LayerRole;
}
