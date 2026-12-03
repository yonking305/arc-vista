const MAX_STATE_BYTES = 512 * 1024;

const PAIR_PATTERN = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*:(?:[ \t]+(.*))?$/;
const BLOCK_SCALAR_PATTERN = /^[|>][+-]?$/;

function stripComment(text) {
  let quote = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '#' && (index === 0 || /\s/.test(text[index - 1]))) return text.slice(0, index);
  }
  return text;
}

function splitPair(text) {
  const match = PAIR_PATTERN.exec(text);
  if (!match) return null;
  return { key: match[1], rest: (match[2] || '').trim() };
}

function parseScalar(raw) {
  const value = stripComment(raw).trim();
  if (value === '') return null;
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  const lower = value.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (lower === 'null' || value === '~') return null;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (/^-?\d*\.\d+$/.test(value)) return Number(value);
  return value;
}

function readLines(text) {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw, index) => {
      const indent = raw.match(/^[ \t]*/)[0].length;
      return { indent, text: raw.slice(indent).replace(/\s+$/, ''), line: index + 1 };
    })
    .filter((entry) => entry.text !== '' && !entry.text.startsWith('#') && entry.text !== '---' && entry.text !== '...');
}

function isSequenceEntry(text) {
  return text === '-' || text.startsWith('- ');
}

function readBlockScalar(lines, index, parentIndent) {
  const collected = [];
  let cursor = index;
  while (cursor < lines.length && lines[cursor].indent > parentIndent) {
    collected.push(lines[cursor].text);
    cursor += 1;
  }
  return [collected.join('\n').trim(), cursor];
}

function parseNode(lines, index, indent) {
  if (index >= lines.length) return [null, index];
  const first = lines[index];
  if (first.indent !== indent) throw new Error(`Unexpected indentation at line ${first.line}`);
  if (isSequenceEntry(first.text)) return parseSequence(lines, index, indent);
  return parseMapping(lines, index, indent);
}

function parseMapping(lines, index, indent) {
  const result = {};
  let cursor = index;
  while (cursor < lines.length) {
    const entry = lines[cursor];
    if (entry.indent < indent) break;
    if (entry.indent > indent) throw new Error(`Unexpected indentation at line ${entry.line}`);
    if (isSequenceEntry(entry.text)) break;
    const pair = splitPair(entry.text);
    if (!pair) throw new Error(`Unsupported YAML at line ${entry.line}`);
    cursor += 1;
    const next = lines[cursor];
    if (pair.rest === '') {
      if (next && next.indent > indent) [result[pair.key], cursor] = parseNode(lines, cursor, next.indent);
      else result[pair.key] = null;
    } else if (BLOCK_SCALAR_PATTERN.test(pair.rest)) {
      [result[pair.key], cursor] = readBlockScalar(lines, cursor, indent);
    } else {
      result[pair.key] = parseScalar(pair.rest);
    }
  }
  return [result, cursor];
}

function parseSequence(lines, index, indent) {
  const items = [];
  let cursor = index;
  while (cursor < lines.length) {
    const entry = lines[cursor];
    if (entry.indent !== indent || !isSequenceEntry(entry.text)) break;
    const body = entry.text === '-' ? '' : entry.text.slice(2).trim();
    cursor += 1;
    if (body === '') {
      const next = lines[cursor];
      if (next && next.indent > indent) {
        let value;
        [value, cursor] = parseNode(lines, cursor, next.indent);
        items.push(value);
      } else {
        items.push(null);
      }
      continue;
    }
    const pair = splitPair(body);
    if (!pair) {
      items.push(parseScalar(body));
      continue;
    }
    const itemIndent = indent + 2;
    const item = {};
    if (pair.rest === '') {
      const next = lines[cursor];
      if (next && next.indent > itemIndent) [item[pair.key], cursor] = parseNode(lines, cursor, next.indent);
      else item[pair.key] = null;
    } else if (BLOCK_SCALAR_PATTERN.test(pair.rest)) {
      [item[pair.key], cursor] = readBlockScalar(lines, cursor, itemIndent);
    } else {
      item[pair.key] = parseScalar(pair.rest);
    }
    const continuation = lines[cursor];
    if (continuation && continuation.indent === itemIndent && !isSequenceEntry(continuation.text)) {
      const [extra, nextCursor] = parseMapping(lines, cursor, itemIndent);
      Object.assign(item, extra);
      cursor = nextCursor;
    }
    items.push(item);
  }
  return [items, cursor];
}

function scalarText(value) {
  if (value == null || typeof value === 'object') return null;
  return String(value);
}

function textOf(value) {
  if (value == null) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(textOf).filter(Boolean);
    return parts.length ? parts.join('; ') : null;
  }
  if (typeof value === 'object') {
    for (const key of ['text', 'reason', 'message', 'summary']) {
      const found = textOf(value[key]);
      if (found) return found;
    }
  }
  return null;
}

function toList(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean);
  const single = textOf(value);
  return single ? [single] : [];
}

function normalizeAcceptance(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  return {
    id: scalarText(item.id),
    source: scalarText(item.source),
    text: scalarText(item.text),
    result: scalarText(item.result),
    reason: textOf(item.reason),
  };
}

function normalizeBlocker(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  return {
    owner: scalarText(item.owner),
    reason: textOf(item.reason) || textOf(item.blocked_reason) || textOf(item.text),
    acceptanceIds: toList(item.acceptance_ids ?? item.acceptanceIds),
  };
}

function normalizeChild(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  return {
    name: scalarText(item.name) ?? scalarText(item.change),
    status: scalarText(item.status),
    covers: toList(item.covers ?? item.specs),
    dependsOn: toList(item.depends_on ?? item.dependsOn),
  };
}

export function parseNativeState(text) {
  const source = typeof text === 'string' ? text : '';
  if (source.trim() === '') return { values: {}, acceptance: [], blockers: [], children: [], warnings: ['comet-state.yaml is empty'] };
  if (Buffer.byteLength(source, 'utf8') > MAX_STATE_BYTES) {
    return { values: {}, acceptance: [], blockers: [], children: [], warnings: ['comet-state.yaml exceeds 512KB'] };
  }
  let raw;
  try {
    const lines = readLines(source);
    if (lines.length === 0) return { values: {}, acceptance: [], blockers: [], children: [], warnings: ['comet-state.yaml has no parseable content'] };
    [raw] = parseNode(lines, 0, lines[0].indent);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('state root is not a mapping');
  } catch (error) {
    return { values: {}, acceptance: [], blockers: [], children: [], warnings: [`cannot parse comet-state.yaml: ${error.message}`] };
  }
  const values = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === null || typeof value !== 'object') values[key] = value;
  }
  if (raw.workspace && typeof raw.workspace === 'object' && !Array.isArray(raw.workspace)) {
    values.workspace = scalarText(raw.workspace.path) ?? scalarText(raw.workspace.name) ?? null;
  }
  if (raw.blocked_reason && typeof raw.blocked_reason === 'object') {
    values.blocked_reason = textOf(raw.blocked_reason);
  }
  const acceptance = (Array.isArray(raw.acceptance) ? raw.acceptance : []).map(normalizeAcceptance).filter(Boolean);
  const blockers = (Array.isArray(raw.blockers) ? raw.blockers : []).map(normalizeBlocker).filter(Boolean);
  const children = (Array.isArray(raw.children) ? raw.children : []).map(normalizeChild).filter(Boolean);
  return { values, acceptance, blockers, children, warnings: [] };
}
