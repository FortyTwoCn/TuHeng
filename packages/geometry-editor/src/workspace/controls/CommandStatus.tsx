import { Check, CornerUpLeft, X } from 'lucide-react';
import { CAD_COMMANDS, cadPrompt } from '@tuheng/geometry-core';
import { CommandParameters, CommandSetup } from '../../commands/CommandParameters';
import type { CadController } from '../../commands/useCadCommand';
import { WorkspaceAction } from './WorkspaceAction';

export interface CommandStatusProps {
  cad: CadController;
  focusCanvas: () => void;
  viewName: string;
  toolName: string;
  message: string;
}

export function CommandStatus(p: CommandStatusProps) {
  const session = p.cad.session;
  const label = CAD_COMMANDS.find((c) => c.id === session?.commandId)?.name ?? p.toolName;
  return (
    <div
      className="cad-command-state"
      role={session ? 'region' : undefined}
      aria-label={session ? 'CAD 命令' : undefined}
      data-setup={session?.phase === 'setup' || undefined}
    >
      <strong>{label}</strong>
      <span className="cad-step-message" role="status" title={p.message}>
        {p.message || (session ? cadPrompt(session) : '')}
      </span>
      {session?.phase === 'setup' ? (
        <CommandSetup key={session.prefix} cad={p.cad} />
      ) : (
        session && (
          <div className="cad-steps">
            <CommandParameters key={session.commandId} cad={p.cad} viewName={p.viewName} />
            <WorkspaceAction
              label="退一步"
              icon={CornerUpLeft}
              onClick={() => {
                p.cad.send({ type: 'back' });
                p.focusCanvas();
              }}
            />
            <WorkspaceAction
              label="取消"
              icon={X}
              onClick={() => {
                p.cad.send({ type: 'cancel', exit: true });
                p.focusCanvas();
              }}
            />
            <WorkspaceAction
              label="完成"
              icon={Check}
              className="cad-accept"
              onClick={() => {
                p.cad.send({ type: 'confirm' });
                p.focusCanvas();
              }}
            />
          </div>
        )
      )}
    </div>
  );
}
