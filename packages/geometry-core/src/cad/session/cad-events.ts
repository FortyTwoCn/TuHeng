import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import type { CadSession } from './cad-session-types';
import type { SnapCandidate } from '../../snapping/snap-types';

export type CadEvent =
  | {
      type: 'point';
      position: Vec2;
      rawPosition?: Vec2;
      entityId?: string;
      viewId?: string;
      hiddenLayers?: readonly string[];
      snap?: SnapCandidate;
    }
  | { type: 'input'; value: string }
  | { type: 'stamp'; position: Vec2 }
  | { type: 'parameters'; values: Record<string, string> }
  | { type: 'confirm' | 'back' }
  | { type: 'cancel'; exit?: boolean };
export interface CadStepResult {
  session: CadSession | null;
  document?: GeometryDocument;
  unsnapped?: GeometryDocument;
  undoLine?: true;
  message: string;
}
