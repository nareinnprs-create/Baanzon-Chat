import type { DocBlock, DocContent } from './types';
import {
  XML_DECLARATION,
  buildAppPropsXml,
  buildCorePropsXml,
  buildRelsXml,
  createZipBuffer,
  relationshipType,
  validateOoxmlPackage,
  xmlEscape,
  xmlText,
  type Relationship,
} from './ooxml';
import {
  fitDimensions,
  getImageDimensions,
  isAllowedLinkUrl,
  isHttpUrl,
  parseImageDataUrl,
} from './images';

const EMU_PER_INCH = 914400;
const DOCX_MAX_IMAGE_WIDTH_EMU = Math.round(6 * EMU_PER_INCH);
const DOCX_MAX_IMAGE_HEIGHT_EMU = Math.round(4.5 * EMU_PER_INCH);

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

const CONTENT_TYPES =
  `${XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/>' +
  '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
  '<Default Extension="gif" ContentType="image/gif"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
  '</Types>';

const STYLES_XML =
  `${XML_DECLARATION}<w:styles xmlns:w="${W_NS}">` +
  '<w:docDefaults><w:rPrDefault><w:rPr>' +
  '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>' +
  '<w:sz w:val="22"/><w:szCs w:val="22"/>' +
  '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>' +
  '<w:spacing w:after="160" w:line="259" w:lineRule="auto"/>' +
  '</w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:keepNext/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:spacing w:after="80"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="120"/></w:pPr>' +
  '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/>' +
  '<w:rPr><w:i/><w:color w:val="666666"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>' +
  '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/>' +
  '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
  '</w:styles>';

const NUMBERING_XML =
  `${XML_DECLARATION}<w:numbering xmlns:w="${W_NS}">` +
  '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' +
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>' +
  '<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>' +
  '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl></w:abstractNum>' +
  '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' +
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>' +
  '<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
  '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
  '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
  '</w:numbering>';

function runXml(text: string, options: { bold?: boolean; style?: string } = {}): string {
  const rPrParts: string[] = [];
  if (options.style) {
    rPrParts.push(`<w:rStyle w:val="${options.style}"/>`);
  }
  if (options.bold) {
    rPrParts.push('<w:b/>');
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
  const lines = xmlText(text).split(/\r?\n/);
  const body = lines
    .map(
      (line, index) =>
        `${index > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEscape(line)}</w:t>`,
    )
    .join('');
  return `<w:r>${rPr}${body}</w:r>`;
}

function paragraphXml(
  text: string,
  options: { style?: string; bold?: boolean; pPr?: string; align?: 'center' } = {},
): string {
  const pPrParts: string[] = [];
  if (options.style) {
    pPrParts.push(`<w:pStyle w:val="${options.style}"/>`);
  }
  if (options.align) {
    pPrParts.push(`<w:jc w:val="${options.align}"/>`);
  }
  if (options.pPr) {
    pPrParts.push(options.pPr);
  }
  const pPr = pPrParts.length > 0 ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';
  return `<w:p>${pPr}${runXml(text, { bold: options.bold })}</w:p>`;
}

function tableXml(block: DocBlock): string {
  const rows = block.rows && block.rows.length > 0 ? block.rows : [['']];
  const cols = rows.reduce((max, row) => Math.max(max, row.length), 1);
  const gridWidth = Math.max(1, Math.floor(9000 / cols));
  const borders =
    '<w:tblBorders>' +
    '<w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '<w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '<w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
    '</w:tblBorders>';
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${gridWidth}"/>`).join('');
  const rowXml = rows
    .map((row, rowIndex) => {
      const cells = Array.from({ length: cols }, (_unused, colIndex) => {
        const text = row[colIndex] ?? '';
        return (
          '<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>' +
          paragraphXml(text, { bold: rowIndex === 0 }) +
          '</w:tc>'
        );
      }).join('');
      const header = rowIndex === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
      return `<w:tr>${header}${cells}</w:tr>`;
    })
    .join('');
  const caption = block.caption
    ? paragraphXml(block.caption, { style: 'Caption', align: 'center' })
    : '';
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rowXml}</w:tbl>${caption}`
  );
}

function drawingXml(params: {
  relId: string;
  external: boolean;
  docPrId: number;
  name: string;
  description: string;
  widthEmu: number;
  heightEmu: number;
}): string {
  const blip = params.external
    ? `<a:blip r:link="${params.relId}"/>`
    : `<a:blip r:embed="${params.relId}"/>`;
  return (
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>' +
    '<wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="${params.widthEmu}" cy="${params.heightEmu}"/>` +
    `<wp:docPr id="${params.docPrId}" name="${xmlEscape(params.name)}" descr="${xmlEscape(params.description)}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${A_NS}" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="${A_NS}"><a:graphicData uri="${PIC_NS}">` +
    `<pic:pic xmlns:pic="${PIC_NS}">` +
    `<pic:nvPicPr><pic:cNvPr id="${params.docPrId}" name="${xmlEscape(params.name)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${params.widthEmu}" cy="${params.heightEmu}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

export async function generateDocx(title: string, content: DocContent): Promise<Buffer> {
  const relationships: Relationship[] = [
    { id: 'rId1', type: relationshipType('styles'), target: 'styles.xml' },
    { id: 'rId2', type: relationshipType('numbering'), target: 'numbering.xml' },
  ];
  const mediaFiles: Record<string, Buffer> = {};
  let nextRelIndex = 3;
  let imageCounter = 0;
  let docPrCounter = 0;

  const nextRelId = (): string => {
    const id = `rId${nextRelIndex}`;
    nextRelIndex += 1;
    return id;
  };

  const blocks = Array.isArray(content.blocks) ? content.blocks : [];
  const bodyParts: string[] = [];

  for (const block of blocks) {
    if (block.type === 'heading') {
      const level = block.level === 2 || block.level === 3 ? block.level : 1;
      bodyParts.push(paragraphXml(block.text ?? '', { style: `Heading${level}` }));
    } else if (block.type === 'paragraph') {
      bodyParts.push(paragraphXml(block.text ?? ''));
    } else if (block.type === 'list') {
      const items = Array.isArray(block.items) ? block.items : [];
      const numId = block.ordered ? 2 : 1;
      for (const item of items) {
        const pPr = `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`;
        bodyParts.push(paragraphXml(item, { pPr }));
      }
      if (items.length === 0) {
        bodyParts.push(paragraphXml('', { style: 'ListParagraph' }));
      }
    } else if (block.type === 'code') {
      bodyParts.push(paragraphXml(block.text ?? '', { style: 'Code' }));
    } else if (block.type === 'table') {
      bodyParts.push(tableXml(block));
    } else if (block.type === 'link') {
      const url = (block.url ?? '').trim();
      const label = (block.text ?? '').trim() || url;
      if (url && isAllowedLinkUrl(url)) {
        const relId = nextRelId();
        relationships.push({
          id: relId,
          type: relationshipType('hyperlink'),
          target: url,
          targetMode: 'External',
        });
        bodyParts.push(
          `<w:p><w:hyperlink r:id="${relId}" w:history="1">${runXml(label, { style: 'Hyperlink' })}</w:hyperlink></w:p>`,
        );
      } else {
        bodyParts.push(paragraphXml(label || url));
      }
    } else if (block.type === 'image') {
      const url = (block.url ?? '').trim();
      const alt = block.alt ?? '';
      const parsed = parseImageDataUrl(url);
      if (parsed) {
        imageCounter += 1;
        docPrCounter += 1;
        const filename = `image${imageCounter}.${parsed.ext}`;
        mediaFiles[`word/media/${filename}`] = parsed.buffer;
        const relId = nextRelId();
        relationships.push({
          id: relId,
          type: relationshipType('image'),
          target: `media/${filename}`,
        });
        const dims = getImageDimensions(parsed.buffer, parsed.mime);
        const fitted = fitDimensions(
          dims?.width ?? 640,
          dims?.height ?? 480,
          DOCX_MAX_IMAGE_WIDTH_EMU,
          DOCX_MAX_IMAGE_HEIGHT_EMU,
        );
        bodyParts.push(
          drawingXml({
            relId,
            external: false,
            docPrId: docPrCounter,
            name: filename,
            description: alt || 'Image',
            widthEmu: fitted.width,
            heightEmu: fitted.height,
          }),
        );
      } else if (url && isHttpUrl(url)) {
        imageCounter += 1;
        docPrCounter += 1;
        const relId = nextRelId();
        relationships.push({
          id: relId,
          type: relationshipType('image'),
          target: url,
          targetMode: 'External',
        });
        const fitted = fitDimensions(640, 480, DOCX_MAX_IMAGE_WIDTH_EMU, DOCX_MAX_IMAGE_HEIGHT_EMU);
        bodyParts.push(
          drawingXml({
            relId,
            external: true,
            docPrId: docPrCounter,
            name: `image${imageCounter}`,
            description: alt || 'Image',
            widthEmu: fitted.width,
            heightEmu: fitted.height,
          }),
        );
      } else {
        bodyParts.push(paragraphXml(alt ? `[Image: ${alt}]` : '[Image]'));
      }
      if (block.caption) {
        bodyParts.push(paragraphXml(block.caption, { style: 'Caption', align: 'center' }));
      }
    }
  }

  const documentXml =
    `${XML_DECLARATION}<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}">` +
    '<w:body>' +
    `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${runXml(title || 'Untitled document')}</w:p>` +
    bodyParts.join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>';

  const rootRels = buildRelsXml([
    { id: 'rId1', type: relationshipType('officeDocument'), target: 'word/document.xml' },
    { id: 'rId2', type: relationshipType('core'), target: 'docProps/core.xml' },
    { id: 'rId3', type: relationshipType('app'), target: 'docProps/app.xml' },
  ]);

  const files: Record<string, string | Buffer> = {
    '[Content_Types].xml': CONTENT_TYPES,
    '_rels/.rels': rootRels,
    'docProps/core.xml': buildCorePropsXml(title || 'Untitled document', new Date()),
    'docProps/app.xml': buildAppPropsXml(),
    'word/document.xml': documentXml,
    'word/styles.xml': STYLES_XML,
    'word/numbering.xml': NUMBERING_XML,
    'word/_rels/document.xml.rels': buildRelsXml(relationships),
    ...mediaFiles,
  };

  const buffer = await createZipBuffer(files);
  await validateOoxmlPackage(buffer, [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/document.xml',
    'word/styles.xml',
    'word/numbering.xml',
    'word/_rels/document.xml.rels',
    'docProps/core.xml',
    'docProps/app.xml',
  ]);
  return buffer;
}
