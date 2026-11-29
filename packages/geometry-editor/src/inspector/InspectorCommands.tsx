import { ConnectionTools } from './ConnectionTools';
import { commandRegistry, contextCommandAvailable } from '../commands/commands';
import type { GeometryEntity, GeometryTargetRef } from '@tuheng/contracts';
import type { EditorControls } from '../workspace/types';
import type { InspectorSelection } from './inspector-selection';

export function InspectorCommands({
  controls: p,
  entity,
  target: ref,
  selection,
}: {
  controls: EditorControls;
  entity?: GeometryEntity;
  target: GeometryTargetRef;
  selection: InspectorSelection;
}) {
  const { document: doc } = p;
  const { cap, many, deleteReason, copyReason } = selection;
  const command = (
    id:
      | 'construct-parallel'
      | 'construct-perpendicular'
      | 'relation-parallel'
      | 'relation-perpendicular',
  ) => {
    const entry = commandRegistry.find((c) => c.id === id);
    return entry && contextCommandAvailable(entry, doc, p.selected, p.role, p.readOnly) ? (
      <button type="button" key={id} onClick={() => p.runCommand(id)}>
        {entry.name}
      </button>
    ) : null;
  };

  return (
    <>
      {cap.referenceable &&
        !p.readOnly &&
        (!entity || ['line', 'segment'].includes(entity.kind)) && (
          <div className="geo-context-actions">
            {command('construct-parallel')}
            {command('construct-perpendicular')}
          </div>
        )}
      {many && !p.readOnly && (
        <div className="geo-context-actions">
          {command('relation-parallel')}
          {command('relation-perpendicular')}
        </div>
      )}
      {!entity &&
        ref.kind !== 'origin' &&
        !p.readOnly &&
        doc.editorType !== 'ISOMETRIC' &&
        doc.editorType !== 'OBLIQUE_DIMETRIC' && (
          <button type="button" onClick={() => p.runCommand('new-axis')}>
            新增投影轴
          </button>
        )}
      {(deleteReason || copyReason) && <p>{deleteReason || copyReason}</p>}
      {entity && !p.readOnly && (
        <ConnectionTools
          doc={doc}
          selected={p.selected}
          role={p.role}
          commit={p.commit}
          report={p.report}
        />
      )}
    </>
  );
}
