/** One metered action on the pricing page (`GET /api/usage/meters`). */
export interface TUsageMeter {
  resource: 'messages' | 'images' | 'voice';
  used: number;
  /** `null` means the plan sets no cap, which the product treats as unlimited. */
  limit: number | null;
  unit: string;
}

export interface TUsageMeters {
  plan: string;
  /** Asia/Kolkata day bucket the counters are keyed by. */
  day: string;
  meters: TUsageMeter[];
}
