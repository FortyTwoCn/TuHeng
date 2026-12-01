import {
  GEOMETRY_DOCUMENT_MAX_ENTITIES,
  GEOMETRY_DOCUMENT_VERSION,
  GeometryDocument,
  type EditorType,
} from '@tuheng/contracts';
import { clearEditable } from '../document/document-editing';
import { dxfInsert, readDxfBlocks } from './dxf-blocks';
import { materializeDxf, type DxfBatch } from './dxf-document';
import { groupDxfEntities, readDxfShapes, type DxfEntityRecord } from './dxf-entities';
import {
  DXF_MAX_ENTITIES,
  dxfAppData,
  dxfAppValue,
  dxfAxisLayer,
  dxfName,
  dxfNumber,
  dxfRecords,
  dxfUnitScale,
  parseDxfSections,
  UnsupportedDxfEntity,
  type DxfTags,
} from './dxf-format';
import { readDxfStyles } from './dxf-styles';
import { validDxfShape } from './dxf-shapes';
import { createDocument } from '../projections';
import { upgradeGeometryDocument } from '../sheet';
import { drawingLayer, withCorrectionLayer } from '../drafting-styles';

export interface DxfImportOptions {
  document?: GeometryDocument;
  editorType?: EditorType;
  role?: 'teacher' | 'student' | 'drawing' | 'standalone' | 'problem';
  mode?: 'merge' | 'replace';
  placement?: 'preserve' | 'center';
}

export interface DxfImportWarning {
  type: string;
  count: number;
  message: string;
}

export interface DxfImportReport {
  document: GeometryDocument;
  importedCount: number;
  createdEntityCount: number;
  ignoredCount: number;
  skippedAxisCount: number;
  warnings: DxfImportWarning[];
}

/** 先解析完整文件，再构造新文档。所有图元写到调用方有权编辑的图层。 */
export function importDxfToDocument(text: string, options: DxfImportOptions = {}): DxfImportReport {
  const source = options.document ?? createDocument(options.editorType ?? 'VHW_PROJECTION');
  const requestedRole = options.role ?? (options.document ? 'student' : 'drawing');
  const stem = drawingLayer(source, 'PROBLEM');
  const role =
    requestedRole === 'standalone'
      ? 'drawing'
      : requestedRole === 'drawing' && source.entities.some((e) => e.layerId === stem?.id)
        ? 'student'
        : requestedRole;
  const sections = parseDxfSections(text);
  const unitScale = dxfUnitScale(sections.get('HEADER') ?? []);
  const styleFor = readDxfStyles(sections.get('TABLES') ?? []);
  const model = sections.get('ENTITIES')!;
  if (model.length && model[0][0] !== 0) throw Error('DXF 的实体段缺少实体类型');
  const records = groupDxfEntities(dxfRecords(model));
  const batches: DxfBatch[] = [];
  const warnings = new Map<string, DxfImportWarning>();
  let ignoredCount = 0,
    skippedAxisCount = 0,
    shapeCount = 0;
  let blocks: ReturnType<typeof readDxfBlocks> | undefined,
    expandedCount = 0;
  function warn(type: string, message: string) {
    const key = type + '/' + message;
    const previous = warnings.get(key);
    warnings.set(key, { type, count: (previous?.count ?? 0) + 1, message });
  }
  function ignore(type: string, message: string) {
    ignoredCount++;
    warn(type, message);
  }
  function read(
    record: DxfEntityRecord,
    sourceIndex: number,
    parent?: Pick<ReturnType<typeof dxfInsert>, 'factor' | 'transform'> & {
      tags: DxfTags;
      layer: string;
    },
  ) {
    const { type, tags } = record;
    const declaredLayer = dxfName(tags, 8) ?? '0';
    const layer = declaredLayer === '0' && parent ? parent.layer : declaredLayer;
    if (layer === dxfAxisLayer) {
      skippedAxisCount++;
      return;
    }
    if (dxfNumber(tags, 67, 0) === 1) {
      ignore(type, '已跳过布局纸空间对象');
      return;
    }
    const metadata = dxfAppData(tags);
    try {
      if (type === 'INSERT' && !parent) {
        blocks ??= readDxfBlocks(sections.get('BLOCKS') ?? []);
        const { block, factor, transform } = dxfInsert(blocks, tags);
        if (!block.entities.length) ignore(type, '块内没有可读图元');
        for (const child of block.entities) {
          expandedCount += 1 + (child.vertices?.length ?? 0);
          if (expandedCount > DXF_MAX_ENTITIES) throw Error('展开后的块内图元超过 20,000');
          read(child, sourceIndex, { factor, transform, tags, layer });
        }
        return;
      }
      const native = readDxfShapes(record, metadata);
      const transformed = parent ? native.map(parent.transform) : native;
      const shapes = transformed.flatMap((s) => validDxfShape(s, unitScale) ?? []);
      if (!shapes.length) {
        ignore(type, '已忽略零长度或退化图元（最小长度 0.0001 mm）');
        return;
      }
      if (shapes.length < transformed.length) warn(type, '已滤除退化子边');
      shapeCount += shapes.length;
      if (shapeCount > GEOMETRY_DOCUMENT_MAX_ENTITIES) throw Error('转换图元数量超过图纸上限 2000');
      const width =
        type === 'LWPOLYLINE' ? dxfNumber(tags, 43, 0) * unitScale * (parent?.factor ?? 1) : 0;
      const style = styleFor(tags, metadata, layer, role, width, parent);
      if (style.layerRole === 'AI_CORRECTION' && (role === 'student' || role === 'problem')) {
        ignore(type, '此图纸的作图权限不包含 AI 纠错线');
        return;
      }
      batches.push({
        type,
        sourceIndex,
        shapes,
        style,
        frameHint: parent ? undefined : dxfAppValue(metadata, 'FRAME'),
      });
      if (type === 'HATCH') warn(type, '已提取剖面边界');
    } catch (error) {
      if (!(error instanceof UnsupportedDxfEntity))
        throw Error(`DXF ${type} 解析失败，${error instanceof Error ? error.message : '图元无效'}`);
      ignore(type, error.message);
    }
  }
  records.forEach((record, index) => read(record, index));
  let document = source,
    importedCount = 0,
    createdEntityCount = 0;
  if (batches.length) {
    const current = upgradeGeometryDocument(source);
    const prepared =
      options.mode === 'replace'
        ? clearEditable(current, role === 'student' ? 'student' : 'teacher', { preserveSurvivors: true })
        : current;
    const base = batches.some((batch) => batch.style.layerRole === 'AI_CORRECTION')
      ? withCorrectionLayer(prepared)
      : prepared;
    const { added, imported } = materializeDxf(
      base,
      batches,
      unitScale,
      options.placement === 'center',
      GEOMETRY_DOCUMENT_MAX_ENTITIES - base.entities.length,
      warn,
      skippedAxisCount > 0,
    );
    for (const batch of batches) if (!imported.has(batch)) ignore(batch.type, '无可导入的几何');
    if (added.length) {
      document = GeometryDocument.parse({
        ...base,
        schemaVersion: GEOMETRY_DOCUMENT_VERSION,
        entities: [...base.entities, ...added],
      });
      importedCount = new Set([...imported].map((batch) => batch.sourceIndex)).size;
      createdEntityCount = added.length;
    }
  }
  return {
    document,
    importedCount,
    createdEntityCount,
    ignoredCount,
    skippedAxisCount,
    warnings: [...warnings.values()],
  };
}
