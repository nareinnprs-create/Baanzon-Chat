import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import copy from 'copy-to-clipboard';
import * as Tabs from '@radix-ui/react-tabs';
import { useSetRecoilState, useResetRecoilState } from 'recoil';
import { Button, EmptyState, Spinner, useMediaQuery, Radio } from '@librechat/client';
import { Code, FileText, Maximize2, Minimize2, Play, RefreshCw, Share2, X } from 'lucide-react';
import type { SandpackPreviewRef } from '@codesandbox/sandpack-react';
import type { ProcessedMermaidSvg } from '~/utils/diagram/export';
import { TOOL_ARTIFACT_TYPES, isCodeOnlyArtifact, isPreviewOnlyArtifact } from '~/utils/artifacts';
import { displayFilename } from '~/components/Chat/Messages/Content/Parts/attachmentTypes';
import { useShareContext, useMutationState, useArtifactsContext } from '~/Providers';
import ReportContentButton from '~/components/Feedback/ReportContentButton';
import CopyButton from '~/components/Messages/Content/CopyButton';
import useArtifacts from '~/hooks/Artifacts/useArtifacts';
import { pendingArtifactLabel } from './artifactKind';
import { useFocusTrap, useLocalize } from '~/hooks';
import DownloadArtifact from './DownloadArtifact';
import ArtifactVersion from './ArtifactVersion';
import MermaidExport from './Mermaid/Export';
import ArtifactTabs from './ArtifactTabs';
import { cn, logger } from '~/utils';
import store from '~/store';

const MAX_BLUR_AMOUNT = 32;
const MAX_BACKDROP_OPACITY = 0.3;

export default function Artifacts() {
  const localize = useLocalize();
  const { isMutating } = useMutationState();
  const { isSharedConvo } = useShareContext();
  const { conversationId } = useArtifactsContext();
  const isMobile = useMediaQuery('(max-width: 868px)');
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const previewRef = useRef<SandpackPreviewRef>();
  const artifactContainerRef = useRef<HTMLDivElement>(null);
  const fullscreenPortalRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [height, setHeight] = useState(90);
  const [isDragging, setIsDragging] = useState(false);
  const [blurAmount, setBlurAmount] = useState(0);
  const [isCopied, setIsCopied] = useState(false);
  const [mermaidExportState, setMermaidExportState] = useState<{
    artifactId: string;
    data: ProcessedMermaidSvg | null;
  } | null>(null);
  const dragStartY = useRef(0);
  const dragStartHeight = useRef(90);
  const setArtifactsVisible = useSetRecoilState(store.artifactsVisibility);
  const resetCurrentArtifactId = useResetRecoilState(store.currentArtifactId);

  const allTabOptions = useMemo(
    () => [
      {
        value: 'code',
        label: localize('com_ui_code'),
        icon: <Code className="size-4" />,
      },
      {
        value: 'preview',
        label: localize('com_ui_preview'),
        icon: <Play className="size-4" />,
      },
    ],
    [localize],
  );

  useEffect(() => {
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement && activeElement !== document.body) {
      openerRef.current = activeElement;
    }
    setIsMounted(true);
    const delay = isMobile ? 50 : 30;
    const timer = setTimeout(() => setIsVisible(true), delay);
    return () => {
      clearTimeout(timer);
      setIsMounted(false);
    };
  }, [isMobile]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const container = artifactContainerRef.current;
      setIsFullscreen(container !== null && document.fullscreenElement === container);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isMobile) {
      setBlurAmount(0);
      return;
    }

    const minHeightForBlur = 50;
    const maxHeightForBlur = 100;

    if (height <= minHeightForBlur) {
      setBlurAmount(0);
    } else if (height >= maxHeightForBlur) {
      setBlurAmount(MAX_BLUR_AMOUNT);
    } else {
      const progress = (height - minHeightForBlur) / (maxHeightForBlur - minHeightForBlur);
      setBlurAmount(Math.round(progress * MAX_BLUR_AMOUNT));
    }
  }, [height, isMobile]);

  const {
    activeTab,
    setActiveTab,
    currentIndex,
    currentArtifact,
    orderedArtifactIds,
    setCurrentArtifactId,
  } = useArtifacts();

  const restoreArtifactTriggerFocus = useCallback(() => {
    const opener = openerRef.current;
    const artifactId = currentArtifact?.id;
    requestAnimationFrame(() => {
      if (opener?.isConnected) {
        opener.focus();
        return;
      }

      const trigger = Array.from(
        document.querySelectorAll<HTMLElement>('[data-artifact-trigger]'),
      ).find((element) => element.dataset.artifactTrigger === artifactId);
      trigger?.focus();
    });
  }, [currentArtifact?.id]);

  const handleMermaidExportReady = useCallback(
    (data: ProcessedMermaidSvg | null) => {
      if (currentArtifact?.id == null) {
        return;
      }
      setMermaidExportState({ artifactId: currentArtifact.id, data });
    },
    [currentArtifact?.id],
  );

  const mermaidExportData =
    mermaidExportState != null && mermaidExportState.artifactId === currentArtifact?.id
      ? mermaidExportState.data
      : null;
  const isMermaidArtifact = currentArtifact?.type === TOOL_ARTIFACT_TYPES.MERMAID;

  const closeArtifacts = useCallback(() => {
    if (isMobile) {
      setIsClosing(true);
      setIsVisible(false);
      const finishClose = () => {
        resetCurrentArtifactId();
        setArtifactsVisible(false);
        setIsClosing(false);
        setHeight(90);
        restoreArtifactTriggerFocus();
      };
      if (prefersReducedMotion) {
        finishClose();
      } else {
        setTimeout(finishClose, 250);
      }
      return;
    }

    resetCurrentArtifactId();
    setArtifactsVisible(false);
    restoreArtifactTriggerFocus();
  }, [
    isMobile,
    prefersReducedMotion,
    resetCurrentArtifactId,
    restoreArtifactTriggerFocus,
    setArtifactsVisible,
  ]);

  useFocusTrap(panelRef, isMobile && isVisible && !isClosing, closeArtifacts);

  /* Office artifacts have no source view, and source-code artifacts have
   * no useful rendered preview. Filter each down to the only meaningful
   * tab and label that tab with the file name instead of generic
   * "Code" / "Preview" choices. */
  const isPreviewOnly = isPreviewOnlyArtifact(currentArtifact?.type);
  const isCodeOnly = isCodeOnlyArtifact(currentArtifact?.type);
  let constrainedTab: 'preview' | 'code' | null = null;
  if (isPreviewOnly) {
    constrainedTab = 'preview';
  } else if (isCodeOnly) {
    constrainedTab = 'code';
  }
  const displayedTab = constrainedTab ?? activeTab;
  const tabOptions = useMemo(() => {
    if (constrainedTab == null) {
      return allTabOptions;
    }
    const filename = displayFilename(currentArtifact?.title);
    const tab = allTabOptions.find((opt) => opt.value === constrainedTab);
    if (!tab) {
      return allTabOptions;
    }
    return [filename ? { ...tab, label: filename } : tab];
  }, [allTabOptions, constrainedTab, currentArtifact?.title]);
  useEffect(() => {
    if (constrainedTab != null && activeTab !== constrainedTab) {
      setActiveTab(constrainedTab);
    }
  }, [constrainedTab, activeTab, setActiveTab]);

  const handleCopyArtifact = useCallback(() => {
    const content = currentArtifact?.content ?? '';
    if (!content) {
      return;
    }
    copy(content, { format: 'text/plain' });
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 3000);
  }, [currentArtifact?.content]);

  const handleShareArtifact = useCallback(async () => {
    const content = currentArtifact?.content ?? '';
    if (!content) {
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: currentArtifact?.title ?? localize('com_ui_artifacts'),
          text: content,
        });
        return;
      }
      copy(content, { format: 'text/plain' });
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 3000);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return;
      }
      logger.error('Failed to share artifact:', error);
    }
  }, [currentArtifact?.content, currentArtifact?.title, localize]);

  const handleDragStart = (e: React.PointerEvent) => {
    setIsDragging(true);
    dragStartY.current = e.clientY;
    dragStartHeight.current = height;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent) => {
    if (!isDragging) {
      return;
    }

    const deltaY = dragStartY.current - e.clientY;
    const viewportHeight = window.innerHeight;
    const deltaPercentage = (deltaY / viewportHeight) * 100;
    const newHeight = Math.max(10, Math.min(100, dragStartHeight.current + deltaPercentage));

    setHeight(newHeight);
  };

  const handleDragEnd = (e: React.PointerEvent) => {
    if (!isDragging) {
      return;
    }

    setIsDragging(false);
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);

    // Snap to positions based on final height
    if (height < 30) {
      closeArtifacts();
    } else if (height > 95) {
      setHeight(100);
    } else if (height < 60) {
      setHeight(50);
    } else {
      setHeight(90);
    }
  };

  const handleDragKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let nextHeight = height;
    if (e.key === 'ArrowUp') {
      nextHeight = Math.min(100, height + 10);
    } else if (e.key === 'ArrowDown') {
      nextHeight = Math.max(10, height - 10);
    } else if (e.key === 'Home') {
      nextHeight = 10;
    } else if (e.key === 'End') {
      nextHeight = 100;
    } else {
      return;
    }

    e.preventDefault();
    setHeight(nextHeight);
  };

  if (!isMounted) {
    return null;
  }

  if (!currentArtifact) {
    return (
      <div
        role="region"
        aria-label={localize('com_ui_artifacts')}
        className="flex h-full w-full items-center justify-center bg-surface-primary p-4"
      >
        <EmptyState
          icon={FileText}
          title={localize(pendingArtifactLabel('com_ui_artifact_empty_title'))}
          description={localize(pendingArtifactLabel('com_ui_artifact_empty_description'))}
        />
      </div>
    );
  }

  const handleRefresh = () => {
    setIsRefreshing(true);
    const client = previewRef.current?.getClient();
    if (client) {
      client.dispatch({ type: 'refresh' });
    }
    setTimeout(() => setIsRefreshing(false), 750);
  };

  const handleFullscreen = async () => {
    const container = artifactContainerRef.current;
    if (!container) {
      return;
    }

    try {
      if (document.fullscreenElement === container) {
        await document.exitFullscreen();
        return;
      }
      await container.requestFullscreen();
    } catch (error) {
      logger.error('Failed to toggle artifact fullscreen mode:', error);
    }
  };

  const backdropOpacity =
    blurAmount > 0
      ? (Math.min(blurAmount, MAX_BLUR_AMOUNT) / MAX_BLUR_AMOUNT) * MAX_BACKDROP_OPACITY
      : 0;

  return (
    <Tabs.Root value={displayedTab} onValueChange={setActiveTab} asChild>
      <div ref={artifactContainerRef} className="flex h-full w-full flex-col bg-surface-primary">
        {/* Mobile backdrop with dynamic blur */}
        {isMobile && (
          <div
            className={cn(
              'fixed inset-0 z-[99] bg-surface-overlay will-change-[opacity,backdrop-filter] motion-reduce:transition-none',
              isVisible && !isClosing
                ? 'transition-all duration-300'
                : 'pointer-events-none opacity-0 backdrop-blur-none transition-opacity duration-150',
              blurAmount < 8 && isVisible && !isClosing ? 'pointer-events-none' : '',
            )}
            style={{
              opacity: isVisible && !isClosing ? backdropOpacity : 0,
              backdropFilter: isVisible && !isClosing ? `blur(${blurAmount}px)` : 'none',
              WebkitBackdropFilter: isVisible && !isClosing ? `blur(${blurAmount}px)` : 'none',
            }}
            onClick={blurAmount >= 8 ? closeArtifacts : undefined}
            aria-hidden="true"
          />
        )}
        <div
          ref={panelRef}
          id="artifact-viewer"
          role={isMobile ? 'dialog' : 'region'}
          aria-modal={isMobile || undefined}
          aria-label={currentArtifact.title ?? localize('com_ui_artifacts')}
          className={cn(
            'flex w-full flex-col bg-surface-primary text-xl text-text-primary motion-reduce:transition-none',
            isMobile
              ? cn(
                  'fixed z-[100] shadow-2xl',
                  isFullscreen ? 'inset-0 rounded-none' : 'inset-x-0 bottom-0 rounded-t-[20px]',
                  isVisible && !isClosing
                    ? 'translate-y-0 opacity-100'
                    : 'duration-250 translate-y-full opacity-0 transition-all',
                  isDragging ? '' : 'transition-all duration-300',
                )
              : cn(
                  'h-full shadow-2xl',
                  isVisible && !isClosing
                    ? 'duration-350 translate-x-0 opacity-100 transition-all'
                    : 'translate-x-5 opacity-0 transition-all duration-300',
                ),
          )}
          style={
            isMobile ? { height: isFullscreen ? '100%' : `${height}vh` } : { overflow: 'hidden' }
          }
        >
          {isMobile && !isFullscreen && (
            <div
              role="separator"
              tabIndex={0}
              aria-label={localize('com_ui_resize_artifact_panel')}
              aria-orientation="horizontal"
              aria-valuemin={10}
              aria-valuemax={100}
              aria-valuenow={Math.round(height)}
              className="flex flex-shrink-0 cursor-grab items-center justify-center bg-surface-primary-alt pb-1.5 pt-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-border-heavy active:cursor-grabbing"
              onPointerDown={handleDragStart}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              onPointerCancel={handleDragEnd}
              onKeyDown={handleDragKeyDown}
            >
              <div className="h-1 w-12 rounded-full bg-border-xheavy opacity-40 transition-all duration-200 active:opacity-60 high-contrast:opacity-100 motion-reduce:transition-none" />
            </div>
          )}

          {/* Header */}
          <div
            className={cn(
              'flex h-[52px] flex-shrink-0 items-center justify-between gap-2 border-b border-border-light bg-surface-primary-alt p-2 transition-all duration-300 motion-reduce:transition-none',
              isMobile ? 'justify-center' : 'overflow-hidden',
            )}
          >
            {!isMobile && (
              <div
                className={cn(
                  'flex items-center transition-all duration-500 motion-reduce:transition-none',
                  isVisible && !isClosing
                    ? 'translate-x-0 opacity-100'
                    : '-translate-x-2 opacity-0',
                )}
              >
                <Radio
                  options={tabOptions}
                  value={displayedTab}
                  onChange={setActiveTab}
                  disabled={isMutating && displayedTab !== 'code'}
                  buttonClassName="h-9 px-3 gap-1.5"
                />
              </div>
            )}

            {!isMobile && (
              <h2 className="hidden min-w-0 flex-1 truncate px-2 text-sm font-medium text-text-primary md:block">
                {currentArtifact.title ?? localize('com_ui_artifacts')}
              </h2>
            )}

            <div
              className={cn(
                'flex min-w-0 items-center gap-1 overflow-x-auto transition-all duration-500 motion-reduce:transition-none sm:gap-2',
                isMobile ? 'min-w-max' : '',
                isVisible && !isClosing ? 'translate-x-0 opacity-100' : 'translate-x-2 opacity-0',
              )}
            >
              {/* Refresh drives the Sandpack preview client; the Mermaid
                  renderer has no such client and offers its own retry, so the
                  action would spin over an unchanged diagram. */}
              {displayedTab === 'preview' && !isMermaidArtifact && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  aria-label={localize('com_ui_refresh')}
                >
                  {isRefreshing ? (
                    <Spinner size={16} />
                  ) : (
                    <RefreshCw
                      size={16}
                      className="transition-transform duration-200 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              )}
              {(displayedTab === 'preview' || isFullscreen) && document.fullscreenEnabled && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9"
                  onClick={handleFullscreen}
                  aria-label={localize(
                    isFullscreen ? 'com_ui_exit_full_screen' : 'com_ui_enter_full_screen',
                  )}
                >
                  {isFullscreen ? (
                    <Minimize2 size={16} aria-hidden="true" />
                  ) : (
                    <Maximize2 size={16} aria-hidden="true" />
                  )}
                </Button>
              )}
              {displayedTab !== 'preview' && isMutating && (
                <RefreshCw size={16} className="animate-spin text-text-secondary" />
              )}
              {orderedArtifactIds.length > 1 && (
                <ArtifactVersion
                  currentIndex={currentIndex}
                  totalVersions={orderedArtifactIds.length}
                  portalElement={isFullscreen ? fullscreenPortalRef.current : undefined}
                  onVersionChange={(index) => {
                    const target = orderedArtifactIds[index];
                    if (target) {
                      setCurrentArtifactId(target);
                    }
                  }}
                />
              )}
              <CopyButton
                isCopied={isCopied}
                iconOnly
                portalElement={isFullscreen ? fullscreenPortalRef.current : undefined}
                onClick={handleCopyArtifact}
              />
              <Button
                size="icon"
                variant="ghost"
                className="h-9 w-9 shrink-0 max-md:min-h-11 max-md:min-w-11"
                disabled={!currentArtifact.content}
                onClick={() => {
                  void handleShareArtifact();
                }}
                aria-label={localize('com_ui_share')}
              >
                <Share2 size={16} aria-hidden="true" />
              </Button>
              {isMermaidArtifact && displayedTab === 'preview' && (
                <MermaidExport
                  artifact={currentArtifact}
                  exportData={mermaidExportData}
                  portalElement={isFullscreen ? fullscreenPortalRef.current : undefined}
                />
              )}
              <DownloadArtifact artifact={currentArtifact} />
              <ReportContentButton
                targetType="other"
                targetId={currentArtifact.id}
                conversationId={conversationId ?? undefined}
                contentSnapshot={currentArtifact.content ?? currentArtifact.title ?? ''}
                className="h-9 w-9 max-md:min-h-11 max-md:min-w-11"
              />
              <Button
                size="icon"
                variant="ghost"
                className="h-9 w-9"
                onClick={closeArtifacts}
                aria-label={localize('com_ui_close')}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-primary">
            <div className="absolute inset-0 flex flex-col">
              <ArtifactTabs
                artifact={currentArtifact}
                previewRef={previewRef as React.MutableRefObject<SandpackPreviewRef>}
                isSharedConvo={isSharedConvo}
                onMermaidExportReady={handleMermaidExportReady}
              />
            </div>

            <div
              className={cn(
                'absolute inset-0 z-[60] flex items-center justify-center bg-surface-overlay/70 backdrop-blur-sm transition-opacity duration-300 ease-in-out',
                isRefreshing ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
              )}
              aria-hidden={!isRefreshing}
              role="status"
            >
              <div
                className={cn(
                  'transition-transform duration-300 ease-in-out',
                  isRefreshing ? 'scale-100' : 'scale-95',
                )}
              >
                <Spinner size={24} />
              </div>
            </div>
          </div>

          {isMobile && (
            <div className="flex-shrink-0 border-t border-border-light bg-surface-primary-alt p-2">
              <Radio
                fullWidth
                options={tabOptions}
                value={displayedTab}
                onChange={setActiveTab}
                disabled={isMutating && displayedTab !== 'code'}
              />
            </div>
          )}
        </div>
        <div
          ref={fullscreenPortalRef}
          className="z-[101]"
          data-testid="artifact-fullscreen-portal"
        />
      </div>
    </Tabs.Root>
  );
}
