// A small, SDK-independent schema description. The gateway converts it to a Firebase AI Logic
// Schema; validate() checks parsed model output against it. Pure TypeScript, no imports.

export type SchemaDef =
  | {
      kind: "object";
      properties: Record<string, SchemaDef>;
      optional?: string[];
    }
  | { kind: "array"; items: SchemaDef; maxItems?: number }
  | { kind: "string" }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "number" }
  | { kind: "boolean" };

/** A schema with a stable name, recorded in the ledger. */
export interface NamedSchema {
  name: string;
  def: SchemaDef;
}

export type Validated =
  { ok: true; value: unknown } | { ok: false; reason: string };

/**
 * Returns the value with unknown object keys removed when it matches the schema,
 * or the first mismatch with its JSON path.
 */
export function validate(
  def: SchemaDef,
  value: unknown,
  path = "$",
): Validated {
  switch (def.kind) {
    case "string":
      return typeof value === "string"
        ? { ok: true, value }
        : fail(path, "a string", value);
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? { ok: true, value }
        : fail(path, "a number", value);
    case "boolean":
      return typeof value === "boolean"
        ? { ok: true, value }
        : fail(path, "a boolean", value);
    case "enum":
      return typeof value === "string" && def.values.includes(value)
        ? { ok: true, value }
        : fail(path, `one of ${def.values.join(", ")}`, value);
    case "array": {
      if (!Array.isArray(value)) return fail(path, "an array", value);
      if (def.maxItems !== undefined && value.length > def.maxItems) {
        return {
          ok: false,
          reason: `${path} has ${value.length} items; at most ${def.maxItems} allowed`,
        };
      }
      const out: unknown[] = [];
      for (let i = 0; i < value.length; i++) {
        const r = validate(def.items, value[i], `${path}[${i}]`);
        if (!r.ok) return r;
        out.push(r.value);
      }
      return { ok: true, value: out };
    }
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return fail(path, "an object", value);
      const obj = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(def.properties)) {
        if (!(key in obj) || obj[key] === undefined) {
          if (def.optional?.includes(key)) continue;
          return { ok: false, reason: `${path}.${key} is missing` };
        }
        const r = validate(child, obj[key], `${path}.${key}`);
        if (!r.ok) return r;
        out[key] = r.value;
      }
      return { ok: true, value: out };
    }
  }
}

function fail(path: string, expected: string, value: unknown): Validated {
  const got =
    value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  return { ok: false, reason: `${path} should be ${expected}, got ${got}` };
}
