export type OfficeDocumentKind = 'doc' | 'slides' | 'sheet';
export type OfficeExportFormat = 'docx' | 'pptx' | 'xlsx' | 'html' | 'pdf';
export type OfficeAssistAction = 'generate' | 'rewrite';

export type DocBlockType = 'heading' | 'paragraph' | 'list' | 'code' | 'table' | 'image' | 'link';

export interface DocBlock {
  id: string;
  type: DocBlockType;
  text: string;
  level?: 1 | 2 | 3;
  items?: string[];
  ordered?: boolean;
  language?: string;
  rows?: string[][];
  url?: string;
  alt?: string;
  caption?: string;
}

export interface DocContent {
  blocks: DocBlock[];
}

export type SlideLayout = 'title' | 'bullets' | 'section' | 'image';

export interface SlideImage {
  url: string;
  alt?: string;
}

export interface Slide {
  id: string;
  layout: SlideLayout;
  title: string;
  bullets: string[];
  notes?: string;
  image?: SlideImage | null;
}

export interface SlidesContent {
  slides: Slide[];
}

export interface SheetColumn {
  id: string;
  label: string;
}

export interface SheetRow {
  id: string;
  cells: Record<string, string>;
}

export interface SheetContent {
  columns: SheetColumn[];
  rows: SheetRow[];
}

export type OfficeContent = DocContent | SlidesContent | SheetContent;

export interface OfficeDocumentComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string | null;
}

export interface OfficeDocument {
  id: string;
  kind: OfficeDocumentKind;
  title: string;
  content: OfficeContent;
  comments: OfficeDocumentComment[];
  lastExportedAt: string | null;
  lastExportFormat: OfficeExportFormat | null;
  exportCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OfficeDocumentSummary {
  id: string;
  kind: OfficeDocumentKind;
  title: string;
  itemCount: number;
  lastExportedAt: string | null;
  lastExportFormat: OfficeExportFormat | null;
  exportCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OfficeAssistRequest {
  kind: OfficeDocumentKind;
  action: OfficeAssistAction;
  prompt: string;
  content?: OfficeContent;
}

export interface OfficeAssistResponse {
  kind: OfficeDocumentKind;
  action: OfficeAssistAction;
  content: OfficeContent;
  source: 'model' | 'deterministic';
  fallback: boolean;
  explanation: string;
}
