import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines } from 'lucide-react';
import { Provider, createStore, useAtom } from 'jotai';
import { TooltipAnchor, Button } from '@librechat/client';
import type { DiyaChatTurnEvent } from '~/hooks/Chat/diyaChatBridge';
import { createDiyaChatEventWriter, createDiyaTextStream } from '~/hooks/Chat/diyaChatBridge';
import { voiceRealtimeOpenAtom, voiceTranscriptsAtom } from '~/components/Voice/atoms';
import { VoiceRealtimeOverlay } from '~/components/Voice/VoiceRealtime';
import { inertBackground, trapTabKey } from '~/components/Voice/focus';
import { CAPTURE_RATE, PLAYBACK_RATE } from '~/hooks/useVoiceRealtime';
import useDiyaChatTurn from '~/components/Voice/useDiyaChatTurn';
import { VOICE_LABELS as L } from '~/components/Voice/labels';
import { announceDiyaOpen } from '~/components/Voice/events';
import VoicePanel from '~/components/Voice/VoicePanel';
import { primeAudio } from '~/utils/voice/primeAudio';
import { primeOutput } from '~/utils/voice/output';
import { cn } from '~/utils';

/** `?voiceTransport=ws` opts into the direct WebSocket cascade overlay. */
export function isWsVoiceSurface(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return new URLSearchParams(window.location.search).get('voiceTransport') === 'ws';
}

function navigateToRoute(route: string): void {
  if (typeof window === 'undefined' || !route.startsWith('/')) {
    return;
  }
  try {
    window.history.pushState(null, '', route);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } catch {
    window.location.assign(route);
  }
}

/**
 * Unified Diya voice entry: a header button (also opened by the composer
 * voice-mode button, the `/voice` route redirect and the `/voice` slash
 * command through `voiceRealtimeOpenAtom`) that mounts the Diya session as a
 * full-screen modal over the chat.
 *
 * Voice turns ride the REAL chat pipeline: the spoken exchange is submitted
 * through the normal chat (so both sides are recorded in the thread and every
 * model lane, web search and tool stays available), and the finished assistant
 * reply is spoken back. Closing the overlay tears the session down, so closing
 * always ends the call. `?voiceTransport=ws` mounts the direct WebSocket
 * cascade overlay instead without changing the default unified surface.
 */
export default function HeaderVoiceButton({ className }: { className?: string }) {
  const [open, setOpen] = useAtom(voiceRealtimeOpenAtom);
  const wsSurface = isWsVoiceSurface();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const storeRef = useRef<ReturnType<typeof createStore> | null>(null);
  if (storeRef.current == null) {
    storeRef.current = createStore();
  }
  const store = storeRef.current;
  const textStreamRef = useRef<ReturnType<typeof createDiyaTextStream> | null>(null);
  if (textStreamRef.current == null) {
    textStreamRef.current = createDiyaTextStream();
  }
  const writerRef = useRef<ReturnType<typeof createDiyaChatEventWriter> | null>(null);
  if (writerRef.current == null) {
    writerRef.current = createDiyaChatEventWriter({
      getTranscripts: () => store.get(voiceTranscriptsAtom),
      setTranscripts: (lines) => store.set(voiceTranscriptsAtom, lines),
      onAssistantDelta: (delta) => textStreamRef.current?.push(delta),
    });
  }
  const onChatEvent = useCallback(
    (event: DiyaChatTurnEvent) => {
      writerRef.current?.(event);
      if (event.type === 'pending-action' || event.type === 'handoff') {
        // Mark HITL/handoff prompts so they never enter model history.
        const lines = store.get(voiceTranscriptsAtom);
        const last = lines[lines.length - 1];
        if (
          last != null &&
          last.role === 'assistant' &&
          last.text === event.prompt &&
          !last.hitlPrompt
        ) {
          store.set(voiceTranscriptsAtom, [...lines.slice(0, -1), { ...last, hitlPrompt: true }]);
        }
      }
      if (event.type === 'handoff') {
        navigateToRoute(event.route);
        setOpen(false);
      }
    },
    [store, setOpen],
  );
  const chatTurn = useDiyaChatTurn({ onEvent: onChatEvent });

  useEffect(() => {
    if (!open) {
      writerRef.current?.reset();
    }
  }, [open]);

  // `/voice` route redirects to `/c/new?voice=1`; open the overlay in-chat so
  // the conversation is recorded in the thread, then clean the query string.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('voice') !== '1') {
      return;
    }
    params.delete('voice');
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
    announceDiyaOpen();
    setOpen(true);
  }, [setOpen]);

  useEffect(() => {
    if (!open || wsSurface) {
      return;
    }
    const trigger = triggerRef.current;
    dialogRef.current?.focus();
    const restoreInert = inertBackground(dialogRef.current);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      trapTabKey(event, dialogRef.current);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      restoreInert();
      document.removeEventListener('keydown', handleKeyDown);
      trigger?.focus();
    };
  }, [open, setOpen, wsSurface]);

  const trigger = (
    <TooltipAnchor
      description={L.title}
      render={
        <Button
          ref={triggerRef}
          size="icon"
          variant="outline"
          aria-label={L.title}
          aria-pressed={open}
          aria-haspopup="dialog"
          data-testid="header-voice-button"
          onClick={() => {
            // Unlock audio inside the tap: the panel auto-starts from an
            // effect, where the gesture has already expired on iOS.
            if (wsSurface) {
              primeAudio(CAPTURE_RATE, PLAYBACK_RATE);
            } else {
              primeOutput();
            }
            announceDiyaOpen();
            setOpen((value) => !value);
          }}
          className={cn(
            'relative size-11 flex-shrink-0 rounded-xl bg-presentation hover:bg-surface-active-alt',
            className,
          )}
        >
          <AudioLines className="icon-md" aria-hidden="true" />
        </Button>
      }
    />
  );

  if (wsSurface) {
    return (
      <>
        {trigger}
        <VoiceRealtimeOverlay />
      </>
    );
  }

  return (
    <>
      {trigger}
      {open
        ? createPortal(
            <div
              ref={dialogRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={L.title}
              data-testid="voice-overlay"
              className="fixed inset-0 z-[70] flex flex-col bg-surface-primary focus:outline-none"
            >
              <Provider store={store}>
                <VoicePanel
                  variant="overlay"
                  autoStart
                  turn={chatTurn}
                  stream={textStreamRef.current}
                  onClose={() => setOpen(false)}
                  className="flex-1"
                />
              </Provider>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
