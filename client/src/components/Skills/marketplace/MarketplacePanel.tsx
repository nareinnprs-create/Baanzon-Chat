import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Spinner } from '@librechat/client';
import type {
  MarketplaceAnalytics,
  MarketplaceKind,
  MarketplaceListing,
  MarketplaceReviewSummary,
} from '~/data-provider';
import { marketplaceApi } from '~/data-provider';
import { useAuthContext, useLocalize } from '~/hooks';
import { MARKETPLACE_LABELS as L } from './labels';

function messageOf(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { error?: string } } } | undefined)?.response?.data;
  return data?.error ?? fallback;
}

/**
 * Marketplace surface shared by Skills and Agents: published listings with
 * install/enable and reviews, the caller's own listings with unpublish and
 * analytics, and (for admins) the moderation queue with approve/reject/verify.
 */
export default function MarketplacePanel({ kind }: { kind: MarketplaceKind }) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const isAdmin = user?.role === 'ADMIN';

  const [published, setPublished] = useState<MarketplaceListing[]>([]);
  const [mine, setMine] = useState<MarketplaceListing[]>([]);
  const [analytics, setAnalytics] = useState<MarketplaceAnalytics[]>([]);
  const [queue, setQueue] = useState<MarketplaceListing[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [openReviews, setOpenReviews] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Record<string, MarketplaceReviewSummary>>({});
  const [ratingDraft, setRatingDraft] = useState<Record<string, number>>({});
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pub, mineRes, analyticsRes, queueRes] = await Promise.all([
        marketplaceApi.list(kind, { search }),
        marketplaceApi.list(kind, { mine: true }),
        marketplaceApi.analytics(kind),
        isAdmin ? marketplaceApi.moderationQueue(kind) : Promise.resolve({ listings: [] }),
      ]);
      setPublished(pub.listings ?? []);
      setMine(mineRes.listings ?? []);
      setAnalytics(analyticsRes.listings ?? []);
      setQueue(queueRes.listings ?? []);
    } catch (caught) {
      setError(messageOf(caught, localize(L.loadFailed)));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, kind, localize, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = useCallback(
    async (key: string, action: () => Promise<unknown>) => {
      setBusy(key);
      setActionError('');
      try {
        await action();
        await load();
      } catch (caught) {
        setActionError(messageOf(caught, localize(L.actionFailed)));
      } finally {
        setBusy(null);
      }
    },
    [load, localize],
  );

  const toggleReviews = useCallback(
    async (listing: MarketplaceListing) => {
      if (openReviews === listing.id) {
        setOpenReviews(null);
        return;
      }
      setOpenReviews(listing.id);
      try {
        const summary = await marketplaceApi.listReviews(kind, listing.id);
        setReviews((prev) => ({ ...prev, [listing.id]: summary }));
        setRatingDraft((prev) => ({
          ...prev,
          [listing.id]: summary.mine?.rating ?? 5,
        }));
      } catch (caught) {
        setActionError(messageOf(caught, localize(L.actionFailed)));
      }
    },
    [kind, localize, openReviews],
  );

  const submitReview = useCallback(
    async (listing: MarketplaceListing) => {
      const key = `review:${listing.id}`;
      setBusy(key);
      setActionError('');
      try {
        const summary = await marketplaceApi.submitReview(kind, listing.id, {
          rating: ratingDraft[listing.id] ?? 5,
          comment: commentDraft[listing.id] ?? '',
        });
        setReviews((prev) => ({ ...prev, [listing.id]: summary }));
        await load();
      } catch (caught) {
        setActionError(messageOf(caught, localize(L.actionFailed)));
      } finally {
        setBusy(null);
      }
    },
    [commentDraft, kind, load, localize, ratingDraft],
  );

  const unpublish = useCallback(
    (listing: MarketplaceListing) =>
      run(`unpublish:${listing.id}`, () =>
        kind === 'skill'
          ? marketplaceApi.unpublishSkill(listing.resourceId)
          : marketplaceApi.unpublishAgent(listing.resourceId),
      ),
    [kind, run],
  );

  const analyticsFor = (listingId: string) =>
    analytics.find((entry) => entry.listingId === listingId);

  return (
    <section
      aria-label={localize(L.heading)}
      data-testid="marketplace-panel"
      className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold text-text-primary">
          {localize(L.heading)}
        </h2>
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={localize(L.searchPlaceholder)}
          aria-label={localize(L.searchPlaceholder)}
          className="h-8 w-56"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
          {localize(L.refresh)}
        </Button>
      </div>

      {error ? (
        <Alert variant="error" data-testid="marketplace-error">
          {error}
        </Alert>
      ) : null}
      {actionError ? (
        <Alert variant="error" data-testid="marketplace-action-error">
          {actionError}
        </Alert>
      ) : null}
      {loading ? (
        <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
          <Spinner className="size-3.5" aria-hidden="true" />
          {localize(L.loading)}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{localize(L.publishedHeading)}</h3>
        {published.length === 0 ? (
          <p className="text-xs text-text-secondary">{localize(L.empty)}</p>
        ) : (
          <ul data-testid="marketplace-published" className="flex list-none flex-col gap-2 p-0">
            {published.map((listing) => {
              const summary = reviews[listing.id];
              const isOpen = openReviews === listing.id;
              const activeRating = listing.installed && listing.installEnabled;
              return (
                <li
                  key={listing.id}
                  data-testid="marketplace-listing"
                  className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-medium text-text-primary">
                        <span className="truncate">{listing.title}</span>
                        {listing.verified ? (
                          <span
                            data-testid="marketplace-verified"
                            className="rounded-full bg-status-success-subtle px-2 py-0.5 text-[11px] text-status-success"
                          >
                            {localize(L.verified)}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-text-secondary">{listing.description}</p>
                      <p className="text-xs text-text-secondary" data-testid="marketplace-rating">
                        {localize(L.average)}: {listing.rating.average} ({listing.rating.count}) ·{' '}
                        {localize(L.installs)}: {listing.installs}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        type="button"
                        variant={listing.installed ? 'outline' : 'default'}
                        size="sm"
                        disabled={busy === `install:${listing.id}`}
                        onClick={() =>
                          run(`install:${listing.id}`, () =>
                            marketplaceApi.install(kind, listing.id),
                          )
                        }
                      >
                        {listing.installed ? localize(L.installed) : localize(L.install)}
                      </Button>
                      {listing.installed ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy === `enable:${listing.id}`}
                          aria-pressed={activeRating}
                          onClick={() =>
                            run(`enable:${listing.id}`, () =>
                              marketplaceApi.setInstallEnabled(
                                kind,
                                listing.id,
                                !listing.installEnabled,
                              ),
                            )
                          }
                        >
                          {listing.installEnabled ? localize(L.disable) : localize(L.enable)}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-expanded={isOpen}
                        onClick={() => void toggleReviews(listing)}
                      >
                        {isOpen ? localize(L.hideReviews) : localize(L.reviews)}
                      </Button>
                    </div>
                  </div>

                  {isOpen ? (
                    <div
                      data-testid="marketplace-reviews"
                      className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-2"
                    >
                      <p className="text-xs text-text-secondary">
                        {localize(L.average)}: {summary?.average ?? listing.rating.average} (
                        {summary?.count ?? listing.rating.count})
                      </p>
                      {summary && summary.reviews.length > 0 ? (
                        <ul className="flex list-none flex-col gap-1 p-0">
                          {summary.reviews.map((review) => (
                            <li key={review.userId} className="text-xs text-text-primary">
                              <span className="font-medium">{review.rating}/5</span>{' '}
                              {review.comment}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-text-secondary">{localize(L.noReviews)}</p>
                      )}
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="flex flex-col text-xs text-text-secondary">
                          {localize(L.ratingLabel)}
                          <select
                            aria-label={localize(L.ratingLabel)}
                            value={ratingDraft[listing.id] ?? 5}
                            onChange={(event) =>
                              setRatingDraft((prev) => ({
                                ...prev,
                                [listing.id]: Number(event.target.value),
                              }))
                            }
                            className="mt-1 h-8 rounded-md border border-border-medium bg-surface-primary px-2 text-sm text-text-primary"
                          >
                            {[5, 4, 3, 2, 1].map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex min-w-0 flex-1 flex-col text-xs text-text-secondary">
                          {localize(L.commentLabel)}
                          <Input
                            value={commentDraft[listing.id] ?? ''}
                            onChange={(event) =>
                              setCommentDraft((prev) => ({
                                ...prev,
                                [listing.id]: event.target.value,
                              }))
                            }
                            aria-label={localize(L.commentLabel)}
                            className="mt-1 h-8"
                          />
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy === `review:${listing.id}`}
                          onClick={() => void submitReview(listing)}
                        >
                          {localize(L.submitReview)}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{localize(L.mineHeading)}</h3>
        {mine.length === 0 ? (
          <p className="text-xs text-text-secondary">{localize(L.empty)}</p>
        ) : (
          <ul data-testid="marketplace-mine" className="flex list-none flex-col gap-2 p-0">
            {mine.map((listing) => {
              const stats = analyticsFor(listing.id);
              return (
                <li
                  key={listing.id}
                  data-testid="marketplace-mine-item"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-light bg-surface-primary p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary">{listing.title}</p>
                    <p className="text-xs text-text-secondary">
                      {localize(L.status)}: {listing.status}
                    </p>
                    <p className="text-xs text-text-secondary" data-testid="marketplace-analytics">
                      {localize(L.views)}: {stats?.views ?? listing.views} · {localize(L.installs)}:{' '}
                      {stats?.installs ?? listing.installs} · {localize(L.reviews)}:{' '}
                      {stats?.reviews ?? listing.rating.count} · {localize(L.average)}:{' '}
                      {stats?.averageRating ?? listing.rating.average}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy === `unpublish:${listing.id}`}
                    onClick={() => void unpublish(listing)}
                  >
                    {localize(L.unpublish)}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {isAdmin ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text-primary">
            {localize(L.moderationHeading)}
          </h3>
          {queue.length === 0 ? (
            <p className="text-xs text-text-secondary">{localize(L.empty)}</p>
          ) : (
            <ul data-testid="marketplace-moderation" className="flex list-none flex-col gap-2 p-0">
              {queue.map((listing) => (
                <li
                  key={listing.id}
                  data-testid="marketplace-moderation-item"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-light bg-surface-primary p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary">{listing.title}</p>
                    <p className="text-xs text-text-secondary">{listing.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy === `approve:${listing.id}`}
                      onClick={() =>
                        run(`approve:${listing.id}`, () =>
                          marketplaceApi.moderate(kind, listing.id, { action: 'approve' }),
                        )
                      }
                    >
                      {localize(L.approve)}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy === `reject:${listing.id}`}
                      onClick={() =>
                        run(`reject:${listing.id}`, () =>
                          marketplaceApi.moderate(kind, listing.id, { action: 'reject' }),
                        )
                      }
                    >
                      {localize(L.reject)}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy === `verify:${listing.id}`}
                      onClick={() =>
                        run(`verify:${listing.id}`, () =>
                          marketplaceApi.verify(kind, listing.id, !listing.verified),
                        )
                      }
                    >
                      {listing.verified ? localize(L.unverify) : localize(L.verify)}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
