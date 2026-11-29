/* 对象属性保留原始字符串供输入，确认时交给核心参数校验和正式文档事务。 */
import { useMemo, useState } from 'react';
import type { GeometryDocument, GeometryEntity } from '@tuheng/contracts';
import { formatGeometryError, propertyValues } from '@tuheng/geometry-core';

export function usePropertyDraft({
  doc,
  entity,
  commit,
  report,
}: {
  doc: GeometryDocument;
  entity?: GeometryEntity;
  commit: (doc: GeometryDocument) => void;
  report: (message: string) => void;
}) {
  const initial = useMemo(() => (entity ? propertyValues(doc, entity) : {}), [doc, entity]);
  const signature = JSON.stringify([entity?.id, initial]);
  const [base, setBase] = useState(signature);
  const [values, setValues] = useState(initial);
  const [error, setError] = useState('');
  if (base !== signature) {
    setBase(signature);
    setValues(initial);
    setError('');
  }

  function reset() {
    setValues(initial);
    setError('');
  }
  function run(operation: () => GeometryDocument) {
    try {
      commit(operation());
      setError('');
    } catch (error) {
      const message = formatGeometryError(error, '无法更新对象属性');
      setError(message);
      report(message);
    }
  }
  function change(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }
  return { values, error, reset, run, change };
}
