import { useState, type FormEvent } from 'react';
import { Users } from 'lucide-react';
import { Button, Input, Label, Textarea } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Expert, ExpertBooking } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  ResultBlock,
  SectionCard,
  StatusBadge,
  ValueList,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

function expertName(expert: Expert): string {
  return expert.name ?? expert.id;
}

function expertRole(expert: Expert): string {
  const role = expert.role ?? expert.title ?? expert.expertise ?? '';
  return typeof role === 'string' ? role : '';
}

function expertRate(expert: Expert): number | undefined {
  return expert.priceInr ?? expert.rate ?? expert.rateInr ?? expert.hourlyRate;
}

function expertBio(expert: Expert): string | undefined {
  return expert.bio ?? expert.description;
}

export default function ExpertsWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rating, setRating] = useState('5');
  const [review, setReview] = useState('');
  const [topic, setTopic] = useState('');
  const [slot, setSlot] = useState('');
  const [rateResult, setRateResult] = useState<unknown>(null);
  const [bookResult, setBookResult] = useState<unknown>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  const [bookError, setBookError] = useState<string | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<Record<string, string>>({});
  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [bookingActionError, setBookingActionError] = useState<string | null>(null);
  const [bookingActionResult, setBookingActionResult] = useState<unknown>(null);

  const expertsQuery = useQuery(
    ['india', 'experts', { q: q.trim(), role: role.trim() }],
    () => indiaApi.getExperts({ q: q.trim(), role: role.trim() }),
    { staleTime: 30_000, keepPreviousData: true },
  );

  const experts = expertsQuery.data?.experts ?? [];
  const listSelected = experts.find((expert) => expert.id === selectedId) ?? null;

  const bookingsQuery = useQuery(['india', 'experts', 'bookings'], () => indiaApi.getBookings(), {
    staleTime: 15_000,
  });
  const bookings: ExpertBooking[] = bookingsQuery.data?.bookings ?? [];

  const detailQuery = useQuery(
    ['india', 'experts', 'detail', selectedId],
    () => indiaApi.getExpert(selectedId as string),
    { enabled: selectedId != null, staleTime: 30_000 },
  );

  const rawDetail = detailQuery.data as unknown as (Expert & { expert?: Expert }) | undefined;
  const selected: Expert | null = rawDetail?.expert ?? rawDetail ?? listSelected ?? null;

  const invalidateExperts = () => {
    void queryClient.invalidateQueries(['india', 'experts']);
  };

  const invalidateBookings = () => {
    void queryClient.invalidateQueries(['india', 'experts', 'bookings']);
  };

  const rateMutation = useMutation(
    (payload: { id: string; rating: number; review?: string }) =>
      indiaApi.rateExpert(payload.id, {
        rating: payload.rating,
        ...(payload.review != null ? { review: payload.review } : {}),
      }),
    {
      onSuccess: (result) => {
        setRateResult(result);
        setRateError(null);
        invalidateExperts();
      },
      onError: (error) => {
        setRateResult(null);
        setRateError(
          errorMessage(error, l('com_ui_india_experts_rate_error', 'Could not submit rating.')),
        );
      },
    },
  );

  const bookMutation = useMutation(
    (payload: { id: string; topic: string; slot?: string }) =>
      indiaApi.bookExpert(payload.id, {
        topic: payload.topic,
        ...(payload.slot != null ? { slot: payload.slot } : {}),
      }),
    {
      onSuccess: (result) => {
        setBookResult(result);
        setBookError(null);
        invalidateExperts();
        invalidateBookings();
      },
      onError: (error) => {
        setBookResult(null);
        setBookError(
          errorMessage(error, l('com_ui_india_experts_book_error', 'Could not book expert.')),
        );
      },
    },
  );

  const bookingActionMutation = useMutation(
    (payload: {
      id: string;
      action:
        | 'confirm'
        | 'complete'
        | 'cancel'
        | 'reschedule'
        | 'payment'
        | 'settle'
        | 'refund'
        | 'payout-approve'
        | 'payout-paid'
        | 'payout-failed'
        | 'payout-retry';
      slot?: string;
      payoutRef?: string;
    }) => {
      switch (payload.action) {
        case 'confirm':
          return indiaApi.updateBookingStatus(payload.id, { status: 'confirmed' });
        case 'complete':
          return indiaApi.updateBookingStatus(payload.id, { status: 'completed' });
        case 'cancel':
          return indiaApi.cancelBooking(payload.id);
        case 'reschedule':
          return indiaApi.rescheduleBooking(payload.id, payload.slot ?? '');
        case 'settle':
          return indiaApi.settleBookingPayment(payload.id);
        case 'refund':
          return indiaApi.refundBookingPayment(payload.id, {});
        case 'payout-approve':
          return indiaApi.updateBookingPayoutStatus(payload.id, { payoutStatus: 'approved' });
        case 'payout-paid':
          return indiaApi.updateBookingPayoutStatus(payload.id, {
            payoutStatus: 'paid',
            payoutRef: payload.payoutRef ?? '',
          });
        case 'payout-failed':
          return indiaApi.updateBookingPayoutStatus(payload.id, { payoutStatus: 'failed' });
        case 'payout-retry':
          return indiaApi.updateBookingPayoutStatus(payload.id, { payoutStatus: 'pending' });
        default:
          return indiaApi.initiateBookingPayment(payload.id);
      }
    },
    {
      onSuccess: (result) => {
        setBookingActionResult(result);
        setBookingActionError(null);
        invalidateBookings();
        invalidateExperts();
      },
      onError: (error) => {
        setBookingActionResult(null);
        setBookingActionError(
          errorMessage(
            error,
            l('com_ui_india_experts_booking_action_error', 'Could not update booking.'),
          ),
        );
      },
    },
  );

  const handleSelect = (expert: Expert) => {
    setSelectedId(expert.id);
    setRateResult(null);
    setBookResult(null);
    setRateError(null);
    setBookError(null);
    setReview('');
    setTopic('');
    setSlot('');
  };

  const handleRate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selected == null) {
      return;
    }
    const numeric = Number(rating);
    if (!Number.isFinite(numeric) || numeric < 1 || numeric > 5) {
      setRateError(l('com_ui_india_experts_rating_invalid', 'Choose a rating from 1 to 5.'));
      return;
    }
    rateMutation.mutate({
      id: selected.id,
      rating: numeric,
      ...(review.trim() !== '' ? { review: review.trim() } : {}),
    });
  };

  const handleBook = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selected == null || topic.trim() === '') {
      return;
    }
    bookMutation.mutate({
      id: selected.id,
      topic: topic.trim(),
      ...(slot.trim() !== '' ? { slot: slot.trim() } : {}),
    });
  };

  return (
    <WorkspaceShell
      title={l('com_ui_india_experts_title', 'Experts')}
      description={l(
        'com_ui_india_experts_description',
        'Find Indian domain experts, review their profile and rates, then rate or book a session.',
      )}
      icon={<Users className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard title={l('com_ui_india_experts_browse_title', 'Find an expert')}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-experts-q" className="text-xs text-text-secondary">
                {l('com_ui_india_experts_search_label', 'Search experts')}
              </Label>
              <Input
                id="india-experts-q"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder={l(
                  'com_ui_india_experts_search_placeholder',
                  'e.g. GST, NEET, crop advisory',
                )}
              />
            </div>
            <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-experts-role" className="text-xs text-text-secondary">
                {l('com_ui_india_experts_role_label', 'Role')}
              </Label>
              <Input
                id="india-experts-role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
                placeholder={l('com_ui_india_experts_role_placeholder', 'e.g. CA, doctor, lawyer')}
              />
            </div>
          </div>

          {expertsQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_experts_loading', 'Loading experts...')} />
          ) : expertsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                expertsQuery.error,
                l('com_ui_india_experts_error', 'Could not load experts.'),
              )}
              onRetry={() => void expertsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : experts.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_experts_empty', 'No experts match these filters.')}
            </EmptyMessage>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {experts.map((expert) => {
                const active = expert.id === selectedId;
                const rate = expertRate(expert);
                return (
                  <li key={expert.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelect(expert)}
                      className={`flex w-full flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary ${
                        active
                          ? 'border-border-medium bg-surface-tertiary'
                          : 'border-border-light bg-surface-secondary hover:bg-surface-hover'
                      }`}
                    >
                      <span className="text-sm font-semibold text-text-primary">
                        {expertName(expert)}
                      </span>
                      {expertRole(expert) !== '' && (
                        <span className="text-xs text-text-secondary">{expertRole(expert)}</span>
                      )}
                      <span className="flex flex-wrap items-center gap-1.5">
                        {typeof expert.rating === 'number' && (
                          <StatusBadge tone="info">★ {expert.rating}</StatusBadge>
                        )}
                        {rate != null && <StatusBadge tone="neutral">₹{rate}</StatusBadge>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        {selectedId != null && (
          <SectionCard
            title={
              selected != null
                ? expertName(selected)
                : l('com_ui_india_experts_detail_title', 'Expert details')
            }
            actions={
              detailQuery.isLoading ? (
                <StatusBadge tone="neutral">
                  {l('com_ui_india_experts_detail_loading', 'Loading profile...')}
                </StatusBadge>
              ) : undefined
            }
          >
            {detailQuery.isError ? (
              <ErrorAlert
                message={errorMessage(
                  detailQuery.error,
                  l('com_ui_india_experts_detail_error', 'Could not load expert details.'),
                )}
                onRetry={() => void detailQuery.refetch()}
                retryLabel={l('com_ui_india_retry', 'Retry')}
              />
            ) : selected == null ? (
              <EmptyMessage>
                {l('com_ui_india_experts_select', 'Select an expert to see details.')}
              </EmptyMessage>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {expertRole(selected) !== '' && (
                    <StatusBadge tone="info">{expertRole(selected)}</StatusBadge>
                  )}
                  {typeof selected.rating === 'number' && (
                    <StatusBadge tone="warning">★ {selected.rating}</StatusBadge>
                  )}
                  {expertRate(selected) != null && (
                    <StatusBadge tone="neutral">
                      ₹{expertRate(selected)} / {l('com_ui_india_experts_session', 'session')}
                    </StatusBadge>
                  )}
                  {typeof selected.sessions === 'number' && (
                    <StatusBadge tone="neutral">
                      {selected.sessions} {l('com_ui_india_experts_sessions', 'sessions')}
                    </StatusBadge>
                  )}
                  {typeof selected.reviewCount === 'number' && (
                    <StatusBadge tone="neutral">
                      {selected.reviewCount} {l('com_ui_india_experts_reviews', 'reviews')}
                    </StatusBadge>
                  )}
                  {selected.verified === true && (
                    <StatusBadge tone="success">
                      {l('com_ui_india_experts_verified', 'Verified')}
                    </StatusBadge>
                  )}
                </div>
                {expertBio(selected) != null && expertBio(selected) !== '' && (
                  <p className="whitespace-pre-wrap text-sm text-text-primary">
                    {expertBio(selected)}
                  </p>
                )}
                {expertBio(selected) == null && <ValueList value={selected} />}

                <div className="grid gap-4 border-t border-border-light pt-3 md:grid-cols-2">
                  <form onSubmit={handleRate} className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      {l('com_ui_india_experts_rate_title', 'Rate this expert')}
                    </h3>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="india-experts-rating" className="text-xs text-text-secondary">
                        {l('com_ui_india_experts_rating_label', 'Rating')}
                      </Label>
                      <select
                        id="india-experts-rating"
                        value={rating}
                        onChange={(event) => setRating(event.target.value)}
                        className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                      >
                        {[5, 4, 3, 2, 1].map((value) => (
                          <option key={value} value={String(value)}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="india-experts-review" className="text-xs text-text-secondary">
                        {l('com_ui_india_experts_review_label', 'Review (optional)')}
                      </Label>
                      <Textarea
                        id="india-experts-review"
                        value={review}
                        onChange={(event) => setReview(event.target.value)}
                        rows={2}
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={rateMutation.isLoading}
                      className="self-start"
                    >
                      {l('com_ui_india_experts_rate_button', 'Submit rating')}
                    </Button>
                  </form>

                  <form onSubmit={handleBook} className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      {l('com_ui_india_experts_book_title', 'Book a session')}
                    </h3>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="india-experts-topic" className="text-xs text-text-secondary">
                        {l('com_ui_india_experts_topic_label', 'Topic')}
                      </Label>
                      <Input
                        id="india-experts-topic"
                        value={topic}
                        onChange={(event) => setTopic(event.target.value)}
                        placeholder={l(
                          'com_ui_india_experts_topic_placeholder',
                          'What do you need help with?',
                        )}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="india-experts-slot" className="text-xs text-text-secondary">
                        {l('com_ui_india_experts_slot_label', 'Preferred slot (optional)')}
                      </Label>
                      <Input
                        id="india-experts-slot"
                        value={slot}
                        onChange={(event) => setSlot(event.target.value)}
                        placeholder={l(
                          'com_ui_india_experts_slot_placeholder',
                          'e.g. Tomorrow 5 PM',
                        )}
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="default"
                      size="sm"
                      disabled={bookMutation.isLoading || topic.trim() === ''}
                      className="self-start"
                    >
                      {l('com_ui_india_experts_book_button', 'Book expert')}
                    </Button>
                  </form>
                </div>
                {rateError != null && <ErrorAlert message={rateError} />}
                {bookError != null && <ErrorAlert message={bookError} />}
              </>
            )}
          </SectionCard>
        )}

        <SectionCard
          title={l('com_ui_india_experts_bookings_title', 'My bookings')}
          actions={
            bookingsQuery.isFetching ? (
              <StatusBadge tone="neutral">
                {l('com_ui_india_experts_bookings_loading', 'Loading bookings...')}
              </StatusBadge>
            ) : undefined
          }
        >
          {bookingsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                bookingsQuery.error,
                l('com_ui_india_experts_bookings_error', 'Could not load bookings.'),
              )}
              onRetry={() => void bookingsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : bookingsQuery.isLoading ? (
            <LoadingState
              label={l('com_ui_india_experts_bookings_loading', 'Loading bookings...')}
            />
          ) : bookings.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_experts_bookings_empty', 'No bookings yet.')}
            </EmptyMessage>
          ) : (
            <ul className="flex flex-col gap-2">
              {bookings.map((booking) => {
                const canManage = booking.status === 'requested' || booking.status === 'confirmed';
                const slotDraft = rescheduleSlots[booking.id] ?? '';
                const payoutRefDraft = payoutRefs[booking.id] ?? '';
                const payoutStatus = booking.payoutStatus ?? '';
                return (
                  <li
                    key={booking.id}
                    aria-label={`${booking.topic} booking`}
                    className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-3"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-text-primary">
                        {booking.topic}
                      </span>
                      <StatusBadge tone="neutral">{booking.status}</StatusBadge>
                      <StatusBadge tone={booking.paymentStatus === 'paid' ? 'success' : 'warning'}>
                        {booking.paymentStatus}
                      </StatusBadge>
                      {payoutStatus !== '' && payoutStatus !== 'not_configured' && (
                        <StatusBadge tone={payoutStatus === 'paid' ? 'success' : 'neutral'}>
                          {`payout: ${payoutStatus}`}
                        </StatusBadge>
                      )}
                      {booking.slot != null && booking.slot !== '' && (
                        <span className="text-xs text-text-secondary">{booking.slot}</span>
                      )}
                    </div>
                    <span className="text-xs text-text-secondary">{booking.expertName}</span>
                    {canManage && (
                      <div className="flex flex-wrap items-center gap-2">
                        {booking.status === 'requested' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bookingActionMutation.isLoading}
                            onClick={() =>
                              bookingActionMutation.mutate({ id: booking.id, action: 'confirm' })
                            }
                          >
                            {l('com_ui_india_experts_booking_confirm', 'Confirm booking')}
                          </Button>
                        )}
                        {booking.status === 'confirmed' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bookingActionMutation.isLoading}
                            onClick={() =>
                              bookingActionMutation.mutate({ id: booking.id, action: 'complete' })
                            }
                          >
                            {l('com_ui_india_experts_booking_complete', 'Mark completed')}
                          </Button>
                        )}
                        <Input
                          aria-label={l('com_ui_india_experts_booking_new_slot', 'New slot')}
                          value={slotDraft}
                          onChange={(event) =>
                            setRescheduleSlots((current) => ({
                              ...current,
                              [booking.id]: event.target.value,
                            }))
                          }
                          placeholder={l(
                            'com_ui_india_experts_booking_new_slot_placeholder',
                            'New slot, e.g. Wed 6 PM',
                          )}
                          className="h-9 max-w-[12rem]"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={bookingActionMutation.isLoading || slotDraft.trim() === ''}
                          onClick={() =>
                            bookingActionMutation.mutate({
                              id: booking.id,
                              action: 'reschedule',
                              slot: slotDraft.trim(),
                            })
                          }
                        >
                          {l('com_ui_india_experts_booking_reschedule', 'Reschedule')}
                        </Button>
                        {booking.paymentStatus !== 'paid' && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={bookingActionMutation.isLoading}
                              onClick={() =>
                                bookingActionMutation.mutate({ id: booking.id, action: 'payment' })
                              }
                            >
                              {l('com_ui_india_experts_booking_pay', 'Start payment')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={bookingActionMutation.isLoading}
                              onClick={() =>
                                bookingActionMutation.mutate({ id: booking.id, action: 'settle' })
                              }
                            >
                              {l('com_ui_india_experts_booking_settle', 'Mark paid (manual)')}
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={bookingActionMutation.isLoading}
                          onClick={() =>
                            bookingActionMutation.mutate({ id: booking.id, action: 'cancel' })
                          }
                        >
                          {l('com_ui_india_experts_booking_cancel', 'Cancel booking')}
                        </Button>
                      </div>
                    )}
                    {booking.paymentStatus === 'paid' && payoutStatus !== 'paid' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {payoutStatus === 'pending' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bookingActionMutation.isLoading}
                            onClick={() =>
                              bookingActionMutation.mutate({
                                id: booking.id,
                                action: 'payout-approve',
                              })
                            }
                          >
                            {l('com_ui_india_experts_payout_approve', 'Approve payout')}
                          </Button>
                        )}
                        {payoutStatus === 'failed' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bookingActionMutation.isLoading}
                            onClick={() =>
                              bookingActionMutation.mutate({
                                id: booking.id,
                                action: 'payout-retry',
                              })
                            }
                          >
                            {l(
                              'com_ui_india_experts_payout_retry',
                              'Retry payout (back to pending)',
                            )}
                          </Button>
                        )}
                        {payoutStatus === 'approved' && (
                          <>
                            <Input
                              aria-label={l('com_ui_india_experts_payout_ref', 'Payout reference')}
                              value={payoutRefDraft}
                              onChange={(event) =>
                                setPayoutRefs((current) => ({
                                  ...current,
                                  [booking.id]: event.target.value,
                                }))
                              }
                              placeholder={l(
                                'com_ui_india_experts_payout_ref_placeholder',
                                'UTR / payment reference',
                              )}
                              className="h-9 max-w-[12rem]"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={
                                bookingActionMutation.isLoading || payoutRefDraft.trim() === ''
                              }
                              onClick={() =>
                                bookingActionMutation.mutate({
                                  id: booking.id,
                                  action: 'payout-paid',
                                  payoutRef: payoutRefDraft.trim(),
                                })
                              }
                            >
                              {l('com_ui_india_experts_payout_paid', 'Mark payout paid')}
                            </Button>
                          </>
                        )}
                        {(payoutStatus === 'pending' || payoutStatus === 'approved') && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={bookingActionMutation.isLoading}
                            onClick={() =>
                              bookingActionMutation.mutate({
                                id: booking.id,
                                action: 'payout-failed',
                              })
                            }
                          >
                            {l('com_ui_india_experts_payout_failed', 'Mark payout failed')}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {bookingActionError != null && <ErrorAlert message={bookingActionError} />}
          {bookingActionResult != null && (
            <ResultBlock
              title={l('com_ui_india_experts_booking_result', 'Booking updated')}
              value={bookingActionResult}
            />
          )}
        </SectionCard>

        {rateResult != null && (
          <ResultBlock
            title={l('com_ui_india_experts_rate_result', 'Rating submitted')}
            value={rateResult}
          />
        )}
        {bookResult != null && (
          <ResultBlock
            title={l('com_ui_india_experts_book_result', 'Booking confirmation')}
            value={bookResult}
          />
        )}
      </div>
    </WorkspaceShell>
  );
}
