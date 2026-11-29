import { useLayoutEffect, useRef, type RefObject } from 'react';
import { geometryDocumentJsonSchema, type GeometryDocument } from '@tuheng/contracts';
import {
  serializeGeometryDocument,
  formatGeometryError,
  exportSheetSvg,
  exportGeometryNarrative,
  exportDocumentToDxf,
  readGeometryJson,
  parseGeometryDocument,
  importPenStroke,
} from '@tuheng/geometry-core';
import { downloadBlob } from './cad-download';
import { readDrawingFile } from './drawing-file-readers';

export type DrawingTextKind = 'json' | 'narrative' | 'svg' | 'dxf';

const drawingTextFormats = {
  json: { export: serializeGeometryDocument, mime: 'application/json', extension: 'json' },
  svg: { export: exportSheetSvg, mime: 'image/svg+xml', extension: 'svg' },
  dxf: { export: exportDocumentToDxf, mime: 'application/dxf', extension: 'dxf' },
  narrative: { export: exportGeometryNarrative, mime: 'text/plain', extension: 'txt' },
};

export function downloadDrawingText(
  doc: GeometryDocument,
  kind: DrawingTextKind,
  onExport?: (text: string, kind: DrawingTextKind) => void,
) {
  const format = drawingTextFormats[kind];
  const text = format.export(doc);
  onExport?.(text, kind);
  downloadBlob(new Blob([text], { type: format.mime }), `tuheng.${format.extension}`);
}

export function downloadDrawingSchema() {
  const text = JSON.stringify(geometryDocumentJsonSchema(), null, 2) + '\n';
  downloadBlob(
    new Blob([text], { type: 'application/schema+json' }),
    'tuheng.geometry.schema.json',
  );
}

type DrawingFileContext = {
  revision: object;
  readOnly: boolean;
  doc: GeometryDocument;
  activeView: string;
  role: 'student' | 'teacher';
  report: (message: string) => void;
  importStroke: (d: GeometryDocument) => GeometryDocument | undefined;
  replaceDocument: (d: GeometryDocument) => GeometryDocument | undefined;
  loaded: () => void;
};

export function DrawingFileInput({
  inputRef,
  ...context
}: DrawingFileContext & {
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const latest = useRef<DrawingFileContext>(null);
  const request = useRef(0);
  useLayoutEffect(() => {
    latest.current = context;
    return () => {
      latest.current = null;
    };
  }, [context]);
  const { readOnly } = context;
  const currentRequest = (ticket: number, started: DrawingFileContext) => {
    const current = latest.current;
    if (
      request.current !== ticket ||
      !current ||
      current.readOnly ||
      current.revision !== started.revision ||
      current.role !== started.role
    )
      return;
    return current;
  };
  return (
    <input
      ref={inputRef}
      className="geo-file-input"
      type="file"
      accept=".json,.zip,application/json,application/zip"
      tabIndex={-1}
      aria-label="加载几何 JSON"
      disabled={readOnly}
      onChange={async (e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        const started = latest.current;
        if (!file || !started || started.readOnly) return;
        const ticket = ++request.current;
        try {
          const packaged = file.name.toLowerCase().endsWith('.zip');
          const raw = await readDrawingFile(file);
          const current = currentRequest(ticket, started);
          if (!current) return;
          const data = readGeometryJson(raw);
          // 笔迹附加到当前图纸。完整 JSON 和 ZIP 使用同一契约校验。
          const stroke =
            !packaged &&
            data &&
            typeof data === 'object' &&
            'schemaVersion' in data &&
            data.schemaVersion === 'tuheng.stroke/1.0.0';
          const applied = stroke
            ? current.importStroke(
                importPenStroke(current.doc, data, current.activeView, current.role),
              )
            : current.replaceDocument(parseGeometryDocument(data));
          if (!applied) return;
          current.loaded();
          current.report('图纸已载入');
        } catch (error) {
          currentRequest(ticket, started)?.report(
            '加载失败，' + formatGeometryError(error, '文件内容无效'),
          );
        }
      }}
    />
  );
}
