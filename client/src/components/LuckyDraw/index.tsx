import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Sparkles, Ticket } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useDocumentTitle, useLocalize } from '~/hooks';
import { useAuthContext } from '~/hooks/AuthContext';

type Status = {
  phase: 'upcoming' | 'open' | 'closed' | 'drawn';
  entered: boolean;
  entryNumber: string | null;
  canEnter: boolean;
  prize: string;
  winners: number;
  endsAt: string;
  drawAt: string;
  seedHash?: string | null;
  seed?: string | null;
  winnersList?: Array<{ name: string; entryNumber: string }> | null;
};

const DEFAULT_PRIZE = 'iPhone 18 Pro 256 GB';

const RULES: TranslationKeys[] = [
  'com_lucky_rule_1',
  'com_lucky_rule_2',
  'com_lucky_rule_3',
  'com_lucky_rule_4',
  'com_lucky_rule_5',
  'com_lucky_rule_6',
  'com_lucky_rule_7',
  'com_lucky_rule_8',
];

function useCountdown(endsAt?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    if (!endsAt) {
      return null;
    }
    const diff = Math.max(0, new Date(endsAt).getTime() - now);
    const days = Math.floor(diff / 86_400_000);
    const hours = Math.floor((diff % 86_400_000) / 3_600_000);
    const minutes = Math.floor((diff % 3_600_000) / 60_000);
    return { days, hours, minutes, over: diff === 0 };
  }, [endsAt, now]);
}

export default function LuckyDraw() {
  const t = useLocalize();
  const { token } = useAuthContext();
  useDocumentTitle(t('com_lucky_title'));
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [entering, setEntering] = useState(false);
  const countdown = useCountdown(status?.endsAt);

  const closedMessage = (phase?: Status['phase']) => {
    if (phase === 'drawn') {
      return t('com_lucky_drawn');
    }
    if (phase === 'closed') {
      return t('com_lucky_closed');
    }
    return t('com_lucky_not_eligible');
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/lucky-draw/status', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error('status');
      }
      setStatus(await res.json());
    } catch {
      setError(t('com_lucky_error'));
    }
  }, [token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const enter = async () => {
    if (entering) {
      return;
    }
    setEntering(true);
    setError('');
    try {
      const res = await fetch('/api/lucky-draw/enter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data?.message === 'string' ? data.message : t('com_lucky_enter_error'));
        if (data?.phase) {
          setStatus(data);
        }
        return;
      }
      setStatus(data);
    } catch {
      setError(t('com_lucky_enter_error'));
    } finally {
      setEntering(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface-primary">
      <div className="mx-auto w-full max-w-3xl px-5 py-10 pb-28">
        <Link
          to="/c/new"
          className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('com_lucky_back')}
        </Link>

        <div className="mt-6 flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-primary/10">
            <Sparkles className="size-5 text-accent-primary" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-text-primary">
              {t('com_lucky_title')}
            </h1>
            <p className="mt-1 text-sm text-text-secondary">{t('com_lucky_sub')}</p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-border-light bg-surface-secondary p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-text-secondary">
                {t('com_lucky_prize')}
              </p>
              <p className="mt-1 text-xl font-medium text-text-primary">
                {status?.prize ?? DEFAULT_PRIZE}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-text-secondary">{t('com_lucky_winners_count')}</p>
              <p className="text-xl font-medium text-text-primary">{status?.winners ?? 10}</p>
            </div>
          </div>

          {countdown && status?.phase === 'open' && (
            <div className="mt-4 flex gap-4 border-t border-border-light pt-4 text-sm text-text-secondary">
              <span>
                {t('com_lucky_ends')}:{' '}
                <strong className="text-text-primary">
                  {countdown.days}
                  {t('com_lucky_days')}
                </strong>
              </span>
              <span>
                {countdown.hours}
                {t('com_lucky_hours')} {countdown.minutes}
                {t('com_lucky_minutes')}
              </span>
            </div>
          )}
        </div>

        {error !== '' && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-status-error-border bg-status-error-subtle p-3 text-sm text-text-primary"
          >
            {error}
          </p>
        )}

        {status?.entered && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-success-border bg-status-success-subtle p-5">
            <div className="flex items-center gap-3">
              <Check className="size-5 text-status-success" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-text-primary">{t('com_lucky_entered')}</p>
                <p className="text-xs text-text-secondary">{t('com_lucky_entry_number')}</p>
              </div>
            </div>
            <p className="font-mono text-lg font-semibold tracking-wider text-text-primary">
              {status.entryNumber}
            </p>
          </div>
        )}
        {status && !status.entered && status.canEnter && (
          <button
            type="button"
            onClick={enter}
            disabled={entering}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-surface-submit px-5 py-3 text-sm font-medium text-text-inverted transition-colors hover:bg-surface-submit-hover disabled:opacity-60"
          >
            <Ticket className="size-4" aria-hidden="true" />
            {entering ? t('com_lucky_entering') : t('com_lucky_enter')}
          </button>
        )}
        {status && !status.entered && !status.canEnter && (
          <p className="mt-4 rounded-2xl border border-border-light bg-surface-secondary p-4 text-sm text-text-secondary">
            {closedMessage(status.phase)}
          </p>
        )}

        {status?.winnersList && status.winnersList.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-medium text-text-primary">
              {t('com_lucky_winners_title')}
            </h2>
            <ul className="mt-3 divide-y divide-border-light rounded-2xl border border-border-light bg-surface-secondary">
              {status.winnersList.map((winner) => (
                <li
                  key={winner.entryNumber}
                  className="flex items-center justify-between px-4 py-3 text-sm"
                >
                  <span className="text-text-primary">{winner.name}</span>
                  <span className="font-mono text-text-secondary">{winner.entryNumber}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {status?.seedHash && (
          <p className="mt-6 break-all text-xs text-text-secondary">
            {t('com_lucky_seed')}: <span className="font-mono">{status.seedHash}</span>
            {status.seed ? ` · ${status.seed}` : ''}
          </p>
        )}

        <section id="rules" className="mt-10">
          <h2 className="text-lg font-medium text-text-primary">{t('com_lucky_rules_title')}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-text-secondary">
            {RULES.map((rule) => (
              <li key={rule}>{t(rule)}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
