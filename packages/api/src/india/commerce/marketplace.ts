import { CommerceError, requireString, type IndiaStore } from './errors';

export interface IndiaExpertReview {
  id: string;
  author: string;
  rating: number;
  review: string;
  createdAt: string;
  verifiedBooking?: boolean;
}

export interface IndiaExpertSeed {
  id: string;
  name: string;
  role: string;
  title: string;
  description: string;
  credentials: string[];
  languages: string[];
  priceInr: number;
  tags: string[];
  verificationBadge: string;
  reviews: IndiaExpertReview[];
}

export interface IndiaExpert extends Omit<IndiaExpertSeed, 'reviews'> {
  verified: true;
  rating: number;
  reviewCount: number;
  reviews: IndiaExpertReview[];
}

function review(
  id: string,
  author: string,
  rating: number,
  text: string,
  createdAt: string,
): IndiaExpertReview {
  return { id, author, rating, review: text, createdAt, verifiedBooking: true };
}

export const INDIA_EXPERTS: IndiaExpertSeed[] = [
  {
    id: 'ca-gst-advisor',
    name: 'CA Priya Sharma',
    role: 'ca-gst',
    title: 'Chartered Accountant — GST, ITR & Compliance',
    description:
      'Practising CA helping students, freelancers and small businesses with GST registration, returns, notices and tax planning.',
    credentials: [
      'Chartered Accountant (ICAI)',
      '6+ years in GST and direct tax',
      'Registered GST practitioner',
    ],
    languages: ['English', 'Hindi', 'Marathi'],
    priceInr: 499,
    tags: ['ca', 'gst', 'tax', 'itr', 'compliance', 'sme'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'ca-1',
        'Rahul K.',
        5,
        'Explained GST filing and input credit clearly with a checklist.',
        '2026-10-12',
      ),
      review(
        'ca-2',
        'Sneha P.',
        5,
        'Helpful with my freelance ITR and advance tax questions.',
        '2026-11-03',
      ),
      review('ca-3', 'Imran S.', 4, 'Practical advice for a small shop GST notice.', '2026-11-21'),
    ],
  },
  {
    id: 'doctor-educator',
    name: 'Dr. Arjun Menon',
    role: 'doctor-educator',
    title: 'MBBS Educator — Clinical Cases & NEET PG',
    description:
      'Senior resident who teaches clinical case presentation, bedside examination and NEET PG revision with Indian guidelines.',
    credentials: ['MBBS, MD (Internal Medicine)', 'NEET PG mentor', 'Clinical educator'],
    languages: ['English', 'Hindi', 'Malayalam'],
    priceInr: 599,
    tags: ['medical', 'mbbs', 'neet-pg', 'clinical', 'case-presentation'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'doc-1',
        'Ananya R.',
        5,
        'Case presentation structure and viva questions were spot on.',
        '2026-10-20',
      ),
      review(
        'doc-2',
        'Vikram T.',
        5,
        'Great NEET PG revision plan with high-yield topics.',
        '2026-11-15',
      ),
    ],
  },
  {
    id: 'upsc-mentor',
    name: 'Rohan Verma',
    role: 'upsc-mentor',
    title: 'UPSC CSE Mentor — Mains Answer Writing & Optional',
    description:
      'Two-time mains qualifier mentoring aspirants on answer writing, essay structure, current affairs and state PCS strategy.',
    credentials: [
      'UPSC CSE Mains qualified (2 attempts)',
      '5+ years mentoring aspirants',
      'Essay and ethics faculty',
    ],
    languages: ['English', 'Hindi'],
    priceInr: 399,
    tags: ['upsc', 'pcs', 'mains', 'essay', 'answer-writing'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'upsc-1',
        'Kavita M.',
        5,
        'My answer structure improved after one evaluation session.',
        '2026-09-28',
      ),
      review(
        'upsc-2',
        'Deepak B.',
        4,
        'Useful state PCS-specific examples and current affairs links.',
        '2026-11-09',
      ),
      review(
        'upsc-3',
        'Shreya N.',
        5,
        'Essay outline feedback was detailed and actionable.',
        '2026-11-30',
      ),
    ],
  },
  {
    id: 'dsa-coach',
    name: 'Ananya Iyer',
    role: 'dsa-coach',
    title: 'DSA & Placement Coach — SDE Interviews',
    description:
      'Software engineer coaching DSA patterns, system design basics and mock interviews for Indian campus and product company placements.',
    credentials: ['B.Tech CSE, NIT', 'SDE at product company', '300+ mock interviews'],
    languages: ['English', 'Hindi', 'Telugu'],
    priceInr: 299,
    tags: ['dsa', 'placement', 'sde', 'interview', 'coding'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'dsa-1',
        'Nikhil G.',
        5,
        'Mock interview feedback on recursion and DP was very clear.',
        '2026-10-05',
      ),
      review(
        'dsa-2',
        'Pooja V.',
        5,
        'Helped me structure my resume projects for SDE roles.',
        '2026-11-18',
      ),
      review('dsa-3', 'Aditya S.', 4, 'Good roadmap for 8-week placement prep.', '2026-12-01'),
    ],
  },
  {
    id: 'thesis-advisor',
    name: 'Dr. Meera Krishnan',
    role: 'thesis-advisor',
    title: 'Thesis Advisor — PhD, M.Tech & Research Papers',
    description:
      'Assistant professor guiding literature review, research methodology, thesis chapters, ethics applications and journal submissions.',
    credentials: ['PhD (Computer Science)', '15+ SCI/Scopus publications', 'PhD supervisor'],
    languages: ['English', 'Hindi', 'Tamil'],
    priceInr: 699,
    tags: ['thesis', 'research', 'phd', 'literature-review', 'publication'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'thesis-1',
        'Suresh R.',
        5,
        'Literature matrix and chapter flow guidance saved me weeks.',
        '2026-09-19',
      ),
      review(
        'thesis-2',
        'Fatima Z.',
        5,
        'Very helpful feedback on my ethics committee application.',
        '2026-11-11',
      ),
    ],
  },
  {
    id: 'career-counsellor',
    name: 'Neha Gupta',
    role: 'career-counsellor',
    title: 'Career Counsellor — Stream Selection & Placements',
    description:
      'Counsellor helping school students, graduates and working professionals choose Indian courses, exams and career paths.',
    credentials: ['M.A. Psychology', 'Certified career counsellor', '8+ years experience'],
    languages: ['English', 'Hindi'],
    priceInr: 349,
    tags: ['career', 'placement', 'counselling', 'stream-selection'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'cc-1',
        'Ritu A.',
        5,
        'Clear guidance on engineering vs commerce options after 12th.',
        '2026-10-22',
      ),
      review(
        'cc-2',
        'Manoj D.',
        4,
        'Good resume and job-switch plan for a 3-year experience role.',
        '2026-11-25',
      ),
    ],
  },
  {
    id: 'legal-tax-advisor',
    name: 'Adv. Vikram Singh',
    role: 'legal-tax',
    title: 'Advocate — Contracts, Startup Legal & Tax Notices',
    description:
      'Advocate advising founders, freelancers and SMEs on contracts, MSME compliance, consumer matters and tax notice responses.',
    credentials: ['LL.B., Delhi University', 'Bar Council enrolled', 'Startup and tax practice'],
    languages: ['English', 'Hindi', 'Punjabi'],
    priceInr: 549,
    tags: ['legal', 'contract', 'tax', 'startup', 'sme'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'legal-1',
        'Amit C.',
        5,
        'Reviewed my freelance contract and flagged payment clauses.',
        '2026-10-30',
      ),
      review(
        'legal-2',
        'Priyanka S.',
        4,
        'Helpful guidance on responding to a GST notice.',
        '2026-11-27',
      ),
    ],
  },
  {
    id: 'sme-business-mentor',
    name: 'Suresh Patel',
    role: 'sme-mentor',
    title: 'SME Business Mentor — DPR, Loans & Operations',
    description:
      'Business mentor helping small manufacturers and traders prepare bank-ready DPRs, Udyam/MSME schemes and cashflow plans.',
    credentials: ['MBA (Finance)', '12+ years in SME lending', 'MSME scheme consultant'],
    languages: ['English', 'Hindi', 'Gujarati'],
    priceInr: 449,
    tags: ['sme', 'dpr', 'loan', 'msme', 'business-plan'],
    verificationBadge: 'Verified Indian Expert',
    reviews: [
      review(
        'sme-1',
        'Kiran P.',
        5,
        'DPR structure helped us get a bank meeting quickly.',
        '2026-10-16',
      ),
      review(
        'sme-2',
        'Ramesh J.',
        4,
        'Practical cashflow and margin advice for our shop.',
        '2026-12-02',
      ),
    ],
  },
];

interface PersistedRating {
  id: string;
  expertId: string;
  rating: number;
  review: string;
  createdAt?: string;
}

function roundRating(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildExpert(seed: IndiaExpertSeed, persisted: PersistedRating[]): IndiaExpert {
  const own = persisted.filter((item) => item.expertId === seed.id);
  const reviews: IndiaExpertReview[] = [
    ...seed.reviews,
    ...own.map((item) => ({
      id: item.id,
      author: 'You',
      rating: item.rating,
      review: item.review,
      createdAt: item.createdAt ?? new Date(0).toISOString(),
    })),
  ];
  const total = reviews.reduce((sum, item) => sum + item.rating, 0);
  return {
    id: seed.id,
    name: seed.name,
    role: seed.role,
    title: seed.title,
    description: seed.description,
    credentials: seed.credentials,
    languages: seed.languages,
    priceInr: seed.priceInr,
    tags: seed.tags,
    verificationBadge: seed.verificationBadge,
    verified: true,
    rating: reviews.length ? roundRating(total / reviews.length) : 0,
    reviewCount: reviews.length,
    reviews,
  };
}

function findSeedExpert(expertId: string): IndiaExpertSeed {
  const id = requireString(expertId, 'expertId', { maxLength: 100 });
  const seed = INDIA_EXPERTS.find((item) => item.id === id);
  if (!seed) {
    throw new CommerceError(404, `Unknown expert: ${id}`);
  }
  return seed;
}

async function loadPersistedRatings(
  db: IndiaStore | undefined,
  userId: string | undefined,
): Promise<PersistedRating[]> {
  if (!db || !userId) {
    return [];
  }
  const records = await db.listIndiaRecords(userId, 'india_expert_rating', { limit: 200 });
  return records.map((record) => ({
    id: record.id,
    expertId: String(record.data?.expertId ?? ''),
    rating: Number(record.data?.rating ?? 0),
    review: typeof record.data?.review === 'string' ? record.data.review : '',
    createdAt: record.createdAt,
  }));
}

export async function listIndiaExperts(
  params: {
    db?: IndiaStore;
    userId?: string;
    role?: string;
    q?: string;
  } = {},
): Promise<{ experts: IndiaExpert[] }> {
  const persisted = await loadPersistedRatings(params.db, params.userId);
  const role = params.role?.trim().toLowerCase() ?? '';
  const q = params.q?.trim().toLowerCase() ?? '';
  const experts = INDIA_EXPERTS.filter((seed) => {
    if (
      role &&
      seed.role.toLowerCase() !== role &&
      !seed.role.toLowerCase().includes(role) &&
      !seed.title.toLowerCase().includes(role)
    ) {
      return false;
    }
    if (q) {
      const haystack = [
        seed.id,
        seed.name,
        seed.role,
        seed.title,
        seed.description,
        seed.credentials.join(' '),
        seed.languages.join(' '),
        seed.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  }).map((seed) => buildExpert(seed, persisted));
  return { experts };
}

export async function getIndiaExpert(params: {
  db?: IndiaStore;
  userId?: string;
  expertId: string;
}): Promise<{ expert: IndiaExpert }> {
  const seed = findSeedExpert(params.expertId);
  const persisted = await loadPersistedRatings(params.db, params.userId);
  return { expert: buildExpert(seed, persisted) };
}

function parseRating(value: unknown): number {
  const rating = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new CommerceError(400, 'rating must be an integer between 1 and 5');
  }
  return rating;
}

export async function rateIndiaExpert(params: {
  db: IndiaStore;
  userId: string;
  expertId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{
  ok: true;
  rating: { id: string; expertId: string; rating: number; review: string; createdAt?: string };
  expert: IndiaExpert;
}> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const seed = findSeedExpert(params.expertId);
  const rating = parseRating(body.rating);
  let reviewText = '';
  if (body.review !== undefined && body.review !== null) {
    if (typeof body.review !== 'string') {
      throw new CommerceError(400, 'review must be a string');
    }
    reviewText = body.review.trim();
    if (reviewText.length > 2000) {
      throw new CommerceError(400, 'review must be at most 2000 characters');
    }
  }

  const existingRecords = await db.listIndiaRecords(userId, 'india_expert_rating', {
    limit: 200,
    filter: { expertId: seed.id },
  });
  const existing = existingRecords[0];
  const data = { expertId: seed.id, rating, review: reviewText, updatedAt: now.toISOString() };
  const record = existing
    ? await db.updateIndiaRecord(userId, 'india_expert_rating', existing.id, data)
    : await db.createIndiaRecord(userId, 'india_expert_rating', data);
  if (!record) {
    throw new CommerceError(404, 'Rating not found');
  }
  const persisted = await loadPersistedRatings(db, userId);
  return {
    ok: true,
    rating: {
      id: record.id,
      expertId: seed.id,
      rating,
      review: reviewText,
      createdAt: record.createdAt,
    },
    expert: buildExpert(seed, persisted),
  };
}

export async function bookIndiaExpert(params: {
  db: IndiaStore;
  userId: string;
  expertId: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<{
  ok: true;
  booking: {
    id: string;
    expertId: string;
    expertName: string;
    topic: string;
    slot: string | null;
    status: string;
    priceInr: number;
    currency: 'INR';
    createdAt?: string;
  };
}> {
  const { db, userId, body = {} } = params;
  const now = params.now ?? new Date();
  const seed = findSeedExpert(params.expertId);
  const topic = requireString(body.topic, 'topic', { maxLength: 300 });
  let slot: string | null = null;
  if (body.slot !== undefined && body.slot !== null && body.slot !== '') {
    slot = requireString(body.slot, 'slot', { maxLength: 100 });
  }
  const record = await db.createIndiaRecord(userId, 'india_expert_booking', {
    expertId: seed.id,
    expertName: seed.name,
    topic,
    slot,
    status: 'requested',
    priceInr: seed.priceInr,
    currency: 'INR',
    createdAt: now.toISOString(),
  });
  return {
    ok: true,
    booking: {
      id: record.id,
      expertId: seed.id,
      expertName: seed.name,
      topic,
      slot,
      status: 'requested',
      priceInr: seed.priceInr,
      currency: 'INR',
      createdAt: record.createdAt,
    },
  };
}
