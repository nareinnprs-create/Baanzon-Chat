import JSZip from 'jszip';
import type { DocContent, SheetContent, SlidesContent } from './types';
import { validateOoxmlPackage, validateXmlWellFormed } from './ooxml';
import { generateDocx } from './docx';
import { generatePptx } from './pptx';
import { generateXlsx } from './xlsx';

const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function unzip(buffer: Buffer): Promise<JSZip> {
  return JSZip.loadAsync(buffer);
}

async function readPart(zip: JSZip, path: string): Promise<string> {
  const file = zip.file(path);
  if (!file) {
    throw new Error(`missing ${path}`);
  }
  return file.async('string');
}

describe('OOXML generation', () => {
  describe('DOCX', () => {
    const doc: DocContent = {
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Quarterly Plan' },
        { id: 'b2', type: 'paragraph', text: 'First line\nSecond line & <tag>' },
        { id: 'b3', type: 'list', ordered: false, text: '', items: ['Alpha', 'Beta'] },
        { id: 'b4', type: 'list', ordered: true, text: '', items: ['One', 'Two'] },
        { id: 'b5', type: 'code', text: 'const answer = 42;', language: 'ts' },
        {
          id: 'b6',
          type: 'table',
          text: '',
          rows: [
            ['Name', 'Score'],
            ['Alice', '10'],
          ],
          caption: 'Scores table',
        },
        {
          id: 'b7',
          type: 'image',
          text: '',
          url: PNG_1X1,
          alt: 'Tiny pixel',
          caption: 'Pixel caption',
        },
        {
          id: 'b8',
          type: 'link',
          text: 'Baanzon',
          url: 'https://baanzon.com/docs',
        },
      ],
    };

    it('writes a valid package with every document part and block rendered', async () => {
      const buffer = await generateDocx('Quarterly Plan', doc);
      await expect(
        validateOoxmlPackage(buffer, [
          '[Content_Types].xml',
          '_rels/.rels',
          'word/document.xml',
          'word/styles.xml',
          'word/numbering.xml',
          'word/_rels/document.xml.rels',
          'docProps/core.xml',
          'docProps/app.xml',
        ]),
      ).resolves.toBeUndefined();

      const zip = await unzip(buffer);
      const documentXml = await readPart(zip, 'word/document.xml');
      expect(documentXml).toContain('Quarterly Plan');
      expect(documentXml).toContain('w:val="Heading1"');
      expect(documentXml).toContain('First line');
      expect(documentXml).toContain('Second line &amp; &lt;tag&gt;');
      expect(documentXml).toContain('<w:numId w:val="1"/>');
      expect(documentXml).toContain('<w:numId w:val="2"/>');
      expect(documentXml).toContain('const answer = 42;');
      expect(documentXml).toContain('w:val="Code"');
      expect(documentXml).toContain('<w:tbl>');
      expect(documentXml).toContain('Scores table');
      expect(documentXml).toContain('Tiny pixel');
      expect(documentXml).toContain('r:embed="rId3"');
      expect(documentXml).toContain('<w:hyperlink r:id="rId4"');
      expect(documentXml).toContain('Baanzon');

      const relsXml = await readPart(zip, 'word/_rels/document.xml.rels');
      expect(relsXml).toContain('Target="media/image1.png"');
      expect(relsXml).toContain('Target="https://baanzon.com/docs"');
      expect(relsXml).toContain('TargetMode="External"');
      expect(zip.file('word/media/image1.png')).not.toBeNull();
      expect(zip.file('word/styles.xml')).not.toBeNull();
      expect(zip.file('word/numbering.xml')).not.toBeNull();
    });

    it('renders an external image link and ignores unsafe link schemes', async () => {
      const buffer = await generateDocx('Links', {
        blocks: [
          {
            id: 'b1',
            type: 'image',
            text: '',
            url: 'https://example.com/pic.png',
            alt: 'Remote',
          },
          { id: 'b2', type: 'link', text: 'Bad', url: 'javascript:alert(1)' },
        ],
      });
      const zip = await unzip(buffer);
      const documentXml = await readPart(zip, 'word/document.xml');
      expect(documentXml).toContain('r:link="rId3"');
      expect(documentXml).toContain('Bad');
      expect(documentXml).not.toContain('javascript:');
      const relsXml = await readPart(zip, 'word/_rels/document.xml.rels');
      expect(relsXml).toContain('Target="https://example.com/pic.png"');
      expect(relsXml).not.toContain('javascript:');
    });
  });

  describe('PPTX', () => {
    const deck: SlidesContent = {
      slides: [
        {
          id: 's1',
          layout: 'title',
          title: 'Roadmap',
          bullets: ['2026 kickoff'],
          notes: 'Speaker notes',
        },
        {
          id: 's2',
          layout: 'bullets',
          title: 'Goals',
          bullets: ['Ship docs', 'Ship slides', 'Ship sheets'],
          notes: 'Mention timelines',
        },
        { id: 's3', layout: 'section', title: 'Next Steps', bullets: ['Q2'], notes: '' },
        {
          id: 's4',
          layout: 'image',
          title: 'Visual',
          bullets: ['A pixel'],
          notes: '',
          image: { url: PNG_1X1, alt: 'Pixel' },
        },
      ],
    };

    it('writes slides, notes, media and relationships for every slide', async () => {
      const buffer = await generatePptx('Roadmap', deck);
      await expect(
        validateOoxmlPackage(buffer, [
          '[Content_Types].xml',
          '_rels/.rels',
          'ppt/presentation.xml',
          'ppt/_rels/presentation.xml.rels',
          'ppt/slideMasters/slideMaster1.xml',
          'ppt/slideLayouts/slideLayout1.xml',
          'ppt/theme/theme1.xml',
          'ppt/notesMasters/notesMaster1.xml',
          'ppt/slides/slide1.xml',
          'ppt/notesSlides/notesSlide1.xml',
        ]),
      ).resolves.toBeUndefined();

      const zip = await unzip(buffer);
      const presentation = await readPart(zip, 'ppt/presentation.xml');
      expect((presentation.match(/<p:sldId /g) ?? []).length).toBe(4);
      expect(presentation).toContain('cx="12192000"');

      const slide1 = await readPart(zip, 'ppt/slides/slide1.xml');
      expect(slide1).toContain('Roadmap');
      expect(slide1).toContain('2026 kickoff');

      const slide2 = await readPart(zip, 'ppt/slides/slide2.xml');
      expect(slide2).toContain('Goals');
      expect(slide2).toContain('Ship docs');
      expect(slide2).toContain('<a:buChar char="•"/>');

      const notes2 = await readPart(zip, 'ppt/notesSlides/notesSlide2.xml');
      expect(notes2).toContain('Mention timelines');

      const slide4 = await readPart(zip, 'ppt/slides/slide4.xml');
      expect(slide4).toContain('<p:pic>');
      expect(slide4).toContain('r:embed="rId3"');
      expect(zip.file('ppt/media/image4.png')).not.toBeNull();

      const slide4Rels = await readPart(zip, 'ppt/slides/_rels/slide4.xml.rels');
      expect(slide4Rels).toContain('Target="../media/image4.png"');
      expect(slide4Rels).toContain('slideLayout1.xml');
      expect(slide4Rels).toContain('notesSlide4.xml');

      const presentationRels = await readPart(zip, 'ppt/_rels/presentation.xml.rels');
      expect(presentationRels).toContain('slides/slide4.xml');
      expect(presentationRels).toContain('notesMasters/notesMaster1.xml');
    });

    it('exports an empty deck as a single title slide', async () => {
      const buffer = await generatePptx('Empty deck', { slides: [] });
      const zip = await unzip(buffer);
      const slide1 = await readPart(zip, 'ppt/slides/slide1.xml');
      expect(slide1).toContain('Empty deck');
      expect(zip.file('ppt/slides/slide2.xml')).toBeNull();
    });
  });

  describe('XLSX', () => {
    const sheet: SheetContent = {
      columns: [
        { id: 'c1', label: 'Name' },
        { id: 'c2', label: 'Score' },
      ],
      rows: [
        { id: 'r1', cells: { c1: 'Alice', c2: '10' } },
        { id: 'r2', cells: { c1: 'Bob', c2: '20' } },
        { id: 'r3', cells: { c1: 'Total', c2: '=SUM(B2:B3)' } },
      ],
    };

    it('writes a workbook with values, formulas and cached results', async () => {
      const buffer = await generateXlsx('Scores', sheet);
      await expect(
        validateOoxmlPackage(buffer, [
          '[Content_Types].xml',
          '_rels/.rels',
          'xl/workbook.xml',
          'xl/_rels/workbook.xml.rels',
          'xl/worksheets/sheet1.xml',
        ]),
      ).resolves.toBeUndefined();

      const zip = await unzip(buffer);
      const sheetXml = await readPart(zip, 'xl/worksheets/sheet1.xml');
      expect(sheetXml).toContain('<f>SUM(B2:B3)</f>');
      expect(sheetXml).toContain('<v>30</v>');
      const sharedStrings = zip.file('xl/sharedStrings.xml');
      const stringsXml = sharedStrings ? await sharedStrings.async('string') : '';
      const combined = `${sheetXml}${stringsXml}`;
      expect(combined).toContain('Name');
      expect(combined).toContain('Alice');
      expect(combined).toContain('Total');
    });
  });

  describe('package validation', () => {
    it('flags malformed XML and missing parts', async () => {
      expect(validateXmlWellFormed('<root><child></root>').ok).toBe(false);
      expect(validateXmlWellFormed('<root><child/></root>').ok).toBe(true);
      const buffer = await generateDocx('Valid', { blocks: [] });
      await expect(validateOoxmlPackage(buffer, ['word/missing.xml'])).rejects.toThrow(
        /missing part/,
      );
      await expect(validateOoxmlPackage(Buffer.from('not a zip'), ['x'])).rejects.toThrow(
        /not a readable zip/,
      );
    });
  });
});
