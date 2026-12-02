import { SaxesParser } from 'saxes';

const namespace = 'http://www.w3.org/2000/svg';
const tags = new Set(
  'svg g path line polyline polygon rect circle ellipse text tspan defs marker clipPath linearGradient stop title desc'.split(
    ' ',
  ),
);
const numbers = /^[-+.\dEe,\s]+$/;
const localRef = /^url\(\s*#[a-zA-Z_][\w.-]*\s*\)$/;
const paints = /^(?:#[a-f\d]{3,8}|[a-zA-Z]+|(?:rgb|rgba|hsl|hsla)\([\d.,%\s]+\))$/i;
const coordinates = new Set(
  'x y x1 y1 x2 y2 cx cy r rx ry width height dx dy refX refY markerWidth markerHeight offset stroke-width stroke-dashoffset opacity stroke-opacity fill-opacity stop-opacity font-size stroke-miterlimit'.split(
    ' ',
  ),
);
const keywords = new Set(
  'fill-rule clip-rule stroke-linecap stroke-linejoin text-anchor dominant-baseline font-weight font-style markerUnits gradientUnits clipPathUnits vector-effect preserveAspectRatio'.split(
    ' ',
  ),
);
const styleProperties = new Set(
  'fill stroke color stop-color fill-rule clip-rule stroke-linecap stroke-linejoin stroke-width stroke-dasharray stroke-dashoffset opacity stroke-opacity fill-opacity stop-opacity font-size font-weight text-anchor dominant-baseline'.split(
    ' ',
  ),
);
const escaped = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

function validAttribute(key: string, value: string): boolean {
  if (coordinates.has(key)) return /^[-+.\dEe,%\s]+$/.test(value);
  if (keywords.has(key)) return /^[\w -]+$/.test(value);
  if (['stroke', 'fill', 'stop-color', 'color'].includes(key))
    return paints.test(value) || localRef.test(value);
  if (['clip-path', 'marker-start', 'marker-mid', 'marker-end'].includes(key))
    return localRef.test(value) || value === 'none';
  if (key === 'd') return /^[MLHVCSQTAZmlhvcsqtazEe\d+.,\s-]+$/.test(value);
  if (key === 'points' || key === 'stroke-dasharray')
    return numbers.test(value) || (key === 'stroke-dasharray' && value === 'none');
  if (key === 'id') return /^[a-zA-Z_][\w.-]*$/.test(value);
  if (key === 'transform' || key === 'gradientTransform') {
    const operation = /\s*(?:translate|scale|rotate|matrix|skewX|skewY)\([-+.\dEe,\s]+\)/gy;
    while (operation.exec(value)) if (operation.lastIndex === value.length) return true;
    return false;
  }
  if (key === 'orient')
    return value === 'auto' || value === 'auto-start-reverse' || numbers.test(value);
  if (key === 'viewBox') {
    const parts = value.split(/\s*,\s*|\s+/);
    const n = parts.map(Number);
    return (
      parts.length === 4 &&
      parts.every((p) => /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(p)) &&
      n.every(Number.isFinite) &&
      n[2] > 0 &&
      n[3] > 0
    );
  }
  return false;
}

export const QUESTION_SVG_MAX_BYTES = 200 * 1024;

/** Parse XML and serialize a new SVG from allowed nodes and typed presentation attributes. */
export function sanitizeQuestionSvg(input: string) {
  if (
    input.length > QUESTION_SVG_MAX_BYTES ||
    new TextEncoder().encode(input).length > QUESTION_SVG_MAX_BYTES
  )
    throw new Error('SVG 超过 200 KB');
  const output: string[] = [],
    stack: (string | null)[] = [],
    warnings = new Set<string>();
  const parser = new SaxesParser({ xmlns: true });
  const invalid = () => {
    throw new Error('SVG XML 无效或包含禁用的声明');
  };
  parser.on('error', invalid);
  parser.on('doctype', invalid);
  parser.on('processinginstruction', invalid);
  parser.on('opentag', (tag) => {
    const root = !stack.length;
    if (stack.length >= 80) throw new Error('SVG 嵌套过深');
    if (root && (tag.name !== 'svg' || (tag.uri && tag.uri !== namespace))) invalid();
    if ((!root && !stack.at(-1)) || !tags.has(tag.name) || (tag.uri && tag.uri !== namespace)) {
      stack.push(null);
      warnings.add('已移除未获准的 SVG 元素');
      return;
    }
    const attrs = new Map<string, string>();
    if (root) attrs.set('xmlns', namespace);
    for (const attr of Object.values(tag.attributes)) {
      if (attr.name === 'xmlns') continue;
      const value = attr.value.trim();
      if (attr.name === 'style') {
        for (const rule of value.split(';').filter(Boolean)) {
          const [k, v, ...rest] = rule.split(':').map((s) => s.trim());
          if (!rest.length && v && styleProperties.has(k) && validAttribute(k, v)) attrs.set(k, v);
          else warnings.add('已移除未获准的 SVG 样式');
        }
      } else if (validAttribute(attr.name, value)) attrs.set(attr.name, value);
      else warnings.add('已移除未获准的 SVG 属性');
    }
    if (root && !attrs.has('viewBox')) throw new Error('SVG 需要有效的 viewBox');
    output.push(
      '<' + tag.name + [...attrs].map(([k, v]) => ' ' + k + '="' + escaped(v) + '"').join('') + '>',
    );
    stack.push(tag.name);
  });
  const addText = (s: string) => {
    if (['text', 'tspan', 'title', 'desc'].includes(stack.at(-1) ?? '')) output.push(escaped(s));
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', () => {
    const tag = stack.pop();
    if (tag) output.push('</' + tag + '>');
  });
  parser.write(input).close();
  const svg = output.join('');
  if (new TextEncoder().encode(svg).length > QUESTION_SVG_MAX_BYTES)
    throw new Error('SVG 超过 200 KB');
  return { svg, warnings: [...warnings] };
}
