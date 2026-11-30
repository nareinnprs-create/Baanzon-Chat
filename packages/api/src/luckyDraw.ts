import { createHash, randomBytes, randomInt } from 'node:crypto';

/**
 * Lucky draw campaign rules. The dates are IST instants; `Date` compares the
 * absolute instant, so the server can run in any timezone.
 */
export type LuckyDrawCampaign = {
  id: string;
  startsAt: string;
  endsAt: string;
  drawAt: string;
  prize: string;
  winners: number;
  alternates: number;
};

export const LUCKY_DRAW: LuckyDrawCampaign = {
  id: 'iphone18-2026',
  startsAt: '2026-11-30T00:00:00+05:30',
  endsAt: '2026-12-31T23:59:59+05:30',
  drawAt: '2027-01-01T10:00:00+05:30',
  prize: 'iPhone 18 Pro 256 GB',
  winners: 10,
  alternates: 20,
};

export type CampaignPhase = 'upcoming' | 'open' | 'closed' | 'drawn';

export function campaignPhase(
  now: Date,
  campaign: LuckyDrawCampaign = LUCKY_DRAW,
  drawn = false,
): CampaignPhase {
  if (drawn) {
    return 'drawn';
  }
  if (now.getTime() < new Date(campaign.startsAt).getTime()) {
    return 'upcoming';
  }
  if (now.getTime() <= new Date(campaign.endsAt).getTime()) {
    return 'open';
  }
  return 'closed';
}

export function isCampaignOpen(now: Date, campaign: LuckyDrawCampaign = LUCKY_DRAW): boolean {
  return campaignPhase(now, campaign) === 'open';
}

/** No 0/O/1/I: the number is read aloud and typed by support. */
const ENTRY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeEntryNumber(random: (max: number) => number = randomInt, length = 6): string {
  let value = '';
  for (let index = 0; index < length; index += 1) {
    value += ENTRY_ALPHABET[random(ENTRY_ALPHABET.length)];
  }
  return `BZ-${value}`;
}

/** Fisher-Yates on a copy; the caller injects the RNG so the draw is testable. */
export function shuffle<T>(items: readonly T[], random: (max: number) => number = randomInt): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = random(index + 1);
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export type DrawSelection<T> = { winners: T[]; alternates: T[] };

/** Picks winners first, then ordered alternates, from one shuffled set. */
export function drawSelection<T>(
  entries: readonly T[],
  campaign: LuckyDrawCampaign = LUCKY_DRAW,
  random: (max: number) => number = randomInt,
): DrawSelection<T> {
  const shuffled = shuffle(entries, random);
  return {
    winners: shuffled.slice(0, campaign.winners),
    alternates: shuffled.slice(campaign.winners, campaign.winners + campaign.alternates),
  };
}

export function makeSeed(): string {
  return randomBytes(32).toString('hex');
}

export function seedHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

/** Stable hash of the entrant set, so the draw can be audited afterwards. */
export function entrySetHash(entries: ReadonlyArray<{ userId: string }>): string {
  const ids = entries.map((entry) => entry.userId).sort();
  return createHash('sha256').update(ids.join('\n')).digest('hex');
}
