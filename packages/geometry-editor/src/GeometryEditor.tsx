'use client';
import { forwardRef, useImperativeHandle } from 'react';
import { ConfirmationProvider } from '@tuheng/ui';
import { LayerRole, type EditorType, type GeometryDocument } from '@tuheng/contracts';
import {
  copyEntitiesFromReferenceDocument,
  editorRegistry,
  exportGeometryNarrative,
  formatGeometryError,
  localToSheet,
  serializeGeometryDocument,
} from '@tuheng/geometry-core';
import { useEditorFiles } from './files/EditorFiles';
import { EditorWorkspaceBody } from './workspace/EditorWorkspaceBody';
import { AnswerAuditStatus } from './modules/audit/AnswerAuditStatus';
import { useWorkspaceFeatures } from './modules/useWorkspaceFeatures';
import {
  useWorkspaceLayout,
  type WorkspaceMode,
  type WorkspaceModules,
} from './modules/useWorkspaceLayout';
import { useEditorDocumentSession } from './document/useEditorDocumentSession';
import { useEditorChrome } from './workspace/useEditorChrome';
import { useEditorCommands } from './commands/useEditorCommands';
import { EditorHeader, EditorFooter } from './workspace/controls/EditorChromeControls';
import { workspaceShortcuts } from './workspace/workspace-shortcuts';
import type { DrawingTextKind } from './files/DrawingFiles';
import './styles.css';

export interface GeometryEditorHandle {
  getDocument: () => GeometryDocument;
  exportJSON: () => string;
  exportNarrative: () => string;
  undo: () => void;
  redo: () => void;
  fitToContent: () => void;
  focusCanvas: () => void;
  showAudit: (checkId?: string) => void;
}

export interface GeometryEditorProps {
  standalone?: boolean;
  documentName?: string;
  onEditorTypeChange?: (type: EditorType) => void;
  editorType?: EditorType;
  value?: unknown;
  defaultValue?: unknown;
  onChange?: (doc: GeometryDocument) => void | false;
  role?: 'teacher' | 'student';
  questionAuthoring?: boolean;
  readOnly?: boolean;
  problemDocument?: GeometryDocument;
  independentAnswer?: boolean;
  showAnswerAudit?: boolean;
  highlightedEntityIds?: string[];
  correctionEntityIds?: string[];
  onExport?: (text: string, kind: DrawingTextKind) => void;
  workspaceMode?: WorkspaceMode;
  autoPreviewSolid?: boolean;
  solidPreviewDocument?: GeometryDocument;
  referenceInitiallyOpen?: boolean;
  enabledModules?: WorkspaceModules;
  referenceDocument?: GeometryDocument | null;
  referenceTitle?: string;
}

export const GeometryEditor = forwardRef<GeometryEditorHandle, GeometryEditorProps>(
  function GeometryEditor(props, ref) {
    return (
      <ConfirmationProvider>
        <GeometryEditorContent {...props} ref={ref} />
      </ConfirmationProvider>
    );
  },
);

const GeometryEditorContent = forwardRef<GeometryEditorHandle, GeometryEditorProps>(
  function GeometryEditorContent(
    {
      standalone = false,
      documentName,
      onEditorTypeChange,
      editorType = 'VHW_PROJECTION',
      value,
      defaultValue,
      onChange,
      role: hostRole = 'student',
      questionAuthoring = false,
      readOnly = false,
      problemDocument,
      independentAnswer,
      showAnswerAudit = false,
      highlightedEntityIds = [],
      correctionEntityIds,
      onExport,
      workspaceMode = 'drafting',
      autoPreviewSolid = false,
      solidPreviewDocument,
      referenceInitiallyOpen = false,
      enabledModules,
      referenceDocument,
      referenceTitle,
    },
    ref,
  ) {
    const standaloneDrawing = standalone && !problemDocument;
    const role = standaloneDrawing ? 'teacher' : hostRole;
    const initialLineRole = questionAuthoring && role === 'teacher' ? 'PROBLEM' : 'ANSWER';
    const lineRoles: readonly LayerRole[] =
      role === 'teacher' && !questionAuthoring ? LayerRole.options : [initialLineRole];
    const layout = useWorkspaceLayout(
      workspaceMode,
      enabledModules,
      readOnly,
      referenceInitiallyOpen,
    );
    const locked = readOnly || layout.editingLocked;
    const model = useEditorDocumentSession({
      editorType,
      value,
      defaultValue,
      onChange,
      role,
      readOnly,
      locked,
      problemDocument,
      independentAnswer,
    });
    const {
      drawing,
      doc,
      workspace,
      session,
      dispatch,
      report,
      commit,
      replace,
      undo,
      redo,
      activeView,
      selected,
      select,
      resetCommand,
      resetSelection,
    } = model;
    const { parsed, fingerprint, revision } = drawing;
    const { expanded, tool } = session;
    const chrome = useEditorChrome(doc, initialLineRole);
    const { root, settings, appearance, fit, toggle } = chrome;
    const features = useWorkspaceFeatures({
      doc,
      drawingRevision: revision,
      autoPreviewSolid,
      solidPreviewDocument: readOnly ? solidPreviewDocument : undefined,
      layout,
      readOnly,
      selected,
      commit,
      report,
      resetCommand,
      referenceDocument,
      referenceTitle,
      showAnswerAudit,
    });
    const { animation, audit, solid, reference } = features;
    function showAudit(checkId?: string) {
      layout.openAudit(true);
      if (!checkId) return;
      audit.select(checkId);
      const check = audit.report?.checks.find((item) => item.id === checkId);
      if (!check?.entityIds.length && !check?.markers.length) return;
      layout.setPane('sheet');
      if (!check.markers.length) return fit();
      const points = check.markers.map((m) => localToSheet(doc, m.viewId, m.position));
      const xs = points.map((p) => p.x),
        ys = points.map((p) => p.y);
      const x = Math.min(...xs) - 10,
        y = Math.min(...ys) - 10;
      chrome.requestFit({
        x,
        y,
        width: Math.max(...xs) - x + 10,
        height: Math.max(...ys) - y + 10,
      });
    }
    useImperativeHandle(ref, () => ({
      getDocument: () => doc,
      exportJSON: () => serializeGeometryDocument(doc),
      exportNarrative: () => exportGeometryNarrative(doc),
      undo,
      redo,
      fitToContent: fit,
      focusCanvas: chrome.focusCanvas,
      showAudit,
    }));
    const commands = useEditorCommands({
      doc,
      fingerprint,
      role,
      locked,
      activity: workspace.activity,
      session,
      dispatch,
      activeView,
      selected,
      select,
      commit,
      undo,
      report,
      chrome,
    });
    const { cad, runCommand, deleteSelection, copySelection } = commands;
    const files = useEditorFiles({
      drawing,
      standaloneDrawing,
      questionAuthoring,
      chrome,
      role,
      readOnly,
      activeView,
      report,
      commit,
      onExport,
      loaded(format) {
        resetSelection();
        features.resetAfterLoad();
        if (format === 'drawing') fit();
      },
      inspect: () => dispatch({ type: 'patch', patch: { panel: 'file' } }),
      importReference: layout.canReference
        ? (file) => {
            layout.openReference();
            void reference.load(file);
          }
        : undefined,
    });
    function changeMode(next: WorkspaceMode) {
      if (next === layout.mode) return;
      features.resetTeachingInteraction();
      layout.changeMode(next);
    }
    function copyReference(source: GeometryDocument, ids: string[]) {
      if (locked) return;
      try {
        const current = chrome.camera.current ?? undefined;
        const result = copyEntitiesFromReferenceDocument(source, doc, ids, {
          role,
          activeViewId: activeView,
          visibleBounds: current,
        });
        const applied = commit(result.document, '复制参考图元');
        if (!applied) return;
        resetCommand();
        select(result.selectedIds);
        layout.setPane('sheet');
        const { bounds } = result;
        if (
          !current ||
          bounds.x < current.x ||
          bounds.y < current.y ||
          bounds.x + bounds.width > current.x + current.width ||
          bounds.y + bounds.height > current.y + current.height
        )
          chrome.requestFit(bounds);
        requestAnimationFrame(chrome.focusCanvas);
        report(`已复制 ${result.selectedIds.length} 个对象到主画框，可直接拖动摆放`);
      } catch (error) {
        report('复制参考图元失败，' + formatGeometryError(error, '图元内容无效'));
      }
    }
    if (!parsed.success)
      return (
        <div role="alert">
          几何文档加载失败。
          {formatGeometryError(parsed.error, '图纸内容无效')}
        </div>
      );
    const linked = doc.projectionGroups
      .filter((group) => group.entityIds.some((id) => selected.includes(id)))
      .flatMap((group) => group.entityIds);
    const view = {
      ...settings,
      document: doc,
      cad,
      appearance,
      lineRole: chrome.drawingDefaults.lineRole,
      lineRoles,
      axisAuthorRole: standaloneDrawing ? ('student' as const) : role,
      revision,
      viewId: activeView,
      replace,
      onCameraChange: chrome.updateCamera,
      cursorStatusRef: chrome.cursorStatusRef,
      gridSpacing: doc.settings.grid,
      focusKey: chrome.focusKey,
      role,
      readOnly: locked,
      tool: layout.playback ? ('pan' as const) : tool,
      selected: layout.playback ? [] : selected,
      select: (ids: string[]) => {
        solid.selectFace(undefined);
        select(ids);
      },
      commit,
      report,
      skipSnap: chrome.skipSnap,
      consumeSnap: () => chrome.setSkipSnap(false),
      ruler: layout.playback ? { ...chrome.ruler, visible: false } : chrome.ruler,
      onRulerChange: chrome.setRuler,
      zoom: chrome.zoom,
      fit: chrome.cameraFit,
      highlighted: [
        ...highlightedEntityIds,
        ...linked,
        ...solid.linked2D,
        ...(audit.selected?.entityIds ?? []),
      ],
      linkedSpans: solid.linkedSpans,
      correctionEntityIds,
      playback: animation.playback.presentation,
      auditCheck: audit.selected,
      hoverEntity: layout.showSolid && solid.scene && solid.link ? solid.hoverEntity : undefined,
      fitTeachingViewport: layout.mode === 'teaching' || layout.showAudit || layout.docked,
      session: layout.playback ? { ...session, construction: null, panel: null } : session,
      dispatch,
      runCommand,
      deleteSelection,
      copySelection,
    };
    return (
      <>
        {showAnswerAudit && audit.report && (
          <AnswerAuditStatus
            report={audit.report}
            pending={solid.pending && !features.separateSolid}
            error={features.separateSolid ? undefined : solid.error}
            locate={showAudit}
          />
        )}
        <div
          ref={root}
          data-workspace-ready={chrome.ready}
          inert={!chrome.ready}
          className={`geometry-editor ${standalone ? 'geo-standalone' : ''} ${expanded ? 'geo-expanded' : ''} ${settings.inputLayout === 'touch' || (settings.inputLayout === 'auto' && chrome.touch) ? 'geo-touch' : ''}`}
          data-workspace-mode={layout.mode}
          data-input-layout={settings.inputLayout}
          data-theme={settings.theme}
          onPointerUp={(event) => {
            // 混合输入先完成画布手势，再更新工具栏尺寸。
            if (event.target instanceof Element && event.target.closest('.geo-view > svg'))
              chrome.setTouch(event.pointerType === 'touch' || event.pointerType === 'pen');
          }}
          tabIndex={0}
          aria-label={`${editorRegistry[doc.editorType].name}编辑器`}
          onKeyDown={workspaceShortcuts({
            playback: layout.playback,
            animation: animation.playback,
            exitTeaching: () => changeMode('drafting'),
            session,
            dispatch,
            commands,
            selected,
            select,
            undo,
            redo,
            toggle,
            focusCanvas: chrome.focusCanvas,
          })}
        >
          <EditorHeader
            model={model}
            chrome={chrome}
            commands={commands}
            role={role}
            lineRoles={lineRoles}
            readOnly={readOnly}
            locked={locked}
            layout={layout}
            changeMode={changeMode}
            standalone={standalone}
            documentName={documentName}
            onEditorTypeChange={onEditorTypeChange}
            fileActions={{ ...files.actions, ...animation.files }}
          />
          {files.controls}
          {animation.fileControls}
          <EditorWorkspaceBody
            viewport={view}
            commands={commands}
            layout={layout}
            features={features}
            theme={settings.theme}
            readOnly={readOnly}
            loadReference={() => files.actions.loadReference?.()}
            copyReference={copyReference}
          />
          <EditorFooter
            model={model}
            chrome={chrome}
            commands={commands}
            role={role}
            readOnly={readOnly}
            locked={locked}
            problemDocument={problemDocument}
            importJson={files.actions.importJson}
          />
        </div>
      </>
    );
  },
);
