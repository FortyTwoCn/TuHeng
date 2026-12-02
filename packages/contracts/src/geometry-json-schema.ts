import { z } from 'zod';
import { GeometryDocument } from './geometry';

export function geometryDocumentJsonSchema() {
  // 跨对象校验由运行时处理，JSON Schema 直接展示文档的字段约束。
  const fields = z.strictObject(GeometryDocument.shape);
  return {
    ...z.toJSONSchema(fields, {
      target: 'draft-2020-12',
      reused: 'ref',
    }),
    title: '图衡 CAD 图纸 3.0',
    description:
      '单位为毫米，角度为度。保留已有图纸的视图、图层及对象 ID。跨对象引用、教学权限和几何有效性由图衡导入时验证。',
  };
}
