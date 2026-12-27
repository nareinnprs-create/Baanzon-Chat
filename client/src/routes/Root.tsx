import { useState, useEffect, useRef, useCallback, startTransition } from 'react';
import { useRecoilValue } from 'recoil';
import { useMediaQuery } from '@librechat/client';
import { Outlet, useLocation } from 'react-router-dom';
import {
  UnifiedSidebar,
  SIDEBAR_TRANSITION,
  MOBILE_DRAWER_WIDTH_VAR,
  MOBILE_DRAWER_STRIP_WIDTH,
  MOBILE_DRAWER_FULL_WIDTH,
  MOBILE_PANE_SHIFT,
} from '~/components/UnifiedSidebar';
import {
  useSearchEnabled,
  useAssistantsMap,
  useAuthContext,
  useCatalogWarmup,
  useDeviceRegistration,
  useAgentsMap,
  useFileMap,
  useLocalize,
} from '~/hooks';
import {
  PromptGroupsProvider,
  AssistantsMapContext,
  AgentsMapContext,
  SetConvoProvider,
  FileMapContext,
} from '~/Providers';
import MobileBottomNav, { MOBILE_BOTTOM_NAV_RESERVATION } from '~/components/Nav/MobileBottomNav';
import KeyboardShortcutsDialog from '~/components/Nav/KeyboardShortcutsDialog';
import KeyboardDeleteDialog from '~/components/Nav/KeyboardDeleteDialog';
import { useUserTermsQuery, useGetStartupConfig } from '~/data-provider';
import { MobileDrawerScrim } from '~/components/UnifiedSidebar/mobile';
import { InConversationFind } from '~/components/InConversationFind';
import useKeyboardShortcuts from '~/hooks/useKeyboardShortcuts';
import { NotificationsBell } from '~/components/Notifications';
import { CommandPalette } from '~/components/CommandPalette';
import useDrawerDismiss from '~/hooks/Nav/useDrawerDismiss';
import useSidebarToggle from '~/hooks/Nav/useSidebarToggle';
import useSidebarState from '~/hooks/Nav/useSidebarState';
import { TermsAndConditionsModal } from '~/components/ui';
import useDrawerSwipe from '~/hooks/Nav/useDrawerSwipe';
import { ExportPdf } from '~/components/ExportPdf';
import Wordmark from '~/components/Brand/Wordmark';
import { OfflineRoot } from '~/components/Offline';
import { useHealthCheck } from '~/data-provider';
import AtelierShell from '~/components/Atelier';
import { Banner } from '~/components/Banners';
import store from '~/store';

/** Isolates keyboard shortcut listeners so they only mount after auth. */
function KeyboardShortcutsProvider() {
  useKeyboardShortcuts();
  return (
    <>
      <KeyboardShortcutsDialog />
      <KeyboardDeleteDialog />
    </>
  );
}

export default function Root() {
  const [showTerms, setShowTerms] = useState(false);
  const [bannerHeight, setBannerHeight] = useState(0);
  /** Shared with the drawer so the two agree on the breakpoint-transition frame. */
  const {
    isSmallScreen,
    expanded: sidebarExpanded,
    setExpanded: setSidebarExpanded,
  } = useSidebarState();
  /** The one path drawer mutations take: it kicks the slide imperatively and
   *  defers the Recoil flip, so a large conversation cannot stall first motion. */
  const { setSidebarOpen } = useSidebarToggle();
  /** The drawer and pane snap under reduced motion (see kickDrawerAnimation),
   *  so the scrim must not keep fading on its own. */
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  /** Off by default, matching the drawer that covers the screen and closes by
   *  swipe. Opting in narrows it and gives the strip a dismiss target. */
  const drawerStrip = useRecoilValue(store.mobileDrawerStrip);
  const paneRef = useRef<HTMLDivElement>(null);
  /** Keyed off the committed state rather than the scrim's own click, because
   *  the header button, Escape, conversation selection and the bottom bar all
   *  close the drawer too. */
  const { isSliding, onScrimClick } = useDrawerDismiss({
    expanded: sidebarExpanded,
    isSmallScreen,
    prefersReducedMotion,
    paneRef,
    setOpen: setSidebarOpen,
  });
  /** Focus handoff lives in the drawer header's own expanded-effect — the
   * commit drives it, so every opener (button, swipe) is covered without a
   * timer racing the deferred state flip. */
  const handleDrawerOpenChange = useCallback(
    (next: boolean) => {
      startTransition(() => {
        setSidebarExpanded(next);
      });
    },
    [setSidebarExpanded],
  );
  const { isAuthenticated, logout } = useAuthContext();
  const localize = useLocalize();
  /**
   * Close the mobile drawer on navigation. Without this, a destination opened
   * from the account menu (Pricing) or the bottom nav renders behind the still
   * expanded drawer, which reads as "the click did nothing".
   */
  const location = useLocation();
  useEffect(() => {
    if (isSmallScreen && sidebarExpanded) {
      startTransition(() => setSidebarExpanded(false));
    }
    // Navigation is the trigger; opening the drawer must not close it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  /** Releases feature-catalog queries after first paint on browser idle. */
  useCatalogWarmup(isAuthenticated);

  useDrawerSwipe({
    paneRef,
    /** Auth gates the whole tree below (`return null`), so the swipe surfaces
     * only exist once authenticated — enabling earlier would attach to
     * nothing and never re-run when they mount. */
    enabled: isSmallScreen && isAuthenticated,
    open: sidebarExpanded,
    onOpenChange: handleDrawerOpenChange,
  });

  useHealthCheck(isAuthenticated);
  /** One device row per browser, with a heartbeat; see the hook for the cadence. */
  useDeviceRegistration(isAuthenticated);

  const assistantsMap = useAssistantsMap({ isAuthenticated });
  const agentsMap = useAgentsMap({ isAuthenticated });
  const fileMap = useFileMap({ isAuthenticated });

  const { data: config } = useGetStartupConfig();
  const { data: termsData } = useUserTermsQuery({
    enabled: isAuthenticated && config?.interface?.termsOfService?.modalAcceptance === true,
  });

  useSearchEnabled(isAuthenticated);

  useEffect(() => {
    if (termsData) {
      setShowTerms(!termsData.termsAccepted);
    }
  }, [termsData]);

  const handleAcceptTerms = () => {
    setShowTerms(false);
  };

  const handleDeclineTerms = () => {
    setShowTerms(false);
    logout('/login?redirect=false');
  };

  if (!isAuthenticated) {
    /** Shown for the frame before the auth redirect resolves; a blank screen
     *  here reads as a broken page on a slow connection. */
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-surface-primary">
        <Wordmark className="animate-pulse opacity-70" />
      </div>
    );
  }

  return (
    <SetConvoProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[2000] focus:rounded-lg focus:bg-surface-primary focus:px-4 focus:py-2 focus:text-text-primary focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-text-primary"
      >
        {localize('com_ui_skip_to_content')}
      </a>
      <FileMapContext.Provider value={fileMap}>
        <AssistantsMapContext.Provider value={assistantsMap}>
          <AgentsMapContext.Provider value={agentsMap}>
            <PromptGroupsProvider>
              <AtelierShell>
                <Banner onHeightChange={setBannerHeight} />
                <OfflineRoot />
                <div
                  className="flex"
                  style={{
                    height: `calc(100dvh - ${bannerHeight}px)`,
                    /** One source of truth for the iOS PWA notch/status-bar inset:
                     *  everything inside the shell (sidebar, header, pane) starts
                     *  below it; the fixed drawer applies the same inset itself. */
                    paddingTop: 'env(safe-area-inset-top, 0px)',
                  }}
                >
                  <div
                    className="relative z-0 flex h-full w-full overflow-hidden"
                    /** The drawer and the pane both read this, so their travel
                     *  cannot disagree about how far the drawer opens. */
                    style={
                      {
                        [MOBILE_DRAWER_WIDTH_VAR]: drawerStrip
                          ? MOBILE_DRAWER_STRIP_WIDTH
                          : MOBILE_DRAWER_FULL_WIDTH,
                      } as React.CSSProperties
                    }
                  >
                    <UnifiedSidebar />
                    <div
                      ref={paneRef}
                      id="main-content"
                      /** Focus target of last resort when the drawer closes on a
                       *  route that renders no opener. Not in the tab order. */
                      tabIndex={-1}
                      className="relative flex h-full max-w-full flex-1 flex-col overflow-hidden focus:outline-none"
                      style={{
                        /** A percentage of the pane's own width, so it tracks the
                         *  drawer without a literal and survives rotation. */
                        transform: isSmallScreen && sidebarExpanded ? MOBILE_PANE_SHIFT : 'none',
                        transition: prefersReducedMotion ? undefined : SIDEBAR_TRANSITION,
                        /** The bottom bar is fixed to the viewport, so the pane
                         *  must shrink by its height or the composer (and every
                         *  route's footer) renders underneath it. Without the bar
                         *  (tablet/desktop PWA) the pane still clears the home
                         *  indicator itself, so the composer never double-pads. */
                        paddingBottom: isSmallScreen
                          ? MOBILE_BOTTOM_NAV_RESERVATION
                          : 'env(safe-area-inset-bottom, 0px)',
                      }}
                      /** Recoil's flip is deferred past the opening frames and
                       *  the closing transition outlives it at the other end, so
                       *  `isSliding` covers the travel `sidebarExpanded` brackets
                       *  too late and drops too early. */
                      inert={isSmallScreen && (sidebarExpanded || isSliding) ? '' : undefined}
                    >
                      <Outlet />
                    </div>
                    {/* Without the strip the scrim exists only for the travel:
                      through a close that began while the strip was still on
                      (disabling it unmounts the scrim at once, but the drawer
                      needs the whole transition to widen), and through an open
                      the deferred flip has not committed yet. Once expanded
                      lands, a full-width drawer covers it, so keeping it
                      mounted would only expose a duplicate dismiss control. */}
                    {isSmallScreen && (drawerStrip || (isSliding && !sidebarExpanded)) && (
                      <MobileDrawerScrim
                        expanded={sidebarExpanded}
                        isSliding={isSliding}
                        prefersReducedMotion={prefersReducedMotion}
                        onClick={onScrimClick}
                      />
                    )}
                    {/* Layers under the drawer when it is open and renders nothing
                      above the mobile breakpoint; it owns its own breakpoint
                      reader, so no prop threads through here. */}
                    <MobileBottomNav />
                  </div>
                </div>
              </AtelierShell>
            </PromptGroupsProvider>
            <KeyboardShortcutsProvider />
            <CommandPalette />
            <InConversationFind />
            <NotificationsBell />
            <ExportPdf />
          </AgentsMapContext.Provider>
          {config?.interface?.termsOfService?.modalAcceptance === true && (
            <TermsAndConditionsModal
              open={showTerms}
              onOpenChange={setShowTerms}
              onAccept={handleAcceptTerms}
              onDecline={handleDeclineTerms}
              title={config.interface.termsOfService.modalTitle}
              modalContent={config.interface.termsOfService.modalContent}
            />
          )}
        </AssistantsMapContext.Provider>
      </FileMapContext.Provider>
    </SetConvoProvider>
  );
}
