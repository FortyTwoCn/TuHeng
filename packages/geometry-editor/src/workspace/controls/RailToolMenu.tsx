import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CAD_COMMANDS } from '@tuheng/geometry-core';
import { commandRegistry, commandUnavailable } from '../../commands/commands';
import { EditorPopover } from './EditorPopover';
import type { CadId } from '../../commands/useCadCommand';
import { WorkspaceAction } from './WorkspaceAction';
import { toolIcons, shortToolNames, type RailId, type RailControls } from './rail-tools';

export function ToolButton({
  id,
  controls,
  fullName = false,
}: {
  id: RailId;
  controls: RailControls;
  fullName?: boolean;
}) {
  const definition = commandRegistry.find((command) => command.id === id);
  const cad = CAD_COMMANDS.find((command) => command.id === id);
  const reason = definition
    ? commandUnavailable(definition, controls.readOnly, controls.editorType)
    : controls.readOnly
      ? '当前图纸只读'
      : undefined;
  const name = id === 'segment' ? '直线' : (definition?.name ?? cad?.name ?? id);
  return (
    <WorkspaceAction
      variant="tool"
      icon={toolIcons[id]}
      data-command={id}
      data-cad-id={id}
      disabled={!!reason}
      title={reason ?? name}
      label={name}
      pressed={controls.active === id}
      onClick={() => {
        if (definition) controls.run(definition.id);
        else if (cad) controls.start(cad.id);
      }}
      caption={fullName ? name : (shortToolNames[id] ?? name)}
    />
  );
}

export function ToolList({
  ids,
  controls,
  fullName,
}: {
  ids: readonly RailId[];
  controls: RailControls;
  fullName?: boolean;
}) {
  return (
    <div className="cad-tool-grid">
      {ids.map((id) => (
        <ToolButton key={id} id={id} controls={controls} fullName={fullName} />
      ))}
    </div>
  );
}

function SelectionChoices({ controls }: { controls: RailControls }) {
  const modes = [
    ['replace', '替换选集'],
    ['add', '加选'],
    ['remove', '减选'],
  ] as const;
  return (
    <div className="cad-choice-list">
      {modes.map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          data-command={'selection-' + mode}
          aria-pressed={controls.selectionMode === mode}
          onClick={() => {
            controls.setSelectionMode(mode);
            controls.run('select');
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
export function ToolGroup({
  label,
  ids,
  controls,
  icon: Icon,
}: {
  label: string;
  ids: RailId[];
  controls: RailControls;
  icon: LucideIcon;
}) {
  return (
    <EditorPopover
      label={label}
      trigger={
        <>
          <Icon size={16} aria-hidden="true" />
          <span>{label}</span>
        </>
      }
      buttonClass="cad-rail-more"
    >
      <ToolList ids={ids} controls={controls} fullName />
    </EditorPopover>
  );
}
export function FamilyTool({
  label,
  ids,
  controls,
}: {
  label: string;
  ids: CadId[];
  controls: RailControls;
}) {
  const [chosen, setChosen] = useState(ids[0]);
  return (
    <div className="cad-family-tool">
      <ToolButton id={chosen} controls={controls} />
      <EditorPopover
        label={label}
        trigger={<span>{label}</span>}
        buttonClass="cad-rail-more cad-family-more"
      >
        <ToolList
          ids={ids}
          controls={{
            ...controls,
            start: (id) => {
              setChosen(id);
              controls.start(id);
            },
          }}
          fullName
        />
      </EditorPopover>
    </div>
  );
}

export function SelectionTool({ controls }: { controls: RailControls }) {
  return (
    <div className="cad-family-tool">
      <ToolButton id="select" controls={controls} />
      <EditorPopover
        label="选择方式"
        trigger={<span>选集</span>}
        buttonClass="cad-rail-more cad-family-more"
      >
        <ToolList ids={['pan', 'box']} controls={controls} fullName />
        <SelectionChoices controls={controls} />
      </EditorPopover>
    </div>
  );
}
