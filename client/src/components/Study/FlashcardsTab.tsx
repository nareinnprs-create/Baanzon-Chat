/* eslint-disable no-nested-ternary -- compact review-state branches */
import { useAtomValue, useSetAtom } from 'jotai';
import { Alert, Button, Spinner } from '@librechat/client';
import { Layers, RefreshCw, RotateCcw } from 'lucide-react';
import type { FlashcardRating, StudySet } from './types';
import type { StudyExecutor } from './api';
import { dispatchStudyAtom, studyStateAtom } from './atoms';
import useLocalize from '~/hooks/useLocalize';
import { localizeStudy } from './labels';
import { cn } from '~/utils';

export interface FlashcardsTabProps {
  set: StudySet;
  executor: StudyExecutor;
}

export default function FlashcardsTab({ set, executor }: FlashcardsTabProps) {
  const localize = useLocalize();
  const state = useAtomValue(studyStateAtom);
  const dispatch = useSetAtom(dispatchStudyAtom);
  const { index, flipped } = state.flashcard;
  const cards = set.flashcards;
  const generating = state.busy === 'flashcards';
  const reviewing = state.busy === 'review';
  const dueCount = cards.filter((card) => {
    const due = Date.parse(card.dueAt);
    return Number.isNaN(due) || due <= Date.now();
  }).length;
  const card = index < cards.length ? cards[index] : null;

  const handleGenerate = async () => {
    dispatch({ type: 'busy', busy: 'flashcards' });
    dispatch({ type: 'notice', notice: null });
    try {
      const result = await executor.generateFlashcards(set.id, { count: 8 });
      dispatch({ type: 'set_updated', set: result.set });
      if (cards.length === 0) {
        dispatch({ type: 'flashcard_index', index: 0 });
      }
      dispatch({ type: 'busy', busy: null });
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

  const handleRate = async (rating: FlashcardRating) => {
    if (!card || reviewing) {
      return;
    }
    dispatch({ type: 'busy', busy: 'review' });
    try {
      const result = await executor.reviewFlashcard(set.id, card.id, rating);
      dispatch({ type: 'set_updated', set: result.set });
      dispatch({ type: 'progress_loaded', progress: result.progress });
      dispatch({ type: 'flashcard_index', index: index + 1 });
      dispatch({ type: 'busy', busy: null });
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <Layers className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'flashcardsHeading')}
          </h2>
          <p className="mt-1 text-xs text-text-secondary">
            {localizeStudy(localize, 'flashcardsDescription')}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={generating}
          onClick={() => void handleGenerate()}
          data-testid="study-flashcards-generate"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {localizeStudy(localize, generating ? 'flashcardsGenerating' : 'flashcardsGenerate')}
        </Button>
      </div>

      {state.error != null && state.error !== '' ? (
        <Alert variant="error">
          <span className="text-sm">{state.error}</span>
        </Alert>
      ) : null}

      {cards.length === 0 ? (
        <p className="rounded-xl border border-border-light bg-surface-secondary p-4 text-sm text-text-secondary">
          {localizeStudy(localize, 'flashcardsEmpty')}
        </p>
      ) : card == null ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-border-light bg-surface-secondary p-8 text-center">
          <h3 className="text-base font-semibold text-text-primary">
            {localizeStudy(localize, 'flashcardsDoneTitle')}
          </h3>
          <p className="text-sm text-text-secondary">
            {localizeStudy(localize, 'flashcardsDoneDescription')}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => dispatch({ type: 'flashcard_index', index: 0 })}
            data-testid="study-flashcards-restart"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {localizeStudy(localize, 'flashcardsRestart')}
          </Button>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
            <span data-testid="study-flashcards-progress">
              {localizeStudy(localize, 'flashcardsProgress', {
                current: index + 1,
                total: cards.length,
              })}
            </span>
            <span className="flex items-center gap-3">
              <span>{localizeStudy(localize, 'flashcardsDue', { count: dueCount })}</span>
              <span aria-hidden="true">·</span>
              <span>
                {localizeStudy(localize, 'flashcardsReviewed')}: {card.reviews}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => dispatch({ type: 'flashcard_flip' })}
            aria-label={localizeStudy(
              localize,
              flipped ? 'flashcardsFront' : 'flashcardsShowAnswer',
            )}
            data-testid="study-flashcard"
            className="flex min-h-64 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border-light bg-surface-secondary p-6 text-center transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localizeStudy(localize, flipped ? 'flashcardsBack' : 'flashcardsFront')}
            </span>
            <span
              className={cn(
                'text-lg font-medium leading-8 text-text-primary',
                flipped ? 'whitespace-pre-wrap' : '',
              )}
            >
              {flipped ? card.back : card.front}
            </span>
            <span className="mt-2 text-xs text-text-secondary">
              {localizeStudy(localize, flipped ? 'flashcardsFlip' : 'flashcardsShowAnswer')}
            </span>
          </button>

          {flipped ? (
            <section
              className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-4"
              aria-label={localizeStudy(localize, 'flashcardsRatingLabel')}
            >
              <p className="text-xs font-medium text-text-secondary">
                {localizeStudy(localize, 'flashcardsRatingLabel')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reviewing}
                  onClick={() => void handleRate('again')}
                  data-testid="study-flashcard-again"
                >
                  {reviewing ? <Spinner className="size-3.5" aria-hidden="true" /> : null}
                  {localizeStudy(localize, 'flashcardsAgain')}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={reviewing}
                  onClick={() => void handleRate('good')}
                  data-testid="study-flashcard-good"
                >
                  {localizeStudy(localize, 'flashcardsGood')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reviewing}
                  onClick={() => void handleRate('easy')}
                  data-testid="study-flashcard-easy"
                >
                  {localizeStudy(localize, 'flashcardsEasy')}
                </Button>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
