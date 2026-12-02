import { z } from 'zod';

type Schema = z.core.JSONSchema.JSONSchema;
type Node = Schema | boolean;

// Native structured output requires a closed object and a value for every property.
// Keep the business schema separately so omitted fields and meaningful nulls round-trip.
function nativeSchema(node: Node): Schema {
  if (typeof node === 'boolean') return node ? {} : { not: {} };
  const out = { ...node };
  if (out.$defs)
    out.$defs = Object.fromEntries(Object.entries(out.$defs).map(([k, s]) => [k, nativeSchema(s)]));
  const variants = out.oneOf ?? out.anyOf;
  if (variants) {
    delete out.oneOf;
    out.anyOf = variants.map(nativeSchema);
  }
  if (out.properties) {
    const required = new Set(out.required);
    const properties: NonNullable<Schema['properties']> = Object.fromEntries(
      Object.entries(out.properties).map(([k, s]) => [
        k,
        required.has(k) ? nativeSchema(s) : { anyOf: [nativeSchema(s), { type: 'null' as const }] },
      ]),
    );
    out.properties = properties;
    out.required = Object.keys(properties);
    out.additionalProperties = false;
  }
  if (out.prefixItems) {
    const tuple = out.prefixItems;
    out.items = { anyOf: tuple.map(nativeSchema) };
    out.minItems = out.maxItems = tuple.length;
    delete out.prefixItems;
  } else if (out.items && !Array.isArray(out.items)) out.items = nativeSchema(out.items);
  delete out.$schema;
  delete out.default;
  return out;
}
export function questionOutputSchema(contract: z.ZodType, native: boolean) {
  const original = z.toJSONSchema(contract, { target: 'draft-2020-12', reused: 'ref' });
  const resolve = (s: Schema): Schema =>
    s.$ref ? (original.$defs?.[s.$ref.split('/').at(-1)!] ?? s) : s;
  function decode(value: unknown, node: Node | undefined): unknown {
    if (!node || typeof node === 'boolean' || value === null || typeof value !== 'object')
      return value;
    const s = resolve(node);
    const variants = s.oneOf ?? s.anyOf;
    if (variants) {
      const branch = variants.map(resolve).find((v) => {
        if (Array.isArray(value)) return v.type === 'array';
        if (!v.properties) return false;
        return Object.entries(value).every(([k, actual]) => {
          const field = v.properties?.[k];
          if (!field || typeof field === 'boolean') return false;
          const literal = resolve(field).const;
          return literal === undefined || literal === actual;
        });
      });
      return branch ? decode(value, branch) : value;
    }
    if (Array.isArray(value))
      return value.map((v, i) =>
        decode(v, s.prefixItems?.[i] ?? (Array.isArray(s.items) ? s.items[i] : s.items)),
      );
    if (!s.properties) return value;
    const required = new Set(s.required);
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => v !== null || !Object.hasOwn(s.properties!, k) || required.has(k))
        .map(([k, v]) => [k, decode(v, s.properties![k])]),
    );
  }
  return {
    schema: native ? nativeSchema(original) : original,
    decode: (raw: unknown) => (native ? decode(raw, original) : raw),
  };
}
