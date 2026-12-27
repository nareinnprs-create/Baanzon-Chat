import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useAuthContext, useLocalize } from '~/hooks';

type Status = {
  phase: 'upcoming' | 'open' | 'closed' | 'drawn';
  entered: boolean;
  entryNumber: string | null;
};

/** Landing strip for the campaign: entry state, one tap to the page. */
export default function LuckyDrawCard() {
  const { token } = useAuthContext();
  const t = useLocalize();
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    fetch('/api/lucky-draw/status', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Status | null) => {
        if (!cancelled) {
          setStatus(data);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!status || status.phase === 'upcoming') {
    return null;
  }

  return (
    <Link
      to="/lucky-draw"
      className="animate-fadeIn mt-3 inline-flex min-h-11 w-fit max-w-full items-start gap-2 rounded-2xl border border-border-light bg-surface-secondary px-4 py-2.5 text-left text-sm leading-5 text-text-secondary transition-colors hover:border-border-medium hover:text-text-primary sm:items-center sm:rounded-full sm:py-2 sm:text-left"
    >
      <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-primary sm:mt-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {status.entered
          ? t('com_lucky_card_entered', { 0: status.entryNumber ?? '' })
          : t('com_lucky_card_cta')}
      </span>
    </Link>
  );
}
