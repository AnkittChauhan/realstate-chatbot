import { Furnishing } from "@/lib/schema/property";

/**
 * Safe recursive-descent parser for Python-style literals found in 99Acres CSVs
 * (single-quoted strings, lists, nested dicts, None, True, False).
 * Never uses eval() or new Function().
 */
export function parsePythonLiteral(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const src = raw.trim();
  if (!src || src === "nan" || src === "NaN" || src === "None" || src === "undefined") {
    return null;
  }

  let pos = 0;

  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const parseString = (): string => {
    const quote = src[pos];
    pos++;
    let out = "";
    while (pos < src.length) {
      const ch = src[pos];
      if (ch === "\\" && pos + 1 < src.length) {
        const next = src[pos + 1];
        if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else if (next === "r") out += "\r";
        else out += next;
        pos += 2;
        continue;
      }
      if (ch === quote) {
        pos++;
        return out;
      }
      out += ch;
      pos++;
    }
    return out;
  };

  const parseNumber = (): number => {
    const start = pos;
    if (src[pos] === "-") pos++;
    while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
    const num = Number.parseFloat(src.slice(start, pos));
    return Number.isFinite(num) ? num : 0;
  };

  const parseValue = (): unknown => {
    skipWs();
    if (pos >= src.length) return null;
    const ch = src[pos];

    if (ch === "'" || ch === '"') return parseString();
    if (ch === "[") {
      pos++;
      const arr: unknown[] = [];
      skipWs();
      while (pos < src.length && src[pos] !== "]") {
        arr.push(parseValue());
        skipWs();
        if (src[pos] === ",") {
          pos++;
          skipWs();
        } else {
          break;
        }
      }
      if (src[pos] === "]") pos++;
      return arr;
    }
    if (ch === "{") {
      pos++;
      const obj: Record<string, unknown> = {};
      skipWs();
      while (pos < src.length && src[pos] !== "}") {
        const key = String(parseValue() ?? "").trim();
        skipWs();
        if (src[pos] === ":") pos++;
        const val = parseValue();
        if (key) obj[key] = val;
        skipWs();
        if (src[pos] === ",") {
          pos++;
          skipWs();
        } else {
          break;
        }
      }
      if (src[pos] === "}") pos++;
      return obj;
    }
    if (ch === "-" || /[0-9]/.test(ch)) return parseNumber();

    // Keywords
    const wordMatch = src.slice(pos).match(/^[A-Za-z_]+/);
    if (wordMatch) {
      const word = wordMatch[0];
      pos += word.length;
      if (word === "True" || word === "true") return true;
      if (word === "False" || word === "false") return false;
      if (word === "None" || word === "null") return null;
      return word;
    }

    pos++;
    return null;
  };

  try {
    return parseValue();
  } catch {
    return null;
  }
}

export function parsePythonStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  const parsed = parsePythonLiteral(raw);
  if (Array.isArray(parsed)) {
    return parsed
      .map((x) => String(x ?? "").replace(/\s+/g, " ").trim())
      .filter((s) => s.length > 0 && s !== "nan" && s !== "undefined");
  }
  if (typeof raw === "string" && raw.trim() && !raw.trim().startsWith("[")) {
    return raw
      .split(/[,;|•]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== "nan" && s !== "undefined");
  }
  return [];
}

export function parsePythonDict(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  const parsed = parsePythonLiteral(raw);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return {};
}

export function parsePythonStringDict(raw: unknown): Record<string, string> {
  const dict = parsePythonDict(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(dict)) {
    if (v !== null && v !== undefined && String(v).trim()) {
      out[k] = String(v).trim();
    }
  }
  return out;
}

/**
 * Splits 99Acres `furnishDetails` into present items only (excluding entries starting with 'No '),
 * and infers furnishing level cleanly.
 */
export function parseFurnishDetails(raw: unknown): {
  items: string[];
  furnishing: Furnishing;
} {
  const entries = parsePythonStringList(raw);
  if (entries.length === 0) {
    return { items: [], furnishing: "unknown" };
  }

  const positive: string[] = [];
  for (const entry of entries) {
    if (/^no\s+/i.test(entry)) continue;
    positive.push(entry);
  }

  if (positive.length === 0) {
    return { items: [], furnishing: "unfurnished" };
  }

  const hasAppliances = positive.some((item) =>
    /\b(bed|sofa|fridge|tv|washing\s*machine|dining|microwave)\b/i.test(item)
  );
  if (hasAppliances && positive.length >= 6) {
    return { items: positive, furnishing: "fully_furnished" };
  }
  if (positive.length >= 2) {
    return { items: positive, furnishing: "semi_furnished" };
  }
  return { items: positive, furnishing: "unfurnished" };
}

/**
 * Parses 99Acres `rating` strings like "['Environment4 out of 5', 'Safety4 out of 5']"
 * into "{ Environment: '4/5', Safety: '4/5' }".
 */
export function parseRatingList(raw: unknown): Record<string, string> {
  const entries = parsePythonStringList(raw);
  const ratings: Record<string, string> = {};
  for (const entry of entries) {
    const match = entry.match(/^([A-Za-z\s]+?)(\d(?:\.\d)?)\s*out\s*of\s*(\d+)/i);
    if (match) {
      const label = match[1].trim();
      ratings[label] = `${match[2]}/${match[3]}`;
    }
  }
  return ratings;
}
