import { useCallback, useEffect, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, Spinner, Textarea } from '@librechat/client';
import { History, MessageSquare, Plus, Send, Trash2 } from 'lucide-react';
import type { StudyExecutor } from './api';
import type { StudySet } from './types';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import useLocalize from '~/hooks/useLocalize';
import { localizeStudy } from './labels';
import { cn } from '~/utils';

export interface TutorTabProps {
  set: StudySet;
  executor: StudyExecutor;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export default function TutorTab({ set, executor }: TutorTabProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const { sessions, session, sending } = state.tutor;
  const [draft, setDraft] = useState('');

  const loadSessions = useCallback(async () => {
    try {
      const loaded = await executor.listSessions(set.id);
      dispatch({ type: 'tutor_sessions_loaded', sessions: loaded });
    } catch {
      // The transcript stays usable without the session history rail.
    }
  }, [dispatch, executor, set.id]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleSend = async () => {
    const message = draft.trim();
    if (message === '' || sending) {
      return;
    }
    setDraft('');
    dispatch({ type: 'tutor_sending', sending: true });
    try {
      const result = await executor.sendTutorMessage(set.id, message, session?.id);
      dispatch({ type: 'tutor_session_loaded', session: result.session });
      dispatch({ type: 'tutor_sending', sending: false });
    } catch (error) {
      setDraft(message);
      dispatch({ type: 'tutor_sending', sending: false });
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localize, 'tutorReplyFailed'),
      });
    }
  };

  const handleResume = async (sessionId: string) => {
    try {
      const loaded = await executor.getSession(sessionId);
      dispatch({ type: 'tutor_session_loaded', session: loaded });
    } catch (error) {
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localize, 'errorGeneric'),
      });
    }
  };

  const handleDelete = async (sessionId: string) => {
    try {
      await executor.deleteSession(sessionId);
      if (session?.id === sessionId) {
        dispatch({ type: 'tutor_new' });
      }
      await loadSessions();
    } catch (error) {
      dispatch({
        type: 'error',
        error:
          error instanceof Error && error.message
            ? error.message
            : localizeStudy(localize, 'errorGeneric'),
      });
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        aria-label={localizeStudy(localize, 'tutorSessions')}
        className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-secondary">
            <History className="size-3.5" aria-hidden="true" />
            {localizeStudy(localize, 'tutorSessions')}
          </h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => dispatch({ type: 'tutor_new' })}
            data-testid="study-tutor-new"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {localizeStudy(localize, 'tutorNewSession')}
          </Button>
        </div>
        {sessions.length === 0 ? (
          <p className="text-xs text-text-secondary">
            {localizeStudy(localize, 'tutorNoSessions')}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {sessions.map((entry, index) => {
              const selected = entry.id === session?.id;
              const lastMessage = entry.messages[entry.messages.length - 1]?.content ?? '';
              return (
                <li key={entry.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleResume(entry.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                      selected
                        ? 'bg-surface-tertiary text-text-primary'
                        : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <span className="block font-medium">
                      {localizeStudy(localize, 'tutorSessionLabel', {
                        index: sessions.length - index,
                      })}
                    </span>
                    <span className="block truncate text-xs text-text-secondary">
                      {lastMessage}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={localizeStudy(localize, 'tutorDeleteSession')}
                    onClick={() => void handleDelete(entry.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="flex min-h-[28rem] flex-col rounded-xl border border-border-light bg-surface-secondary">
        <header className="border-b border-border-light px-4 py-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <MessageSquare className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'tutorHeading')}
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {localizeStudy(localize, 'tutorDescription')}
          </p>
        </header>

        {state.error != null && state.error !== '' ? (
          <div className="px-4 pt-3">
            <Alert variant="error">
              <span className="text-sm">{state.error}</span>
            </Alert>
          </div>
        ) : null}

        <div
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
          role="log"
          aria-live="polite"
          aria-label={localizeStudy(localize, 'tutorHeading')}
        >
          {session == null || session.messages.length === 0 ? (
            <p className="text-sm text-text-secondary">{localizeStudy(localize, 'tutorEmpty')}</p>
          ) : (
            session.messages.map((message, index) => {
              const isUser = message.role === 'user';
              return (
                <div
                  key={`${message.at}-${index}`}
                  className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}
                >
                  <span className="text-xs font-medium text-text-secondary">
                    {localizeStudy(localize, isUser ? 'tutorYou' : 'tutorAssistant')}
                    {message.at ? ` · ${formatTime(message.at)}` : ''}
                  </span>
                  <div
                    className={cn(
                      'max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-6',
                      isUser
                        ? 'bg-surface-inverted text-text-inverted'
                        : 'border border-border-light bg-surface-primary text-text-primary',
                    )}
                  >
                    {message.content}
                  </div>
                </div>
              );
            })
          )}
          {sending ? (
            <div className="flex items-center gap-2 text-xs text-text-secondary" role="status">
              <Spinner className="size-3.5" aria-hidden="true" />
              {localizeStudy(localize, 'tutorSending')}
            </div>
          ) : null}
        </div>

        <form
          className="flex flex-col gap-2 border-t border-border-light p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend();
          }}
        >
          <label htmlFor="study-tutor-input" className="sr-only">
            {localizeStudy(localize, 'tutorPlaceholder')}
          </label>
          <Textarea
            id="study-tutor-input"
            value={draft}
            rows={2}
            placeholder={localizeStudy(localize, 'tutorPlaceholder')}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void handleSend();
              }
            }}
          />
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={draft.trim() === '' || sending}
              data-testid="study-tutor-send"
            >
              <Send className="size-3.5" aria-hidden="true" />
              {localizeStudy(localize, 'tutorSend')}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
