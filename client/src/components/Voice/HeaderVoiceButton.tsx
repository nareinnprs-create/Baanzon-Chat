import { useEffect, useRef, useState } from 'react';
import { Provider } from 'jotai';
import { AudioLines } from 'lucide-react';
import { TooltipAnchor, Button } from '@librechat/client';
import useDiyaChatTurn from '~/components/Voice/useDiyaChatTurn';
import { VOICE_LABELS as L } from '~/components/Voice/labels';
import { announceDiyaOpen } from '~/components/Voice/events';
import VoicePanel from '~/components/Voice/VoicePanel';
import { trapTabKey } from '~/components/Voice/focus';
import { primeOutput } from '~/utils/voice/output';
import { cn } from '~/utils';

/**
 * ChatGPT-style voice entry: a header button that opens the Diya session as a
 * full-screen overlay on top of the chat.
 *
 * Voice turns ride the REAL chat pipeline: the spoken exchange is submitted
 * through the normal chat (so both sides are recorded in the thread and every
 * model lane, web search and tool stays available), and the finished assistant
 * reply is spoken back. Closing the overlay tears the session down, so closing
 * always ends the call.
 */
export default function HeaderVoiceButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const chatTurn = useDiyaChatTurn();

  useEffect(() => {
    if (!open) {
      return;
    }
    const trigger = triggerRef.current;
    dialogRef.current?.focus();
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
      document.removeEventListener('keydown', handleKeyDown);
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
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
              primeOutput();
              announceDiyaOpen();
              setOpen((value) => !value);
            }}
            className={cn(
              "relative size-9 flex-shrink-0 rounded-xl bg-presentation after:absolute after:-inset-1 after:content-[''] hover:bg-surface-active-alt",
              className,
            )}
          >
            <AudioLines className="icon-md" aria-hidden="true" />
          </Button>
        }
      />
      {open && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={L.title}
          data-testid="voice-overlay"
          className="fixed inset-0 z-[70] flex flex-col bg-surface-primary focus:outline-none"
        >
          <Provider>
            <VoicePanel
              variant="overlay"
              autoStart
              turn={chatTurn}
              onClose={() => setOpen(false)}
              className="flex-1"
            />
          </Provider>
        </div>
      )}
    </>
  );
}
