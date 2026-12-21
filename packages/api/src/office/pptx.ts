import type { Slide, SlidesContent } from './types';
import {
  XML_DECLARATION,
  buildAppPropsXml,
  buildCorePropsXml,
  buildRelsXml,
  createZipBuffer,
  relationshipType,
  validateOoxmlPackage,
  xmlEscape,
  type Relationship,
} from './ooxml';
import { fitDimensions, getImageDimensions, isHttpUrl, parseImageDataUrl } from './images';

const SLIDE_WIDTH = 12192000;
const SLIDE_HEIGHT = 6858000;

const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';

const GROUP_PROPS =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const THEME_XML =
  `${XML_DECLARATION}<a:theme xmlns:a="${A_NS}" name="Baanzon">` +
  '<a:themeElements>' +
  '<a:clrScheme name="Baanzon">' +
  '<a:dk1><a:srgbClr val="1F2937"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="374151"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>' +
  '<a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="0D9488"/></a:accent2>' +
  '<a:accent3><a:srgbClr val="D97706"/></a:accent3><a:accent4><a:srgbClr val="7C3AED"/></a:accent4>' +
  '<a:accent5><a:srgbClr val="DC2626"/></a:accent5><a:accent6><a:srgbClr val="059669"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>' +
  '</a:clrScheme>' +
  '<a:fontScheme name="Baanzon">' +
  '<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>' +
  '</a:fontScheme>' +
  '<a:fmtScheme name="Baanzon">' +
  '<a:fillStyleLst>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '</a:fillStyleLst>' +
  '<a:lnStyleLst>' +
  '<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>' +
  '<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>' +
  '<a:ln w="28575" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>' +
  '</a:lnStyleLst>' +
  '<a:effectStyleLst>' +
  '<a:effectStyle><a:effectLst/></a:effectStyle>' +
  '<a:effectStyle><a:effectLst/></a:effectStyle>' +
  '<a:effectStyle><a:effectLst/></a:effectStyle>' +
  '</a:effectStyleLst>' +
  '<a:bgFillStyleLst>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
  '</a:bgFillStyleLst>' +
  '</a:fmtScheme>' +
  '</a:themeElements>' +
  '<a:objectDefaults/><a:extraClrSchemeLst/>' +
  '</a:theme>';

const CLR_MAP =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" ' +
  'accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

const SLIDE_MASTER_XML =
  `${XML_DECLARATION}<p:sldMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">` +
  '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' +
  `<p:spTree>${GROUP_PROPS}</p:spTree></p:cSld>` +
  CLR_MAP +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
  '</p:sldMaster>';

const SLIDE_LAYOUT_XML =
  `${XML_DECLARATION}<p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="blank" preserve="1">` +
  `<p:cSld name="Blank"><p:spTree>${GROUP_PROPS}</p:spTree></p:cSld>` +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
  '</p:sldLayout>';

const NOTES_MASTER_XML =
  `${XML_DECLARATION}<p:notesMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">` +
  '<p:cSld><p:spTree>' +
  GROUP_PROPS +
  '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' +
  '<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>' +
  '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>' +
  '</p:spTree></p:cSld>' +
  CLR_MAP +
  '<p:notesStyle><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle>' +
  '</p:notesMaster>';

function paragraphXml(
  text: string,
  options: {
    size?: number;
    bold?: boolean;
    align?: 'l' | 'ctr' | 'r';
    bullet?: boolean;
    color?: string;
    spaceAfter?: number;
  } = {},
): string {
  const size = options.size ?? 1800;
  const attrs: string[] = [];
  if (options.bullet) {
    attrs.push('marL="342900" indent="-342900"');
  }
  attrs.push(`algn="${options.align ?? 'l'}"`);
  const children: string[] = [];
  if (options.spaceAfter != null) {
    children.push(`<a:spcAft><a:spcPts val="${options.spaceAfter}"/></a:spcAft>`);
  }
  children.push(
    options.bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>',
  );
  const pPr = `<a:pPr ${attrs.join(' ')}>${children.join('')}</a:pPr>`;
  const lines = String(text ?? '').split(/\r?\n/);
  const paragraphs = lines
    .map((line) => {
      if (line === '') {
        return `<a:p>${pPr}<a:endParaRPr lang="en-US" sz="${size}" dirty="0"/></a:p>`;
      }
      const colorXml = options.color
        ? `<a:solidFill><a:srgbClr val="${options.color}"/></a:solidFill>`
        : '';
      return (
        `<a:p>${pPr}<a:r><a:rPr lang="en-US" sz="${size}"${options.bold ? ' b="1"' : ''} dirty="0">` +
        `${colorXml}</a:rPr><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`
      );
    })
    .join('');
  return paragraphs;
}

function textBoxXml(params: {
  id: number;
  name: string;
  x: number;
  y: number;
  cx: number;
  cy: number;
  paragraphs: string;
  anchor?: 't' | 'ctr' | 'b';
}): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${params.id}" name="${xmlEscape(params.name)}"/>` +
    '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    `<p:spPr><a:xfrm><a:off x="${params.x}" y="${params.y}"/><a:ext cx="${params.cx}" cy="${params.cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
    `<p:txBody><a:bodyPr wrap="square" anchor="${params.anchor ?? 't'}"/><a:lstStyle/>${params.paragraphs}</p:txBody></p:sp>`
  );
}

function pictureXml(params: {
  id: number;
  name: string;
  description: string;
  relId: string;
  external: boolean;
  x: number;
  y: number;
  cx: number;
  cy: number;
}): string {
  const blip = params.external
    ? `<a:blip r:link="${params.relId}"/>`
    : `<a:blip r:embed="${params.relId}"/>`;
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${params.id}" name="${xmlEscape(params.name)}" descr="${xmlEscape(params.description)}"/>` +
    '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    `<p:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${params.x}" y="${params.y}"/><a:ext cx="${params.cx}" cy="${params.cy}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  );
}

function bulletsParagraphs(
  bullets: string[],
  options: { size?: number; bullet?: boolean } = {},
): string {
  const items = bullets.filter((item) => item.trim().length > 0);
  if (items.length === 0) {
    return paragraphXml('', { size: options.size ?? 1800 });
  }
  return items
    .map((item) =>
      paragraphXml(item, {
        size: options.size ?? 1800,
        bullet: options.bullet ?? true,
        spaceAfter: 600,
      }),
    )
    .join('');
}

interface SlideBuildResult {
  slideXml: string;
  notesXml: string;
  rels: Relationship[];
  media?: { path: string; ext: string; buffer: Buffer };
}

function buildSlide(slide: Slide, slideNumber: number, slideCount: number): SlideBuildResult {
  const shapes: string[] = [];
  const rels: Relationship[] = [
    {
      id: 'rId1',
      type: relationshipType('slideLayout'),
      target: '../slideLayouts/slideLayout1.xml',
    },
    {
      id: 'rId2',
      type: relationshipType('notesSlide'),
      target: `../notesSlides/notesSlide${slideNumber}.xml`,
    },
  ];
  let media: SlideBuildResult['media'];
  const title = slide.title ?? '';
  const bullets = Array.isArray(slide.bullets) ? slide.bullets : [];
  const layout = slide.layout ?? 'bullets';

  if (layout === 'title' || layout === 'section') {
    const isTitle = layout === 'title';
    shapes.push(
      textBoxXml({
        id: 2,
        name: 'Title',
        x: 1219200,
        y: isTitle ? 1900000 : 2200000,
        cx: 9753600,
        cy: 1500000,
        anchor: 'b',
        paragraphs: paragraphXml(title, {
          size: isTitle ? 4000 : 3400,
          bold: true,
          align: 'ctr',
        }),
      }),
    );
    const subtitle = bullets.filter((item) => item.trim().length > 0).join('\n');
    shapes.push(
      textBoxXml({
        id: 3,
        name: 'Subtitle',
        x: 1828800,
        y: isTitle ? 3600000 : 3900000,
        cx: 8534400,
        cy: 1300000,
        paragraphs: paragraphXml(subtitle, { size: 2000, align: 'ctr', bullet: false }),
      }),
    );
  } else {
    shapes.push(
      textBoxXml({
        id: 2,
        name: 'Title',
        x: 838200,
        y: 457200,
        cx: 10515600,
        cy: 1050000,
        anchor: 'b',
        paragraphs: paragraphXml(title, { size: 3000, bold: true }),
      }),
    );
    if (layout === 'image') {
      const imageUrl = (slide.image?.url ?? '').trim();
      const alt = slide.image?.alt ?? '';
      const parsed = parseImageDataUrl(imageUrl);
      const hasExternal = !parsed && isHttpUrl(imageUrl);
      if (parsed || hasExternal) {
        const relId = 'rId3';
        if (parsed) {
          media = {
            path: `ppt/media/image${slideNumber}.${parsed.ext}`,
            ext: parsed.ext,
            buffer: parsed.buffer,
          };
          rels.push({
            id: relId,
            type: relationshipType('image'),
            target: `../media/image${slideNumber}.${parsed.ext}`,
          });
        } else {
          rels.push({
            id: relId,
            type: relationshipType('image'),
            target: imageUrl,
            targetMode: 'External',
          });
        }
        const box = { x: 6248400, y: 1752600, cx: 5300000, cy: 4300000 };
        const dims = parsed ? getImageDimensions(parsed.buffer, parsed.mime) : null;
        const fitted = fitDimensions(dims?.width ?? 640, dims?.height ?? 480, box.cx, box.cy);
        const x = box.x + Math.round((box.cx - fitted.width) / 2);
        const y = box.y + Math.round((box.cy - fitted.height) / 2);
        shapes.push(
          pictureXml({
            id: 4,
            name: `Picture ${slideNumber}`,
            description: alt || 'Image',
            relId,
            external: hasExternal,
            x,
            y,
            cx: fitted.width,
            cy: fitted.height,
          }),
        );
        shapes.push(
          textBoxXml({
            id: 3,
            name: 'Content',
            x: 838200,
            y: 1752600,
            cx: 5029200,
            cy: 4300000,
            paragraphs: bulletsParagraphs(bullets, { size: 1800, bullet: true }),
          }),
        );
      } else {
        const fallback = bullets.length > 0 ? bullets : [alt ? `[Image: ${alt}]` : '[Image]'];
        shapes.push(
          textBoxXml({
            id: 3,
            name: 'Content',
            x: 838200,
            y: 1752600,
            cx: 10515600,
            cy: 4300000,
            paragraphs: bulletsParagraphs(fallback, { size: 2000, bullet: true }),
          }),
        );
      }
    } else {
      shapes.push(
        textBoxXml({
          id: 3,
          name: 'Content',
          x: 838200,
          y: 1752600,
          cx: 10515600,
          cy: 4300000,
          paragraphs: bulletsParagraphs(bullets, { size: 2000, bullet: true }),
        }),
      );
    }
  }

  const slideXml =
    `${XML_DECLARATION}<p:sld xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">` +
    `<p:cSld><p:spTree>${GROUP_PROPS}${shapes.join('')}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    '</p:sld>';

  const notesText = slide.notes ?? '';
  const notesParagraphs =
    notesText.trim().length > 0
      ? notesText
          .split(/\r?\n/)
          .map((line) =>
            line === ''
              ? '<a:p><a:endParaRPr lang="en-US"/></a:p>'
              : `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`,
          )
          .join('')
      : '<a:p><a:endParaRPr lang="en-US"/></a:p>';

  const notesXml =
    `${XML_DECLARATION}<p:notes xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}">` +
    `<p:cSld><p:spTree>${GROUP_PROPS}` +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>' +
    '<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>' +
    `<p:txBody><a:bodyPr/><a:lstStyle/>${notesParagraphs}</p:txBody></p:sp>` +
    '</p:spTree></p:cSld>' +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
    '</p:notes>';

  // slideNumber is only used to keep per-slide media names unique; silence unused warning.
  void slideCount;

  return { slideXml, notesXml, rels, media };
}

export async function generatePptx(title: string, content: SlidesContent): Promise<Buffer> {
  const sourceSlides =
    Array.isArray(content.slides) && content.slides.length > 0
      ? content.slides
      : [
          {
            id: 'slide-1',
            layout: 'title' as const,
            title: title || 'Untitled presentation',
            bullets: [],
            notes: '',
          },
        ];

  const files: Record<string, string | Buffer> = {};
  const contentOverrides: string[] = [];
  const presentationRels: Relationship[] = [
    { id: 'rId1', type: relationshipType('slideMaster'), target: 'slideMasters/slideMaster1.xml' },
    { id: 'rId2', type: relationshipType('notesMaster'), target: 'notesMasters/notesMaster1.xml' },
  ];

  sourceSlides.forEach((slide, index) => {
    const number = index + 1;
    const built = buildSlide(slide, number, sourceSlides.length);
    files[`ppt/slides/slide${number}.xml`] = built.slideXml;
    files[`ppt/slides/_rels/slide${number}.xml.rels`] = buildRelsXml(built.rels);
    files[`ppt/notesSlides/notesSlide${number}.xml`] = built.notesXml;
    files[`ppt/notesSlides/_rels/notesSlide${number}.xml.rels`] = buildRelsXml([
      {
        id: 'rId1',
        type: relationshipType('notesMaster'),
        target: '../notesMasters/notesMaster1.xml',
      },
      { id: 'rId2', type: relationshipType('slide'), target: `../slides/slide${number}.xml` },
    ]);
    if (built.media) {
      files[built.media.path] = built.media.buffer;
    }
    contentOverrides.push(
      `<Override PartName="/ppt/slides/slide${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
      `<Override PartName="/ppt/notesSlides/notesSlide${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`,
    );
    presentationRels.push({
      id: `rId${index + 3}`,
      type: relationshipType('slide'),
      target: `slides/slide${number}.xml`,
    });
  });

  const slideIds = sourceSlides
    .map((_slide, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 3}"/>`)
    .join('');

  const presentationXml =
    `${XML_DECLARATION}<p:presentation xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" saveSubsetFonts="1">` +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
    `<p:sldIdLst>${slideIds}</p:sldIdLst>` +
    `<p:sldSz cx="${SLIDE_WIDTH}" cy="${SLIDE_HEIGHT}"/>` +
    '<p:notesSz cx="6858000" cy="9144000"/>' +
    '</p:presentation>';

  const contentTypes =
    `${XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Default Extension="gif" ContentType="image/gif"/>' +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
    '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>' +
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    contentOverrides.join('') +
    '</Types>';

  const rootRels = buildRelsXml([
    { id: 'rId1', type: relationshipType('officeDocument'), target: 'ppt/presentation.xml' },
    { id: 'rId2', type: relationshipType('core'), target: 'docProps/core.xml' },
    { id: 'rId3', type: relationshipType('app'), target: 'docProps/app.xml' },
  ]);

  const allFiles: Record<string, string | Buffer> = {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rootRels,
    'docProps/core.xml': buildCorePropsXml(title || 'Untitled presentation', new Date()),
    'docProps/app.xml': buildAppPropsXml(),
    'ppt/presentation.xml': presentationXml,
    'ppt/_rels/presentation.xml.rels': buildRelsXml(presentationRels),
    'ppt/slideMasters/slideMaster1.xml': SLIDE_MASTER_XML,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': buildRelsXml([
      {
        id: 'rId1',
        type: relationshipType('slideLayout'),
        target: '../slideLayouts/slideLayout1.xml',
      },
      { id: 'rId2', type: relationshipType('theme'), target: '../theme/theme1.xml' },
    ]),
    'ppt/slideLayouts/slideLayout1.xml': SLIDE_LAYOUT_XML,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': buildRelsXml([
      {
        id: 'rId1',
        type: relationshipType('slideMaster'),
        target: '../slideMasters/slideMaster1.xml',
      },
    ]),
    'ppt/notesMasters/notesMaster1.xml': NOTES_MASTER_XML,
    'ppt/notesMasters/_rels/notesMaster1.xml.rels': buildRelsXml([
      { id: 'rId1', type: relationshipType('theme'), target: '../theme/theme1.xml' },
    ]),
    'ppt/theme/theme1.xml': THEME_XML,
    ...files,
  };

  const buffer = await createZipBuffer(allFiles);
  const required = [
    '[Content_Types].xml',
    '_rels/.rels',
    'ppt/presentation.xml',
    'ppt/_rels/presentation.xml.rels',
    'ppt/slideMasters/slideMaster1.xml',
    'ppt/slideLayouts/slideLayout1.xml',
    'ppt/notesMasters/notesMaster1.xml',
    'ppt/theme/theme1.xml',
    'ppt/slides/slide1.xml',
    'ppt/notesSlides/notesSlide1.xml',
  ];
  await validateOoxmlPackage(buffer, required);
  return buffer;
}
