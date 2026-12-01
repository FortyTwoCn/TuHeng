import type { GeometryDocument } from '@tuheng/contracts';
import { AxisTools } from './AxisTools';
import { LineRelationPanel } from './LineRelationPanel';
import type { AxisDraft } from '../commands/axis-command';
import type { EditorControls } from '../workspace/types';

export function ViewportProjection({
  controls,
  axis,
  setAxis,
  preview,
  clearPreview,
  accept,
}: {
  controls: EditorControls;
  axis: AxisDraft | null;
  setAxis: (draft: AxisDraft | null) => void;
  preview?: GeometryDocument;
  clearPreview: () => void;
  accept: (drawing: GeometryDocument) => GeometryDocument | undefined;
}) {
  const { document: doc, session, dispatch, readOnly } = controls;
  return (
    <>
      {session.construction && (
        <LineRelationPanel
          construction={session.construction}
          document={doc}
          dispatch={dispatch}
          validPreview={!!preview}
          confirm={() => {
            if (preview) accept(preview);
          }}
          clearPreview={clearPreview}
        />
      )}
      {!readOnly && axis && (
        <AxisTools
          doc={doc}
          axis={axis}
          change={setAxis}
          close={() => {
            setAxis(null);
            dispatch({ type: 'patch', patch: { panel: null } });
          }}
        />
      )}
    </>
  );
}
