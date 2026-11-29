export type JsonIssue = {
  code: string;
  path: PropertyKey[];
  message: string;
  expected?: string;
  keys?: string[];
};

const chinese = /[\u3400-\u9fff]/;

function jsonPath(parts: PropertyKey[]) {
  return parts.reduce<string>((path, part) => {
    if (typeof part === 'number') return `${path}[${part}]`;
    const key = String(part);
    return /^[\w$]+$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
  }, '$');
}

export function formatJsonIssue(issue: JsonIssue) {
  if (issue.code === 'unrecognized_keys' && Array.isArray(issue.keys))
    return issue.keys.map((key) => `${jsonPath([...issue.path, key])} 字段未定义`).join('；');
  const location = jsonPath(issue.path);
  const types: Record<string, string> = {
    string: '字符串',
    number: '数字',
    int: '整数',
    array: '数组',
    object: '对象',
  };
  const details: Record<string, string> = {
    invalid_type: issue.message.endsWith('received undefined')
      ? '缺少必填字段'
      : `应为${types[issue.expected ?? ''] ?? '正确的数据类型'}`,
    invalid_value: '值不在契约允许的范围内，请核对版本或可选值',
    invalid_format: '字段格式无效，请按 Schema 填写',
    invalid_union: '数据结构或对象类型不符合图纸格式',
    too_small: '值或长度小于允许下限，请核对 Schema',
    too_big: '值或长度超过允许上限，请核对 Schema',
  };
  const detail = details[issue.code];
  const message = chinese.test(issue.message) ? issue.message : '字段校验失败，请检查输入';
  return `${location} ${typeof detail === 'string' ? detail : message}`;
}

export function formatGeometryIssues(issues: readonly JsonIssue[]) {
  return [
    ...new Set(
      issues.slice(0, 3).map((issue) => {
        if (!issue.path.length && issue.code === 'custom' && chinese.test(issue.message))
          return issue.message;
        return formatJsonIssue(issue);
      }),
    ),
  ].join('；');
}

export function formatGeometryError(error: unknown, fallback = '几何操作失败') {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  let issues = error && typeof error === 'object' && 'issues' in error ? error.issues : undefined;
  if (!issues && message.trimStart().startsWith('[')) {
    try {
      issues = JSON.parse(message);
    } catch {
      return fallback;
    }
  }
  if (Array.isArray(issues)) {
    return (
      formatGeometryIssues(
        issues.filter(
          (issue) =>
            issue &&
            typeof issue.code === 'string' &&
            typeof issue.message === 'string' &&
            Array.isArray(issue.path),
        ),
      ) || fallback
    );
  }
  if (chinese.test(message) && !message.trimStart().startsWith('[')) return message;
  return fallback;
}
