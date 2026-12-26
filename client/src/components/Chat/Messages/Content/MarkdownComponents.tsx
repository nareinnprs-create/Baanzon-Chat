import React, { memo, useMemo, useRef, useEffect, useState, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { useToastContext } from '@librechat/client';
import { Download, ExternalLink, X } from 'lucide-react';
import { PermissionTypes, Permissions, apiBaseUrl } from 'librechat-data-provider';
import {
  handleDoubleClick,
  triggerDownload,
  resolveInlineMedia,
  toAbsoluteFilePath,
} from '~/utils';
import Mermaid, { MermaidErrorBoundary } from '~/components/Messages/Content/Mermaid';
import { useCodeBlockContext, useMediaContext } from '~/Providers';
import CodeBlock from '~/components/Messages/Content/CodeBlock';
import { useLocalize, type TranslationKeys } from '~/hooks';
import useHasAccess from '~/hooks/Roles/useHasAccess';
import MediaAnalysisPanel from './MediaAnalysisPanel';
import { useFileDownload } from '~/data-provider';
import DataLabFence from './Parts/DataLabFence';
import store from '~/store';

type TCodeProps = {
  inline?: boolean;
  className?: string;
  children: React.ReactNode;
};

const isSingleLineCode = (children: React.ReactNode): boolean => {
  if (typeof children === 'string') {
    return !children.includes('\n');
  }
  if (Array.isArray(children)) {
    return children.every((child) => typeof child === 'string' && !child.includes('\n'));
  }
  return false;
};

export const code: React.ElementType = memo(function MarkdownCode({
  className,
  children,
}: TCodeProps) {
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];
  const isMath = lang === 'math';
  const isMermaid = lang === 'mermaid';
  const isDataLabFence = lang === 'chart' || lang === 'table';
  const isSingleLine = isSingleLineCode(children);

  const { getNextIndex, getNextMermaidIndex, resetCounter } = useCodeBlockContext();
  const blockIndex = useRef(
    getNextIndex(isMath || isMermaid || isSingleLine || isDataLabFence),
  ).current;
  /* Mermaid fences do not consume a code-block index, so every one of them in a
   * message would otherwise share `blockIndex` and collapse onto a single
   * artifact id. They carry their own sequence instead. */
  const mermaidIndex = useRef(isMermaid ? getNextMermaidIndex() : -1).current;

  useEffect(() => {
    resetCounter();
  }, [children, resetCounter]);

  if (isMath) {
    return <>{children}</>;
  } else if (isMermaid) {
    const content = typeof children === 'string' ? children : String(children);
    return (
      <MermaidErrorBoundary code={content}>
        <Mermaid id={`mermaid-${mermaidIndex}`}>{content}</Mermaid>
      </MermaidErrorBoundary>
    );
  } else if (isDataLabFence) {
    const content = typeof children === 'string' ? children : String(children);
    return (
      <DataLabFence
        lang={lang}
        content={content}
        codeChildren={children}
        allowExecution={canRunCode}
        blockIndex={blockIndex}
      />
    );
  } else if (isSingleLine) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return (
      <CodeBlock
        lang={lang ?? 'text'}
        codeChildren={children}
        blockIndex={blockIndex}
        allowExecution={canRunCode}
      />
    );
  }
});
code.displayName = 'MarkdownCode';

export const codeNoExecution: React.ElementType = memo(function MarkdownCodeNoExecution({
  className,
  children,
}: TCodeProps) {
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];

  if (lang === 'math') {
    return children;
  } else if (lang === 'mermaid') {
    const content = typeof children === 'string' ? children : String(children);
    return <Mermaid>{content}</Mermaid>;
  } else if (lang === 'chart' || lang === 'table') {
    const content = typeof children === 'string' ? children : String(children);
    return (
      <DataLabFence lang={lang} content={content} codeChildren={children} allowExecution={false} />
    );
  } else if (isSingleLineCode(children)) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return <CodeBlock lang={lang ?? 'text'} codeChildren={children} allowExecution={false} />;
  }
});
codeNoExecution.displayName = 'MarkdownCodeNoExecution';

type TAnchorProps = {
  href: string;
  children: React.ReactNode;
};

export const a: React.ElementType = memo(function MarkdownAnchor({ href, children }: TAnchorProps) {
  const user = useRecoilValue(store.user);
  const { showToast } = useToastContext();
  const localize = useLocalize();

  const {
    file_id = '',
    filename = '',
    filepath,
  } = useMemo(() => {
    const pattern = new RegExp(`(?:files|outputs)/${user?.id}/([^\\s]+)`);
    const match = href.match(pattern);
    if (match && match[0]) {
      const path = match[0];
      const parts = path.split('/');
      const name = parts.pop();
      const file_id = parts.pop();
      return { file_id, filename: name, filepath: path };
    }
    return { file_id: '', filename: '', filepath: '' };
  }, [user?.id, href]);

  const { refetch: downloadFile } = useFileDownload(user?.id ?? '', file_id, { direct: false });
  const props: { target?: string; onClick?: React.MouseEventHandler } = { target: '_blank' };

  if (!file_id || !filename) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  }

  const handleDownload = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      const stream = await downloadFile();
      if (stream.data == null || stream.data === '') {
        console.error('Error downloading file: No data found');
        showToast({
          status: 'error',
          message: localize('com_ui_download_error'),
        });
        return;
      }
      triggerDownload(stream.data, filename);
    } catch (error) {
      console.error('Error downloading file:', error);
    }
  };

  props.onClick = handleDownload;
  props.target = '_blank';

  const domainServerBaseUrl = `${apiBaseUrl()}/api`;

  return (
    <a
      href={
        filepath?.startsWith('files/')
          ? `${domainServerBaseUrl}/${filepath}`
          : `${domainServerBaseUrl}/files/${filepath}`
      }
      {...props}
    >
      {children}
    </a>
  );
});
a.displayName = 'MarkdownAnchor';

type TParagraphProps = {
  children: React.ReactNode;
};

export const p: React.ElementType = memo(function MarkdownParagraph({ children }: TParagraphProps) {
  return <p className="mb-2 whitespace-pre-wrap">{children}</p>;
});
p.displayName = 'MarkdownParagraph';

type TTableProps = {
  children: React.ReactNode;
};

export const table: React.ElementType = memo(function MarkdownTable({ children }: TTableProps) {
  const localize = useLocalize();
  const key = 'com_ui_table_scroll_region' as TranslationKeys;
  const localized = localize(key);
  const label = localized === key ? 'Scrollable table' : localized;
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="markdown-table-wrapper w-full max-w-full overflow-x-auto rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
    >
      <table>{children}</table>
    </div>
  );
});
table.displayName = 'MarkdownTable';

type TImageProps = {
  src?: string;
  alt?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
};

export const img: React.ElementType = memo(function MarkdownImage({
  src,
  alt,
  title,
  className,
  style,
}: TImageProps) {
  // Get the base URL from the API endpoints
  const baseURL = apiBaseUrl();
  /** A model writing `![DTI](5_dti.png)` is naming a file its run produced,
   *  not a path the browser can fetch. Resolving the reference against the
   *  turn's attachments is what turns those into the chart instead of a
   *  broken-image glyph; an unmatched source keeps its original behavior. */
  const { attachmentsByName } = useMediaContext();

  const resolvedAttachment = useMemo(
    () => resolveInlineMedia(src, attachmentsByName),
    [src, attachmentsByName],
  );
  const resolvedFileId = (resolvedAttachment as { file_id?: string } | undefined)?.file_id;

  const fixedSrc = useMemo(() => {
    if (!src) return src;
    const resolved = resolvedAttachment?.filepath ?? src;
    return toAbsoluteFilePath(resolved, baseURL);
  }, [src, baseURL, resolvedAttachment]);

  const localize = useLocalize();
  const [isOpen, setIsOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  const fallbackLabel = (key: string, english: string) => {
    const localized = localize(key as TranslationKeys);
    return localized === key ? english : localized;
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, close]);

  const image = <img src={fixedSrc} alt={alt} title={title} className={className} style={style} />;

  if (!fixedSrc) {
    return image;
  }

  const viewLabel = fallbackLabel('com_ui_image_open_viewer', 'Open image in viewer');
  const dialogLabel = alt || title || viewLabel;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={viewLabel}
        aria-haspopup="dialog"
        className="group/image relative my-2 inline-block max-w-full cursor-zoom-in overflow-hidden rounded-lg border border-border-light align-top focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary"
      >
        {image}
      </button>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={dialogLabel}
          data-testid="image-lightbox"
          onClick={close}
          className="fixed inset-0 z-[999] flex items-center justify-center bg-surface-overlay/85 p-4 backdrop-blur-sm"
        >
          <div
            className="relative flex max-h-full w-full max-w-5xl flex-col gap-2"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-end gap-1">
              <a
                href={fixedSrc}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={fallbackLabel('com_ui_image_open_new_tab', 'Open in new tab')}
                className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-secondary/90 text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
              >
                <ExternalLink size={18} aria-hidden="true" />
              </a>
              <a
                href={fixedSrc}
                download={alt || 'image'}
                aria-label={localize('com_ui_download')}
                className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-secondary/90 text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
              >
                <Download size={18} aria-hidden="true" />
              </a>
              <button
                type="button"
                ref={closeButtonRef}
                onClick={close}
                aria-label={localize('com_ui_close')}
                className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-secondary/90 text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <img
              src={fixedSrc}
              alt={alt ?? ''}
              title={title}
              className="max-h-[80vh] w-auto max-w-full self-center rounded-lg object-contain shadow-lg"
            />
            {resolvedFileId ? (
              <div className="max-h-[30vh] w-full overflow-y-auto">
                <MediaAnalysisPanel fileId={resolvedFileId} />
              </div>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
});
img.displayName = 'MarkdownImage';
