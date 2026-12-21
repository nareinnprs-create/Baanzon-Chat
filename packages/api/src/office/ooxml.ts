import JSZip from 'jszip';

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** Escapes text for XML element content and attribute values. */
export function xmlEscape(value: unknown): string {
  const text = value == null ? '' : String(value);
  return (
    text
      // eslint-disable-next-line no-control-regex -- XML 1.0 forbids most control characters
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

export function xmlText(value: unknown): string {
  const text = value == null ? '' : String(value);
  // eslint-disable-next-line no-control-regex -- XML 1.0 forbids most control characters
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

export interface Relationship {
  id: string;
  type: string;
  target: string;
  targetMode?: 'External';
}

export function relationshipType(
  kind:
    | 'officeDocument'
    | 'styles'
    | 'numbering'
    | 'image'
    | 'hyperlink'
    | 'slide'
    | 'slideLayout'
    | 'slideMaster'
    | 'theme'
    | 'notesSlide'
    | 'notesMaster'
    | 'core'
    | 'app',
): string {
  switch (kind) {
    case 'officeDocument':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
    case 'styles':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
    case 'numbering':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering';
    case 'image':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
    case 'hyperlink':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
    case 'slide':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';
    case 'slideLayout':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout';
    case 'slideMaster':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster';
    case 'theme':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme';
    case 'notesSlide':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide';
    case 'notesMaster':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster';
    case 'core':
      return 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';
    case 'app':
      return 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties';
  }
}

export function buildRelsXml(relationships: Relationship[]): string {
  const items = relationships
    .map(
      (rel) =>
        `<Relationship Id="${xmlEscape(rel.id)}" Type="${xmlEscape(rel.type)}" Target="${xmlEscape(rel.target)}"${
          rel.targetMode ? ` TargetMode="${rel.targetMode}"` : ''
        }/>`,
    )
    .join('');
  return `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
}

export function buildCorePropsXml(title: string, createdAt: Date): string {
  const timestamp = createdAt.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return (
    `${XML_DECLARATION}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${xmlEscape(title)}</dc:title>` +
    '<dc:creator>Baanzon Chat</dc:creator>' +
    '<cp:lastModifiedBy>Baanzon Chat</cp:lastModifiedBy>' +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified>` +
    '</cp:coreProperties>'
  );
}

export function buildAppPropsXml(application = 'Baanzon Chat'): string {
  return (
    `${XML_DECLARATION}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ` +
    'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    `<Application>${xmlEscape(application)}</Application>` +
    '</Properties>'
  );
}

export interface XmlValidationResult {
  ok: boolean;
  error?: string;
}

/** Lightweight well-formedness check: balanced tags, quoted attributes, one root. */
export function validateXmlWellFormed(xml: string): XmlValidationResult {
  const stack: string[] = [];
  let roots = 0;
  let i = 0;
  const length = xml.length;
  if (xml.charCodeAt(0) === 0xfeff) {
    i = 1;
  }
  const namePattern = /^[A-Za-z_][A-Za-z0-9_.:-]*/;

  while (i < length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      break;
    }
    if (lt > i && stack.length === 0 && xml.slice(i, lt).trim().length > 0) {
      return { ok: false, error: 'Text content outside root element' };
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end === -1) {
        return { ok: false, error: 'Unterminated comment' };
      }
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end === -1) {
        return { ok: false, error: 'Unterminated CDATA section' };
      }
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end === -1) {
        return { ok: false, error: 'Unterminated processing instruction' };
      }
      i = end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      if (end === -1) {
        return { ok: false, error: 'Unterminated declaration' };
      }
      i = end + 1;
      continue;
    }
    // Scan to the closing '>' outside quoted attribute values.
    let j = lt + 1;
    let quote: string | null = null;
    while (j < length) {
      const ch = xml[j];
      if (quote) {
        if (ch === quote) {
          quote = null;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      } else if (ch === '<') {
        return { ok: false, error: 'Unescaped "<" inside tag' };
      }
      j += 1;
    }
    if (j >= length) {
      return { ok: false, error: 'Unterminated tag' };
    }
    const tag = xml.slice(lt + 1, j).trim();
    if (tag.length === 0) {
      return { ok: false, error: 'Empty tag' };
    }
    if (tag.startsWith('/')) {
      const name = tag.slice(1).trim();
      const expected = stack.pop();
      if (expected !== name) {
        return { ok: false, error: `Mismatched closing tag </${name}>` };
      }
    } else {
      const selfClosing = tag.endsWith('/');
      const inner = selfClosing ? tag.slice(0, -1).trim() : tag;
      const match = namePattern.exec(inner);
      if (!match) {
        return { ok: false, error: 'Invalid tag name' };
      }
      const name = match[0];
      if (stack.length === 0) {
        roots += 1;
        if (roots > 1) {
          return { ok: false, error: 'Multiple root elements' };
        }
      }
      if (!selfClosing) {
        stack.push(name);
      }
    }
    i = j + 1;
  }

  if (stack.length > 0) {
    return { ok: false, error: `Unclosed tag <${stack[stack.length - 1]}>` };
  }
  if (roots !== 1) {
    return { ok: false, error: 'Document must have exactly one root element' };
  }
  return { ok: true };
}

export async function createZipBuffer(
  files: Record<string, string | Buffer | Uint8Array>,
): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) {
    zip.file(name, data);
  }
  return (await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })) as Buffer;
}

/**
 * Verifies a generated OOXML package is a readable zip, contains every required
 * part, and that every XML/relationship part is well-formed.
 */
export async function validateOoxmlPackage(
  buffer: Buffer | Uint8Array,
  requiredParts: string[],
): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Invalid OOXML package: not a readable zip archive');
  }
  for (const part of requiredParts) {
    if (zip.file(part) == null) {
      throw new Error(`Invalid OOXML package: missing part ${part}`);
    }
  }
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  for (const entry of entries) {
    if (!/\.(xml|rels)$/i.test(entry.name)) {
      continue;
    }
    const text = await entry.async('string');
    const result = validateXmlWellFormed(text);
    if (!result.ok) {
      throw new Error(`Invalid OOXML package: ${entry.name}: ${result.error ?? 'malformed XML'}`);
    }
  }
}
