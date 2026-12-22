import {
  checkOriginality,
  countWords,
  formatThesis,
  normalizeChapter,
  normalizeChapterPatch,
  normalizeComment,
} from './thesis';

describe('thesis chapters and comments', () => {
  it('normalises chapters and computes word count', () => {
    const chapter = normalizeChapter({
      chapterNo: '2',
      title: 'Literature Review',
      status: 'In Progress',
      content: 'One two three four.',
    });
    expect(chapter).toEqual({
      chapterNo: 2,
      title: 'Literature Review',
      status: 'in_progress',
      content: 'One two three four.',
      wordCount: 4,
      version: 1,
    });
    expect(countWords("India's UPI growth is fast.")).toBe(5);
  });

  it('increments version only when content changes', () => {
    const existing = normalizeChapter({ chapterNo: 1, title: 'Intro', content: 'Hello world' });
    const titleOnly = normalizeChapterPatch(existing, { title: 'Introduction' });
    expect(titleOnly.version).toBe(1);
    const contentChanged = normalizeChapterPatch(existing, { content: 'Hello world again' });
    expect(contentChanged.version).toBe(2);
    expect(contentChanged.wordCount).toBe(3);
  });

  it('normalises supervisor comments', () => {
    const comment = normalizeComment({ comment: ' Add citation ' }, 'chapter-1');
    expect(comment).toEqual({
      chapterId: 'chapter-1',
      text: 'Add citation',
      author: 'Supervisor',
      role: 'supervisor',
      status: 'open',
    });
  });
});

describe('originality heuristic', () => {
  it('flags repeated phrases, repeated sentences and low citation coverage', () => {
    const text = [
      'Digital payments have transformed rural financial inclusion across India. Digital payments have transformed rural financial inclusion across India.',
      'Digital payments have transformed rural financial inclusion in many districts.',
      'Many households still rely on cash because trust in digital payments remains low.',
      'Many households still rely on cash because trust in digital payments remains low.',
      'Rural households often use cash for daily purchases and small transactions.',
      'Merchants report that network reliability affects customer trust during peak hours.',
      'Policy makers emphasise digital literacy and grievance redressal to improve adoption.',
      'Banks and fintech firms should measure onboarding completion and repeat usage very carefully.',
    ].join('\n\n');
    const result = checkOriginality(text);
    expect(result.disclaimer).toContain('does not query any external plagiarism database');
    expect(result.repeatedSentences.length).toBeGreaterThan(0);
    expect(result.repeatedPhrases.length).toBeGreaterThan(0);
    expect(result.repeatedPhrases[0].count).toBeGreaterThanOrEqual(2);
    expect(result.citationCoverage.citations).toBe(0);
    expect(result.flags.map((flag) => flag.code)).toEqual(
      expect.arrayContaining(['NO_CITATIONS', 'REPEATED_PHRASES', 'REPEATED_SENTENCES']),
    );
    expect(result.similarityRisk).toBeGreaterThan(30);
    expect(result.metrics.words).toBeGreaterThan(20);
  });

  it('recognises citations and readability metrics', () => {
    const text =
      'Rural adoption of digital payments has grown steadily in India (Rao, 2022). ' +
      'A survey of 400 households found that onboarding support improved trust [1]. ' +
      'However, cash remains important for small daily purchases (Singh et al., 2023).';
    const result = checkOriginality(text);
    expect(result.citationCoverage.citations).toBe(3);
    expect(result.citationCoverage.sentencesWithCitation).toBe(3);
    expect(result.citationCoverage.percentage).toBe(100);
    expect(result.readability.avgWordsPerSentence).toBeGreaterThan(5);
    expect(result.readability.fleschKincaidGrade).toBeGreaterThan(0);
    expect(result.flags.some((flag) => flag.code === 'NO_CITATIONS')).toBe(false);
  });

  it('handles short and empty text', () => {
    const empty = checkOriginality('');
    expect(empty.metrics.words).toBe(0);
    expect(empty.readability.fleschReadingEase).toBe(0);
    expect(empty.similarityRisk).toBe(0);
    const short = checkOriginality('Too short to check.');
    expect(short.flags.some((flag) => flag.code === 'SHORT_TEXT')).toBe(true);
  });
});

describe('Indian university thesis formatting', () => {
  it('builds title page, abstract, TOC, chapters and references with checklist', () => {
    const body = [
      'CHAPTER 1 INTRODUCTION',
      'Digital payments are growing in India (Rao, 2022).',
      '',
      'CHAPTER 2 LITERATURE REVIEW',
      'Prior studies examine adoption [1].',
      '',
      'CHAPTER 3 METHODOLOGY',
      'We survey 200 households.',
      '',
      'References',
      'Rao, A. (2022). Digital payments in rural India. Journal of Indian Economics.',
      'Singh, V. (2023). Trust in UPI. Mumbai: Policy Press.',
    ].join('\n');
    const result = formatThesis({
      text: body,
      style: 'phd',
      title: 'Digital Payments in Rural India',
      author: 'Asha Rao',
      institution: 'University of Mumbai',
      department: 'Department of Economics',
      supervisor: 'Dr. V. Singh',
      year: '2026',
      abstract: 'This thesis examines '.repeat(60),
    });
    expect(result.style).toBe('phd');
    expect(result.stats.chapterCount).toBe(3);
    expect(result.stats.referenceCount).toBe(2);
    expect(result.markdown).toContain('# Digital Payments in Rural India');
    expect(result.markdown).toContain('Doctor of Philosophy (Ph.D.)');
    expect(result.markdown).toContain('## Abstract');
    expect(result.markdown).toContain('## Table of Contents');
    expect(result.markdown).toContain('## CHAPTER I');
    expect(result.markdown).toContain('## CHAPTER II');
    expect(result.markdown).toContain('## CHAPTER III');
    expect(result.markdown).toContain('## References');
    expect(result.text).toContain('DIGITAL PAYMENTS IN RURAL INDIA');
    expect(result.text).not.toContain('## ');
    const checklistById = Object.fromEntries(result.checklist.map((item) => [item.id, item.done]));
    expect(checklistById.title_page).toBe(true);
    expect(checklistById.institution).toBe(true);
    expect(checklistById.abstract).toBe(true);
    expect(checklistById.toc).toBe(true);
    expect(checklistById.chapters).toBe(true);
    expect(checklistById.citations).toBe(true);
    expect(checklistById.references).toBe(true);
  });

  it('extracts abstract from body and flags missing sections', () => {
    const result = formatThesis({
      text: 'Abstract\nShort abstract.\n\n1 Introduction\nSome text here.\n\nReferences\nDoe, J. (2020). A paper.',
      style: 'pg',
    });
    expect(result.markdown).toContain('Short abstract.');
    expect(result.stats.abstractWordCount).toBe(2);
    const checklistById = Object.fromEntries(result.checklist.map((item) => [item.id, item.done]));
    expect(checklistById.title_page).toBe(false);
    expect(checklistById.abstract).toBe(false);
    expect(checklistById.chapters).toBe(false);
    expect(checklistById.citations).toBe(false);
    expect(checklistById.references).toBe(true);
  });
});
