import React, { useEffect, useState } from 'react';
import { Button, Spinner } from '@librechat/client';
import { QueryKeys } from 'librechat-data-provider';
import { AlertCircle, Sparkles } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { TPlayProduct } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useBillingPlayProducts, useVerifyBillingPlayPurchase } from '~/data-provider';
import { useLocalize } from '~/hooks';

/** The Play Billing service origin for the Digital Goods API inside a TWA. */
const PLAY_SERVICE = 'https://play.google.com/billing';

type DigitalGoodsService = {
  getDetails(
    skus: string[],
  ): Promise<Array<{ itemId: string; title: string; prices: { price: string }[] }>>;
  purchase(sku: string): Promise<{ purchaseToken: string; signature?: string }>;
};

async function getPlayService(): Promise<DigitalGoodsService | null> {
  if (typeof window === 'undefined' || !('getDigitalGoodsService' in window)) {
    return null;
  }
  try {
    return (await (
      window as unknown as {
        getDigitalGoodsService: (origin: string) => Promise<DigitalGoodsService>;
      }
    ).getDigitalGoodsService(PLAY_SERVICE)) as DigitalGoodsService;
  } catch {
    return null;
  }
}

type PlayDetail = { itemId: string; title: string; price: string };

export default function PlayBilling() {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const productsQuery = useBillingPlayProducts();
  const verify = useVerifyBillingPlayPurchase();
  const [service, setService] = useState<DigitalGoodsService | null>(null);
  const [serviceChecked, setServiceChecked] = useState(false);
  const [details, setDetails] = useState<PlayDetail[]>([]);
  const [busySku, setBusySku] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getPlayService().then((svc) => {
      if (cancelled) {
        return;
      }
      setService(svc);
      setServiceChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const skus = (productsQuery.data?.items ?? []).map((p: TPlayProduct) => p.sku);
    if (!service || skus.length === 0) {
      return;
    }
    let cancelled = false;
    void service
      .getDetails(skus)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setDetails(
          result.map((d) => ({
            itemId: d.itemId,
            title: d.title,
            price: d.prices?.[0]?.price ?? '',
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [service, productsQuery.data]);

  const detailFor = (sku: string): PlayDetail | undefined => details.find((d) => d.itemId === sku);

  const buy = async (product: TPlayProduct) => {
    if (!service) {
      return;
    }
    setBusySku(product.sku);
    setError('');
    try {
      const result = await service.purchase(product.sku);
      await verify.mutateAsync(
        { purchaseToken: result.purchaseToken, productId: product.sku },
        {
          onSuccess: () => {
            void queryClient.invalidateQueries([QueryKeys.billingSubscription]);
          },
        },
      );
    } catch (e) {
      setError((e as Error)?.message || localize('com_ui_checkout_error'));
    } finally {
      setBusySku('');
    }
  };

  if (serviceChecked && !service) {
    // No Play Billing service (sideload, browser): fall back to the web hint.
    return (
      <div className="mt-4 flex items-start gap-2 rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-secondary">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{localize('com_ui_pricing_on_web')}</span>
      </div>
    );
  }

  const products = productsQuery.data?.items ?? [];
  const labelFor = (sku: string): string =>
    products.find((p) => p.sku === sku)?.kind === 'pack'
      ? localize('com_ui_pricing_topup')
      : localize('com_ui_pricing_subscribe');

  let content: React.ReactNode;
  if (productsQuery.isLoading || !serviceChecked) {
    content = (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-24 items-center justify-center gap-2 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        <span className="sr-only">{localize('com_ui_pricing_loading')}</span>
      </div>
    );
  } else if (productsQuery.isError === true) {
    content = (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-error-border bg-status-error-subtle p-3 text-sm text-status-error"
      >
        <span>
          {localize('com_ui_pricing_play_error' as TranslationKeys, {
            defaultValue: "We couldn't load Google Play products.",
          })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void productsQuery.refetch?.()}
        >
          {localize('com_ui_retry')}
        </Button>
      </div>
    );
  } else if (products.length === 0) {
    content = (
      <p className="rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-secondary">
        {localize('com_ui_pricing_play_empty' as TranslationKeys, {
          defaultValue: 'No Google Play products are available right now.',
        })}
      </p>
    );
  } else {
    content = (
      <div className="grid gap-3 sm:grid-cols-2">
        {products.map((product) => {
          const detail = detailFor(product.sku);
          const isPack = product.kind === 'pack';
          return (
            <div
              key={product.sku}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-light bg-surface-primary p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-text-primary">
                    {detail?.title || product.sku}
                  </p>
                  <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                    {isPack ? localize('com_ui_pricing_packs') : localize('com_ui_pricing_plans')}
                  </span>
                </div>
                <p className="mt-1 text-sm tabular-nums text-text-secondary">
                  {detail?.price || '—'}
                </p>
              </div>
              <Button
                variant={isPack ? 'outline' : 'submit'}
                onClick={() => void buy(product)}
                disabled={busySku === product.sku}
              >
                {busySku === product.sku ? (
                  <Spinner className="size-4" aria-hidden="true" />
                ) : (
                  <>
                    <Sparkles className="icon-md" aria-hidden="true" />
                    {labelFor(product.sku)}
                  </>
                )}
              </Button>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section className="mt-4 flex flex-col gap-3" aria-label={localize('com_ui_pricing_title')}>
      <div className="rounded-xl border border-border-light bg-surface-secondary p-3 text-sm text-text-secondary">
        <p className="font-medium text-text-primary">
          {localize('com_ui_pricing_play_title' as TranslationKeys, {
            defaultValue: 'Google Play billing',
          })}
        </p>
        <p className="mt-0.5 text-xs">
          {localize('com_ui_pricing_play_note' as TranslationKeys, {
            defaultValue:
              'Purchases are billed through Google Play. Manage or cancel subscriptions in the Play Store.',
          })}
        </p>
        <p className="mt-1 text-xs">{localize('com_ui_student_play_note')}</p>
      </div>
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-status-error-border bg-status-error-subtle p-3 text-sm text-status-error"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {content}
    </section>
  );
}
