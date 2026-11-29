import {
  BookOpen,
  FileJson,
  FileText,
  Film,
  FolderOpen,
  Image,
  Package,
  ScanLine,
  Upload,
} from 'lucide-react';
import { EditorPopover } from './EditorPopover';
import { WorkspaceAction } from './WorkspaceAction';
import type { ConstructionFileActions } from '../../modules/animation/AnimationNarrationModule';

export type WorkspaceFileActions = Record<
  | 'importJson'
  | 'importDxf'
  | 'json'
  | 'dxf'
  | 'schema'
  | 'svg'
  | 'png'
  | 'viewPng'
  | 'zip'
  | 'narrative'
  | 'inspect',
  () => void
> &
  ConstructionFileActions & { loadReference?: () => void };

export function WorkspaceFileMenu({
  fileActions,
  readOnly,
}: {
  fileActions: WorkspaceFileActions;
  readOnly: boolean;
}) {
  return (
    <EditorPopover
      label="文件"
      buttonClass="cad-action cad-file-trigger"
      trigger={
        <>
          <FolderOpen size={17} />
          <span>文件</span>
        </>
      }
    >
      <WorkspaceAction
        label="打开 JSON 或图纸包 ZIP"
        icon={Upload}
        onClick={fileActions.importJson}
        disabled={readOnly}
      />
      {!readOnly && (
        <WorkspaceAction label="导入 DXF" icon={Upload} onClick={fileActions.importDxf} />
      )}
      {fileActions.loadReference && (
        <WorkspaceAction label="加载参考图纸" icon={BookOpen} onClick={fileActions.loadReference} />
      )}
      <WorkspaceAction label="导出 JSON" icon={FileJson} onClick={fileActions.json} />
      <WorkspaceAction label="导出 DXF" icon={ScanLine} onClick={fileActions.dxf} />
      <WorkspaceAction label="下载图纸 JSON Schema" icon={FileJson} onClick={fileActions.schema} />
      <WorkspaceAction label="导出展开图 SVG" icon={ScanLine} onClick={fileActions.svg} />
      <WorkspaceAction label="下载预览 PNG" icon={Image} onClick={fileActions.png} />
      <WorkspaceAction label="下载当前视图 PNG" icon={Image} onClick={fileActions.viewPng} />
      <WorkspaceAction label="下载图纸包 ZIP" icon={Package} onClick={fileActions.zip} />
      <WorkspaceAction
        label="导入动画 JSON"
        icon={Upload}
        onClick={fileActions.importAnimation}
        disabled={readOnly}
      />
      <WorkspaceAction label="导出动画 JSON" icon={Film} onClick={fileActions.animation} />
      <WorkspaceAction
        label="下载动画 JSON Schema"
        icon={FileJson}
        onClick={fileActions.animationSchema}
      />
      <WorkspaceAction label="导出关系描述" icon={FileText} onClick={fileActions.narrative} />
      <WorkspaceAction label="查看文档" icon={FileJson} onClick={fileActions.inspect} />
    </EditorPopover>
  );
}
