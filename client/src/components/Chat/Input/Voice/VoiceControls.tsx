import { useCallback, useEffect, useRef } from 'react';
import { Mic } from 'lucide-react';
import * as Ariakit from '@ariakit/react';
import { useToastContext } from '@librechat/client';
import type { RefObject } from 'react';
import type { TranslationKeys } from '~/hooks';
import { VOICE_CONTROL_BUTTON_CLASSES } from '~/components/Voice/controlStyles';
import { applyTranscript, type InsertionSlot } from './speech';
import { DIYA_OPEN_EVENT, useDiyaActive } from '~/components/Voice/events';
import useScribeRecording from './useScribeRecording';
import { useAuthToken } from '~/hooks/AuthContext';
import { useChatFormContext } from '~/Providers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const controlClasses = cn(
  VOICE_CONTROL_BUTTON_CLASSES,
  'animate-in fade-in duration-200 motion-reduce:animate-none',
);

function TooltipButton({
  label,
  testId,
  onClick,
  disabled,
  pressed,
  busy,
  children,
  ring,
  status,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  busy?: boolean;
  children: React.ReactNode;
  /** Pulsing "active" ring; static under prefers-reduced-motion. */
  ring?: boolean;
  /** Screen-reader announcements (aria-live), e.g. the listening state. */
  status?: React.ReactNode;
}) {
  return (
    <Ariakit.TooltipProvider placement="top" timeout={300}>
      <Ariakit.TooltipAnchor
        render={
          <span className="relative flex">
            {ring && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 animate-ping rounded-full border-2 border-current opacity-60 motion-reduce:animate-none"
              />
            )}
            <button
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={pressed}
              aria-busy={busy || undefined}
              data-testid={testId}
              onClick={onClick}
              disabled={disabled}
              className={cn(
                controlClasses,
                pressed && 'border-brand-celadon text-brand-celadon',
                busy && 'text-status-info',
              )}
            >
              {children}
            </button>
          </span>
        }
      />
      <Ariakit.Tooltip className="z-50 rounded-lg bg-surface-tertiary px-2 py-1 text-xs text-text-primary shadow-lg">
        {label}
      </Ariakit.Tooltip>
      {status}
    </Ariakit.TooltipProvider>
  );
}

/**
 * Dictation mic: records on the device and transcribes on our server, the same
 * path Diya uses. Works wherever capture works (Chromium, Firefox, iOS PWA),
 * detects the spoken language, and reports failures instead of going silent.
 * Text lands at the caret where dictation started.
 */
function VoiceMic({
  textAreaRef,
  isSubmitting,
  conversationId,
}: {
  textAreaRef: RefObject<HTMLTextAreaElement>;
  isSubmitting?: boolean;
  conversationId?: string | null;
}) {
  const localize = useLocalize();
  const methods = useChatFormContext();
  const token = useAuthToken();
  const { showToast } = useToastContext();
  const slotRef = useRef<InsertionSlot | null>(null);

  const onText = useCallback(
    (text: string) => {
      const dictation = text.trim();
      if (!dictation) {
        return;
      }
      const current = methods.getValues('text') ?? '';
      const caret =
        slotRef.current == null ? (textAreaRef.current?.selectionStart ?? undefined) : undefined;
      const next = applyTranscript(current, dictation, slotRef.current, caret);
      slotRef.current = next.slot;
      methods.setValue('text', next.text, { shouldValidate: true });
      const textarea = textAreaRef.current;
      if (textarea) {
        textarea.selectionStart = textarea.selectionEnd = next.cursor;
      }
    },
    [methods, textAreaRef],
  );

  const onError = useCallback(
    (key: TranslationKeys) => {
      showToast({ message: localize(key), status: 'error' });
    },
    [localize, showToast],
  );

  const {
    state,
    supported,
    toggle: toggleScribe,
    cancel,
  } = useScribeRecording({
    token,
    onText,
    onError,
  });
  const recording = state === 'recording';
  const busy = state === 'transcribing';
  const diyaActive = useDiyaActive();

  const toggle = useCallback(() => {
    if (diyaActive) {
      return;
    }
    if (recording) {
      toggleScribe();
      return;
    }
    // A new take starts a new insertion slot at the current caret.
    slotRef.current = null;
    toggleScribe();
  }, [diyaActive, recording, toggleScribe]);

  // Sending the message ends dictation: the take is dropped, not appended to
  // the next message.
  useEffect(() => {
    if (isSubmitting) {
      cancel();
    }
  }, [isSubmitting, cancel]);

  // Diya is taking the microphone; drop the take rather than fight for it.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handle = () => cancel();
    window.addEventListener(DIYA_OPEN_EVENT, handle);
    return () => window.removeEventListener(DIYA_OPEN_EVENT, handle);
  }, [cancel]);

  // Switching conversations must not carry dictation into the new thread.
  useEffect(() => {
    cancel();
    slotRef.current = null;
  }, [conversationId, cancel]);

  if (!supported) {
    return (
      <TooltipButton
        label={localize('com_ui_voice_unsupported')}
        testId="voice-mic-button"
        onClick={() => undefined}
        disabled
      >
        <Mic className="size-4" aria-hidden="true" />
      </TooltipButton>
    );
  }

  let label = localize('com_ui_voice_input');
  if (busy) {
    label = localize('com_ui_voice_transcribing');
  } else if (recording) {
    label = localize('com_ui_voice_listening');
  }

  return (
    <TooltipButton
      label={label}
      testId="voice-mic-button"
      onClick={toggle}
      disabled={busy || diyaActive}
      pressed={recording}
      busy={busy}
      ring={recording}
      status={
        recording || busy ? (
          <span role="status" aria-live="polite" className="sr-only">
            {label}
          </span>
        ) : null
      }
    >
      <Mic className="size-4" aria-hidden="true" />
    </TooltipButton>
  );
}

/** Voice in for the composer: the dictation mic. Read-aloud lives on each
 *  assistant message (message-level actions), matching ChatGPT. */
function VoiceControls({
  textAreaRef,
  isSubmitting,
  conversationId,
}: {
  textAreaRef: RefObject<HTMLTextAreaElement>;
  isSubmitting?: boolean;
  conversationId?: string | null;
}) {
  return (
    <VoiceMic
      textAreaRef={textAreaRef}
      isSubmitting={isSubmitting}
      conversationId={conversationId}
    />
  );
}

export default VoiceControls;
