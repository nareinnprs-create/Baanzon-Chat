import { clamp, hashString, normalizeText, roundTo, seededShuffle, toStringList } from './utils';

export type ExamKey = 'jee' | 'neet' | 'upsc' | 'gate' | 'cat' | 'ca' | 'finals' | 'state_pcs';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface ExamQuestion {
  id: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  difficulty: QuestionDifficulty;
  subject: string;
  topic: string;
  source: 'bank' | 'template';
}

export interface ExamSet {
  exam: ExamKey;
  examLabel: string;
  subject: string;
  topic: string;
  count: number;
  negativeMarking: number;
  durationMinutes: number;
  questions: ExamQuestion[];
  generatedBy: 'bank' | 'mixed' | 'template';
  instructions: string[];
  createdAt: string;
}

const EXAM_ALIASES: Record<string, ExamKey> = {
  jee: 'jee',
  'jee main': 'jee',
  'jee advanced': 'jee',
  mains: 'jee',
  neet: 'neet',
  'neet ug': 'neet',
  aiims: 'neet',
  upsc: 'upsc',
  ias: 'upsc',
  cse: 'upsc',
  'civil services': 'upsc',
  gate: 'gate',
  cat: 'cat',
  mba: 'cat',
  'cat exam': 'cat',
  ca: 'ca',
  'chartered accountancy': 'ca',
  icai: 'ca',
  finals: 'finals',
  final: 'finals',
  semester: 'finals',
  university: 'finals',
  college: 'finals',
  'state pcs': 'state_pcs',
  'state-pcs': 'state_pcs',
  'state psc': 'state_pcs',
  pcs: 'state_pcs',
  psc: 'state_pcs',
  uppsc: 'state_pcs',
  mppsc: 'state_pcs',
  bpsc: 'state_pcs',
};

const EXAM_LABELS: Record<ExamKey, string> = {
  jee: 'JEE',
  neet: 'NEET',
  upsc: 'UPSC Civil Services',
  gate: 'GATE',
  cat: 'CAT',
  ca: 'CA (ICAI)',
  finals: 'University Finals',
  state_pcs: 'State PCS',
};

const DEFAULT_NEGATIVE: Record<ExamKey, number> = {
  jee: 0.25,
  neet: 0.25,
  gate: 0.33,
  upsc: 0.33,
  cat: 0.33,
  ca: 0.25,
  finals: 0,
  state_pcs: 0.33,
};

const DEFAULT_MINUTES_PER_QUESTION: Record<ExamKey, number> = {
  jee: 3,
  neet: 2,
  upsc: 2,
  gate: 3,
  cat: 2,
  ca: 2,
  finals: 2,
  state_pcs: 2,
};

export function normalizeExam(exam: unknown): ExamKey {
  const key = normalizeText(exam).toLowerCase().replace(/[-_]+/g, ' ');
  const normalized = EXAM_ALIASES[key] ?? EXAM_ALIASES[key.replace(/\s+/g, ' ')];
  if (!normalized) {
    throw new Error(
      `Unsupported exam "${normalizeText(exam)}". Supported: JEE, NEET, UPSC, GATE, CAT, CA, finals, state PCS.`,
    );
  }
  return normalized;
}

const SUBJECT_ALIASES: Record<string, string> = {
  math: 'mathematics',
  maths: 'mathematics',
  mathematics: 'mathematics',
  quantitative: 'quantitative aptitude',
  quant: 'quantitative aptitude',
  'quantitative aptitude': 'quantitative aptitude',
  bio: 'biology',
  biology: 'biology',
  botany: 'biology',
  zoology: 'biology',
  phy: 'physics',
  physics: 'physics',
  chem: 'chemistry',
  chemistry: 'chemistry',
  polity: 'polity',
  'indian polity': 'polity',
  history: 'history',
  geography: 'geography',
  economy: 'economy',
  economics: 'economy',
  'current affairs': 'current affairs',
  verbal: 'verbal ability',
  'verbal ability': 'verbal ability',
  'verbal reasoning': 'verbal ability',
  dilr: 'dilr',
  'data interpretation': 'dilr',
  'logical reasoning': 'dilr',
  accounting: 'accounting',
  accounts: 'accounting',
  law: 'law',
  tax: 'taxation',
  taxation: 'taxation',
  audit: 'audit',
  'computer science': 'computer science',
  cs: 'computer science',
  algorithms: 'computer science',
  'data structures': 'computer science',
};

function normalizeSubject(subject: string): string {
  const key = subject
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return SUBJECT_ALIASES[key] ?? key;
}

function q(
  exam: ExamKey,
  subject: string,
  topic: string,
  difficulty: QuestionDifficulty,
  question: string,
  options: string[],
  answer: number,
  explanation: string,
): Omit<ExamQuestion, 'id'> & { exam: ExamKey } {
  return {
    exam,
    subject,
    topic,
    difficulty,
    question,
    options,
    answer,
    explanation,
    source: 'bank',
  };
}

type BankQuestion = ReturnType<typeof q>;

const QUESTION_BANK: BankQuestion[] = [
  // ---------------- JEE ----------------
  q(
    'jee',
    'Physics',
    'Units and Measurement',
    'easy',
    'The SI unit of magnetic flux is:',
    ['Weber (Wb)', 'Tesla (T)', 'Henry (H)', 'Coulomb (C)'],
    0,
    'Magnetic flux is measured in weber, where 1 Wb = 1 T·m².',
  ),
  q(
    'jee',
    'Physics',
    'Kinematics',
    'medium',
    'A body is dropped from rest and falls freely for 2 s (take g = 10 m/s²). The distance fallen is:',
    ['10 m', '20 m', '40 m', '5 m'],
    1,
    'Using s = ut + ½gt² with u = 0: s = 0.5 × 10 × 2² = 20 m.',
  ),
  q(
    'jee',
    'Physics',
    'Photoelectric Effect',
    'medium',
    'In the photoelectric effect, the stopping potential depends on:',
    [
      'Intensity of incident light',
      'Frequency of incident light',
      'Area of the metal surface',
      'Distance of the source only',
    ],
    1,
    'Maximum kinetic energy (and hence stopping potential) depends on the frequency of incident photons, not intensity.',
  ),
  q(
    'jee',
    'Chemistry',
    'Ionic Equilibrium',
    'easy',
    'The pH of a 0.01 M HCl solution at 25 °C is:',
    ['1', '2', '3', '12'],
    1,
    'HCl is a strong acid, so [H+] = 0.01 M and pH = -log10(10⁻²) = 2.',
  ),
  q(
    'jee',
    'Chemistry',
    'Chemical Bonding',
    'easy',
    'The hybridization of carbon in methane (CH₄) is:',
    ['sp', 'sp²', 'sp³', 'sp³d'],
    2,
    'Methane has four sigma bonds and tetrahedral geometry, corresponding to sp³ hybridization.',
  ),
  q(
    'jee',
    'Chemistry',
    'Acids and Bases',
    'medium',
    'Which of the following is the strongest acid?',
    ['HClO', 'HClO₂', 'HClO₃', 'HClO₄'],
    3,
    'For oxyacids of chlorine, acidity increases with the oxidation state of chlorine; HClO₄ is the strongest.',
  ),
  q(
    'jee',
    'Mathematics',
    'Differentiation',
    'easy',
    'The derivative of sin x with respect to x is:',
    ['cos x', '-cos x', 'sin x', '-sin x'],
    0,
    'By the standard derivative formula, d/dx (sin x) = cos x.',
  ),
  q(
    'jee',
    'Mathematics',
    'Quadratic Equations',
    'easy',
    'The sum of the roots of x² - 5x + 6 = 0 is:',
    ['5', '6', '-5', '-6'],
    0,
    'For ax² + bx + c = 0, sum of roots = -b/a = -(-5)/1 = 5.',
  ),
  q(
    'jee',
    'Mathematics',
    'Integration',
    'medium',
    'The indefinite integral ∫ x dx is:',
    ['x² + C', 'x²/2 + C', '2x + C', '1 + C'],
    1,
    'Using ∫ xⁿ dx = xⁿ⁺¹/(n+1) + C with n = 1 gives x²/2 + C.',
  ),
  q(
    'jee',
    'Mathematics',
    'Limits',
    'medium',
    'The value of lim(x→0) (sin x)/x is:',
    ['0', '1', '∞', 'Undefined'],
    1,
    'This is a standard limit equal to 1, which is the basis for the derivative of sin x.',
  ),

  // ---------------- NEET ----------------
  q(
    'neet',
    'Biology',
    'Cell Biology',
    'easy',
    'Which organelle is known as the powerhouse of the cell?',
    ['Ribosome', 'Mitochondrion', 'Golgi apparatus', 'Lysosome'],
    1,
    'Mitochondria produce ATP through cellular respiration and are called the powerhouse of the cell.',
  ),
  q(
    'neet',
    'Biology',
    'Human Physiology',
    'medium',
    'Which cells are primarily responsible for antibody production?',
    ['B lymphocytes (plasma cells)', 'T lymphocytes', 'Neutrophils', 'Platelets'],
    0,
    'Activated B lymphocytes differentiate into plasma cells that secrete antibodies.',
  ),
  q(
    'neet',
    'Biology',
    'Human Reproduction',
    'medium',
    'In humans, fertilization normally occurs in the:',
    ['Uterus', 'Ampulla of the fallopian tube', 'Cervix', 'Ovary'],
    1,
    'Fertilization usually occurs in the ampulla of the fallopian tube, after which the zygote travels to the uterus.',
  ),
  q(
    'neet',
    'Biology',
    'Genetics',
    'medium',
    'Mendel’s law of segregation is explained by the separation of:',
    [
      'Linked genes during mitosis',
      'Alleles during meiosis',
      'Chromosomes during fertilization',
      'Sister chromatids during transcription',
    ],
    1,
    'Alleles separate during anaphase I of meiosis, so each gamete receives one allele of a gene.',
  ),
  q(
    'neet',
    'Biology',
    'Nutrition',
    'medium',
    'Deficiency of vitamin B12 can cause:',
    ['Scurvy', 'Rickets', 'Pernicious anaemia', 'Night blindness'],
    2,
    'Vitamin B12 deficiency impairs DNA synthesis and causes megaloblastic/pernicious anaemia.',
  ),
  q(
    'neet',
    'Chemistry',
    'Atomic Structure',
    'easy',
    'Isotopes of an element have the same:',
    ['Mass number', 'Atomic number', 'Number of neutrons', 'Atomic mass'],
    1,
    'Isotopes have the same number of protons (atomic number) but different numbers of neutrons.',
  ),
  q(
    'neet',
    'Chemistry',
    'Periodic Table',
    'easy',
    'Which is the most electronegative element?',
    ['Oxygen', 'Chlorine', 'Fluorine', 'Nitrogen'],
    2,
    'Fluorine is the most electronegative element on the Pauling scale.',
  ),
  q(
    'neet',
    'Physics',
    'Units and Measurement',
    'easy',
    'The SI unit of power is:',
    ['Joule', 'Watt', 'Newton', 'Pascal'],
    1,
    'Power is energy per unit time; 1 W = 1 J/s.',
  ),
  q(
    'neet',
    'Physics',
    'Laws of Motion',
    'easy',
    'Newton’s second law of motion gives the relation:',
    ['F = mv', 'F = ma', 'F = m/a', 'F = a/m'],
    1,
    'The net force equals the rate of change of momentum, which for constant mass is F = ma.',
  ),

  // ---------------- UPSC ----------------
  q(
    'upsc',
    'Polity',
    'Fundamental Rights',
    'medium',
    'Article 32 of the Indian Constitution deals with:',
    [
      'Right to Equality',
      'Right to Constitutional Remedies',
      'Right to Education',
      'Right to Property',
    ],
    1,
    'Article 32 allows a person to move the Supreme Court for enforcement of fundamental rights and is called the heart and soul of the Constitution.',
  ),
  q(
    'upsc',
    'Polity',
    'Constitutional Amendments',
    'medium',
    'Fundamental Duties were added to the Constitution by which amendment?',
    [
      '42nd Amendment, 1976',
      '44th Amendment, 1978',
      '73rd Amendment, 1992',
      '86th Amendment, 2002',
    ],
    0,
    'The 42nd Constitutional Amendment Act (1976) inserted Part IVA (Article 51A) containing Fundamental Duties.',
  ),
  q(
    'upsc',
    'Polity',
    'Governance',
    'easy',
    'Who is the constitutional head of a state in India?',
    ['Chief Minister', 'Governor', 'Chief Justice of the High Court', 'Speaker of the Assembly'],
    1,
    'The Governor is the constitutional head of a state, while the Chief Minister heads the elected government.',
  ),
  q(
    'upsc',
    'History',
    'Modern India',
    'easy',
    'The Battle of Plassey was fought in the year:',
    ['1757', '1764', '1857', '1761'],
    0,
    'Robert Clive defeated Nawab Siraj-ud-Daulah at Plassey in 1757, establishing British influence in Bengal.',
  ),
  q(
    'upsc',
    'History',
    'Freedom Struggle',
    'easy',
    'The Dandi March (Salt Satyagraha) was launched by Mahatma Gandhi in:',
    ['1919', '1930', '1942', '1928'],
    1,
    'Gandhi launched the Dandi March from Sabarmati Ashram in 1930 to break the salt law.',
  ),
  q(
    'upsc',
    'Geography',
    'Indian Geography',
    'hard',
    'The Tropic of Cancer passes through how many Indian states?',
    ['6', '7', '8', '9'],
    2,
    'It passes through 8 states: Gujarat, Rajasthan, Madhya Pradesh, Chhattisgarh, Jharkhand, West Bengal, Tripura and Mizoram.',
  ),
  q(
    'upsc',
    'Economy',
    'Monetary Policy',
    'easy',
    'The repo rate is the rate at which:',
    [
      'Banks lend to RBI',
      'RBI lends to commercial banks',
      'Banks lend to customers',
      'RBI buys government bonds',
    ],
    1,
    'The repo rate is the policy rate at which the RBI provides short-term liquidity to banks against government securities.',
  ),
  q(
    'upsc',
    'Economy',
    'Monetary Policy',
    'medium',
    'Monetary policy in India is decided by the:',
    ['Finance Commission', 'Monetary Policy Committee', 'NITI Aayog', 'SEBI Board'],
    1,
    'The Monetary Policy Committee (MPC), constituted under the RBI Act, decides the policy rate to meet the inflation target.',
  ),

  // ---------------- GATE ----------------
  q(
    'gate',
    'Computer Science',
    'Algorithms',
    'easy',
    'The worst-case time complexity of binary search on a sorted array of n elements is:',
    ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'],
    1,
    'Each comparison halves the search space, giving O(log n) time.',
  ),
  q(
    'gate',
    'Computer Science',
    'Data Structures',
    'easy',
    'Which data structure follows the First-In-First-Out (FIFO) order?',
    ['Stack', 'Queue', 'Binary heap', 'Hash table'],
    1,
    'A queue inserts at the rear and removes from the front, giving FIFO behaviour.',
  ),
  q(
    'gate',
    'Computer Science',
    'Operating Systems',
    'medium',
    'Which CPU scheduling algorithm can starve long processes if short processes keep arriving?',
    [
      'First-Come First-Served',
      'Shortest Job First',
      'Round Robin with large quantum',
      'None of these',
    ],
    1,
    'Shortest Job First prioritizes short bursts, so a long process may wait indefinitely if short jobs keep arriving.',
  ),
  q(
    'gate',
    'Computer Science',
    'Computer Networks',
    'easy',
    'TCP is a:',
    [
      'Connectionless unreliable transport protocol',
      'Connection-oriented reliable transport protocol',
      'Application layer protocol',
      'Network layer routing protocol',
    ],
    1,
    'TCP establishes a connection and provides reliable, ordered byte-stream delivery at the transport layer.',
  ),
  q(
    'gate',
    'Computer Science',
    'Databases',
    'medium',
    'A relation is in 3NF if it is in 2NF and:',
    [
      'Has no multi-valued attributes',
      'Has no transitive dependency of non-key attributes on the primary key',
      'Every attribute is a candidate key',
      'Has no foreign keys',
    ],
    1,
    '3NF removes transitive dependencies of non-prime attributes on candidate keys while preserving 2NF.',
  ),
  q(
    'gate',
    'Computer Science',
    'Theory of Computation',
    'medium',
    'The class of regular languages is closed under:',
    ['Union, concatenation and Kleene star', 'Union only', 'Intersection only', 'Complement only'],
    0,
    'Regular languages are closed under union, concatenation, Kleene star, intersection and complementation.',
  ),
  q(
    'gate',
    'Computer Science',
    'Compiler Design',
    'medium',
    'The postfix expression for the infix expression a + b * c is:',
    ['a b + c *', 'a b c * +', 'a b c + *', '* + a b c'],
    1,
    'Multiplication has higher precedence, so b * c is evaluated first giving b c *, then a + gives a b c * +.',
  ),
  q(
    'gate',
    'Electronics',
    'Analog Circuits',
    'easy',
    'The SI unit of capacitance is:',
    ['Ohm', 'Farad', 'Henry', 'Weber'],
    1,
    'Capacitance is measured in farad (F), where 1 F = 1 C/V.',
  ),
  q(
    'gate',
    'Mechanical',
    'Strength of Materials',
    'easy',
    'The SI unit of stress is:',
    ['Newton', 'Pascal (N/m²)', 'Joule', 'Watt'],
    1,
    'Stress is force per unit area, so its SI unit is N/m², called pascal (Pa).',
  ),

  // ---------------- CAT ----------------
  q(
    'cat',
    'Quantitative Aptitude',
    'Profit and Loss',
    'easy',
    'An article bought for ₹100 is sold for ₹120. The profit percentage is:',
    ['10%', '20%', '25%', '120%'],
    1,
    'Profit = 120 - 100 = ₹20; profit % = (20/100) × 100 = 20%.',
  ),
  q(
    'cat',
    'Quantitative Aptitude',
    'Time, Speed and Distance',
    'medium',
    'A 120 m long train running at 54 km/h crosses a pole in:',
    ['6 s', '8 s', '10 s', '12 s'],
    1,
    '54 km/h = 54 × 5/18 = 15 m/s; time = 120/15 = 8 s.',
  ),
  q(
    'cat',
    'Quantitative Aptitude',
    'Simple Interest',
    'easy',
    'The simple interest on ₹5,000 at 10% per annum for 2 years is:',
    ['₹500', '₹1,000', '₹1,500', '₹2,000'],
    1,
    'SI = P × R × T / 100 = 5000 × 10 × 2 / 100 = ₹1,000.',
  ),
  q(
    'cat',
    'Verbal Ability',
    'Vocabulary',
    'easy',
    'Choose the word closest in meaning to “ubiquitous”:',
    ['Rare', 'Present everywhere', 'Ancient', 'Hidden'],
    1,
    'Ubiquitous means existing or appearing everywhere at the same time.',
  ),
  q(
    'cat',
    'Verbal Ability',
    'Vocabulary',
    'medium',
    'Choose the antonym of “ephemeral”:',
    ['Temporary', 'Fleeting', 'Permanent', 'Brief'],
    2,
    'Ephemeral means short-lived; its antonym is permanent.',
  ),
  q(
    'cat',
    'DILR',
    'Time and Work',
    'medium',
    'A can complete a work in 10 days and B in 15 days. Working together, they finish it in:',
    ['5 days', '6 days', '7 days', '8 days'],
    1,
    'Combined rate = 1/10 + 1/15 = 1/6 of work per day, so they take 6 days.',
  ),
  q(
    'cat',
    'DILR',
    'Number Series',
    'easy',
    'Which number is the odd one out: 2, 3, 5, 9, 11?',
    ['2', '3', '9', '11'],
    2,
    'All numbers except 9 are prime; 9 is composite (3 × 3).',
  ),
  q(
    'cat',
    'DILR',
    'Probability',
    'medium',
    'Two fair coins are tossed. The probability of getting two heads is:',
    ['1/2', '1/3', '1/4', '3/4'],
    2,
    'There are 4 equally likely outcomes (HH, HT, TH, TT); only HH has two heads, so probability = 1/4.',
  ),

  // ---------------- CA ----------------
  q(
    'ca',
    'Accounting',
    'Accounting Fundamentals',
    'easy',
    'The basic accounting equation is:',
    [
      'Assets = Liabilities + Capital',
      'Assets = Revenue - Expenses',
      'Capital = Assets + Liabilities',
      'Liabilities = Assets + Capital',
    ],
    0,
    'The dual aspect concept gives Assets = Liabilities + Capital (owner’s equity).',
  ),
  q(
    'ca',
    'Accounting',
    'Depreciation',
    'easy',
    'Depreciation is charged on:',
    ['Current assets', 'Fixed assets', 'Outstanding expenses', 'Share capital'],
    1,
    'Depreciation allocates the cost of fixed assets over their useful life.',
  ),
  q(
    'ca',
    'Taxation',
    'GST',
    'easy',
    'GST was introduced in India with effect from:',
    ['1 April 2016', '1 July 2017', '1 April 2018', '1 January 2017'],
    1,
    'The Goods and Services Tax came into force on 1 July 2017 through the 101st Constitutional Amendment.',
  ),
  q(
    'ca',
    'Taxation',
    'GST',
    'medium',
    'GST is best described as a:',
    [
      'Origin-based direct tax',
      'Destination-based indirect tax',
      'Single-state direct tax',
      'Export-only tax',
    ],
    1,
    'GST is levied on consumption and accrues to the destination state, making it a destination-based indirect tax.',
  ),
  q(
    'ca',
    'Law',
    'Company Law',
    'medium',
    'Under the Companies Act, 2013, the minimum number of directors in a private limited company is:',
    ['1', '2', '3', '7'],
    1,
    'A private limited company requires at least 2 directors; a public company requires at least 3.',
  ),
  q(
    'ca',
    'Audit',
    'Audit Evidence',
    'medium',
    'Which audit evidence is generally the most reliable?',
    [
      'Oral confirmation from management',
      'External documentary evidence',
      'Internal drafts without approval',
      'Management estimates',
    ],
    1,
    'Evidence from independent external sources is generally more reliable than internally generated or oral evidence.',
  ),
  q(
    'ca',
    'Law',
    'Partnership',
    'easy',
    'A partnership firm in India is governed by the:',
    [
      'Indian Companies Act, 2013',
      'Indian Partnership Act, 1932',
      'LLP Act, 2008',
      'Contract Act, 1872 only',
    ],
    1,
    'Partnerships are governed by the Indian Partnership Act, 1932.',
  ),
  q(
    'ca',
    'Taxation',
    'TDS',
    'easy',
    'TDS stands for:',
    [
      'Total Deduction at Source',
      'Tax Deducted at Source',
      'Tax Deferred at Settlement',
      'Total Duty on Sales',
    ],
    1,
    'TDS (Tax Deducted at Source) requires the payer to deduct tax before making specified payments.',
  ),

  // ---------------- Finals ----------------
  q(
    'finals',
    'General',
    'Research Methods',
    'easy',
    'The primary purpose of a literature review is to:',
    [
      'Summarise existing knowledge and identify gaps',
      'Present raw data without analysis',
      'Replace the methodology section',
      'List all references alphabetically only',
    ],
    0,
    'A literature review surveys prior work to situate the research question and identify gaps.',
  ),
  q(
    'finals',
    'General',
    'Academic Writing',
    'easy',
    'A citation in academic writing is used to:',
    [
      'Acknowledge the source of ideas or data',
      'Increase the word count',
      'Hide the bibliography',
      'Replace the conclusion',
    ],
    0,
    'Citations credit original sources and allow readers to verify claims.',
  ),
  q(
    'finals',
    'General',
    'Statistics',
    'easy',
    'Which measure of central tendency is most affected by extreme outliers?',
    ['Median', 'Mode', 'Mean', 'Interquartile range'],
    2,
    'The mean uses every value, so extreme outliers pull it strongly; median and mode are robust.',
  ),
  q(
    'finals',
    'General',
    'Research Methods',
    'easy',
    'A hypothesis is best defined as:',
    [
      'A proven fact',
      'A testable statement predicting a relationship',
      'A random guess with no basis',
      'A summary of results',
    ],
    1,
    'A hypothesis is a testable, falsifiable statement about the relationship between variables.',
  ),
  q(
    'finals',
    'General',
    'Academic Integrity',
    'easy',
    'Plagiarism means:',
    [
      'Citing sources correctly',
      'Presenting someone else’s work or ideas as your own',
      'Paraphrasing with attribution',
      'Using open-access data',
    ],
    1,
    'Plagiarism is using others’ work or ideas without proper attribution.',
  ),
  q(
    'finals',
    'General',
    'Research Methods',
    'medium',
    'Limitations of a study are usually discussed in which section?',
    ['Introduction', 'Methodology', 'Discussion/Conclusion', 'Abstract only'],
    2,
    'The discussion/conclusion acknowledges limitations and threats to validity.',
  ),

  // ---------------- State PCS ----------------
  q(
    'state_pcs',
    'Polity',
    'Panchayati Raj',
    'medium',
    'Which schedule of the Indian Constitution contains provisions for Panchayati Raj?',
    ['Tenth Schedule', 'Eleventh Schedule', 'Twelfth Schedule', 'Seventh Schedule'],
    1,
    'The Eleventh Schedule (added by the 73rd Amendment) lists 29 subjects for Panchayats.',
  ),
  q(
    'state_pcs',
    'Polity',
    'Constitutional Amendments',
    'easy',
    'The 73rd Constitutional Amendment Act deals with:',
    ['Municipalities', 'Panchayati Raj institutions', 'Fundamental Duties', 'Anti-defection'],
    1,
    'The 73rd Amendment (1992) gave constitutional status to Panchayati Raj institutions.',
  ),
  q(
    'state_pcs',
    'History',
    'Modern India',
    'easy',
    'Who founded the Indian National Congress in 1885?',
    ['A.O. Hume', 'W.C. Bonnerjee', 'Dadabhai Naoroji', 'Gopal Krishna Gokhale'],
    0,
    'A.O. Hume, a retired British civil servant, played the key role in founding the INC in 1885; W.C. Bonnerjee was its first president.',
  ),
  q(
    'state_pcs',
    'Geography',
    'Indian Geography',
    'easy',
    'Which river is known as the “Sorrow of Bihar”?',
    ['Ganga', 'Kosi', 'Son', 'Gandak'],
    1,
    'The Kosi river frequently changes course and floods north Bihar, earning the name Sorrow of Bihar.',
  ),
  q(
    'state_pcs',
    'Geography',
    'Indian Geography',
    'medium',
    'Which Indian state has the longest coastline?',
    ['Tamil Nadu', 'Gujarat', 'Andhra Pradesh', 'Maharashtra'],
    1,
    'Gujarat has the longest coastline among Indian states, followed by Andhra Pradesh and Tamil Nadu.',
  ),
  q(
    'state_pcs',
    'Economy',
    'Planning',
    'easy',
    'NITI Aayog replaced which body in 2015?',
    [
      'Finance Commission',
      'Planning Commission',
      'National Development Council',
      'Central Statistical Office',
    ],
    1,
    'NITI Aayog replaced the Planning Commission on 1 January 2015 as the policy think tank.',
  ),
  q(
    'state_pcs',
    'Economy',
    'Welfare Schemes',
    'easy',
    'MGNREGA guarantees how many days of wage employment per rural household per year?',
    ['60 days', '100 days', '150 days', '200 days'],
    1,
    'MGNREGA provides a legal guarantee of at least 100 days of unskilled wage employment per rural household per year.',
  ),
  q(
    'state_pcs',
    'Polity',
    'Constitutional Bodies',
    'medium',
    'Which Article of the Constitution provides for the Finance Commission?',
    ['Article 280', 'Article 324', 'Article 356', 'Article 370'],
    0,
    'Article 280 provides for the Finance Commission, constituted every five years by the President.',
  ),
];

function makeTemplateQuestions(
  topic: string,
  subject: string,
  exam: ExamKey,
  count: number,
): ExamQuestion[] {
  const label = topic || subject || EXAM_LABELS[exam];
  const templates: Array<{
    question: string;
    correct: string;
    distractors: string[];
    explanation: string;
    difficulty: QuestionDifficulty;
  }> = [
    {
      question: `Which study method is most effective for mastering ${label}?`,
      correct: 'Active recall with spaced practice and worked examples',
      distractors: [
        'Only re-reading notes the night before',
        'Highlighting without self-testing',
        'Skipping practice questions',
      ],
      explanation:
        'Retrieval practice and spaced repetition strengthen long-term retention more than passive reading.',
      difficulty: 'easy',
    },
    {
      question: `While revising ${label}, what should you do first?`,
      correct: 'Diagnose weak areas with a short timed practice test',
      distractors: [
        'Memorise every line without context',
        'Study only topics you already know',
        'Avoid timed practice entirely',
      ],
      explanation:
        'A diagnostic test shows which topics need attention so study time goes to weak areas.',
      difficulty: 'medium',
    },
    {
      question: `What is the best way to use mistakes made during ${label} practice?`,
      correct: 'Log the error, understand the concept and re-attempt a similar question later',
      distractors: [
        'Ignore them to save time',
        'Memorise only the final answer',
        'Avoid attempting similar questions',
      ],
      explanation:
        'Error analysis plus delayed re-attempt converts mistakes into durable learning.',
      difficulty: 'medium',
    },
    {
      question: `How should you allocate time in a timed ${subject || label} mock test?`,
      correct:
        'Attempt confident questions first, then return to harder ones within the time budget',
      distractors: [
        'Spend equal time on every question regardless of difficulty',
        'Start with the longest question',
        'Leave all numerical questions',
      ],
      explanation:
        'Prioritising high-confidence questions maximizes marks under a fixed time limit.',
      difficulty: 'hard',
    },
    {
      question: `Which resource combination best supports ${label} preparation?`,
      correct: 'Official syllabus, standard textbook, concise notes and timed mocks',
      distractors: [
        'Only social media summaries',
        'Only previous year cut-offs',
        'Only one solved example',
      ],
      explanation:
        'A syllabus-aligned mix of theory, notes and timed practice gives complete coverage.',
      difficulty: 'easy',
    },
  ];
  const out: ExamQuestion[] = [];
  for (let i = 0; i < count; i += 1) {
    const template = templates[i % templates.length];
    const seed = hashString(`${exam}|${subject}|${label}|${i}`);
    const answerIndex = seed % 4;
    const options = [...template.distractors];
    options.splice(answerIndex, 0, template.correct);
    out.push({
      id: `template-${i + 1}`,
      question: template.question,
      options,
      answer: answerIndex,
      explanation: template.explanation,
      difficulty: template.difficulty,
      subject: subject || 'General',
      topic: label,
      source: 'template',
    });
  }
  return out;
}

export interface GenerateExamSetInput {
  exam?: unknown;
  subject?: unknown;
  topic?: unknown;
  topics?: unknown;
  count?: unknown;
  negativeMarking?: unknown;
  durationMinutes?: unknown;
  seed?: unknown;
}

export function generateExamSet(input: GenerateExamSetInput): ExamSet {
  const exam = normalizeExam(input?.exam);
  const subject = normalizeText(input?.subject);
  const topic = normalizeText(input?.topic);
  const requestedCount = Math.floor(clamp(Number(input?.count) || 10, 1, 50));
  const rawNegative = input?.negativeMarking;
  const negativeMarking =
    rawNegative === undefined || rawNegative === null || rawNegative === ''
      ? DEFAULT_NEGATIVE[exam]
      : clamp(Number(rawNegative), 0, 1);
  const normalizedTopics = toStringList(input?.topics).map((entry) => entry.toLowerCase());
  const examPool = QUESTION_BANK.filter((question) => question.exam === exam);
  const normalizedSubject = normalizeSubject(subject);
  const normalizedTopic = topic.toLowerCase();
  const seedBase =
    normalizeText(input?.seed) ||
    (normalizedTopics.length > 0
      ? `${exam}|${normalizedSubject}|${normalizedTopic}|${normalizedTopics.join(',')}`
      : `${exam}|${normalizedSubject}|${normalizedTopic}`);

  let pool = examPool;
  if (normalizedSubject) {
    const subjectMatches = examPool.filter(
      (question) => normalizeSubject(question.subject) === normalizedSubject,
    );
    if (subjectMatches.length > 0) pool = subjectMatches;
  }
  if (normalizedTopics.length > 0) {
    const topicMatches = pool.filter((question) =>
      normalizedTopics.includes(question.topic.toLowerCase()),
    );
    if (topicMatches.length > 0) pool = topicMatches;
  }
  if (normalizedTopic) {
    const topicMatches = pool.filter((question) => {
      const haystack = `${question.topic} ${question.question}`.toLowerCase();
      return (
        haystack.includes(normalizedTopic) || normalizedTopic.includes(question.topic.toLowerCase())
      );
    });
    if (topicMatches.length > 0) pool = topicMatches;
  }

  const shuffled = seededShuffle(pool, `${seedBase}|bank`);
  const selected = shuffled.slice(0, requestedCount);
  const remaining = requestedCount - selected.length;

  let templateQuestions: ExamQuestion[] = [];
  if (remaining > 0) {
    const displaySubject = selected[0]?.subject ?? subject;
    templateQuestions = makeTemplateQuestions(
      topic || displaySubject,
      displaySubject,
      exam,
      remaining,
    );
  }

  const questions: ExamQuestion[] = [
    ...selected.map((question, index) => ({
      ...question,
      id: `q-${index + 1}`,
    })),
    ...templateQuestions.map((question, index) => ({
      ...question,
      id: `q-${selected.length + index + 1}`,
    })),
  ];

  let generatedBy: ExamSet['generatedBy'] = 'bank';
  if (selected.length === 0) {
    generatedBy = 'template';
  } else if (remaining > 0) {
    generatedBy = 'mixed';
  }

  const rawDuration = Number(input?.durationMinutes);
  const durationMinutes =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.round(clamp(rawDuration, 1, 300))
      : Math.round(clamp(questions.length * DEFAULT_MINUTES_PER_QUESTION[exam], 5, 300));

  return {
    exam,
    examLabel: EXAM_LABELS[exam],
    subject: subject || (selected[0]?.subject ?? 'General'),
    topic: topic || (selected[0]?.topic ?? 'Mixed'),
    count: questions.length,
    negativeMarking,
    durationMinutes,
    questions,
    generatedBy,
    instructions: [
      `Attempt all ${questions.length} questions in ${durationMinutes} minutes; each correct answer scores 1 mark.`,
      negativeMarking > 0
        ? `Each wrong answer deducts ${negativeMarking} mark; unattempted questions score 0.`
        : 'There is no negative marking for this set.',
      'Review the explanation after submitting your attempt.',
    ],
    createdAt: new Date().toISOString(),
  };
}

export interface RevisionExamSet extends ExamSet {
  focusTopics: Array<{ topic: string; accuracy: number | null }>;
}

export interface RevisionSetInput extends GenerateExamSetInput {
  analytics?: Pick<ExamAnalytics, 'weakTopics'> | null;
  weakTopics?: unknown;
}

function resolveFocusTopics(input: RevisionSetInput): RevisionExamSet['focusTopics'] {
  const analyticsWeak = input?.analytics?.weakTopics;
  const fromAnalytics = Array.isArray(analyticsWeak)
    ? analyticsWeak
        .filter(
          (entry) => entry && entry.weak && (entry.total ?? 0) > 0 && normalizeText(entry.topic),
        )
        .map((entry) => ({
          topic: normalizeText(entry.topic),
          accuracy: Number(entry.accuracy) || 0,
        }))
    : [];
  if (fromAnalytics.length > 0) {
    return fromAnalytics
      .sort((a, b) => a.accuracy - b.accuracy || a.topic.localeCompare(b.topic))
      .slice(0, 5);
  }
  const raw = input?.weakTopics;
  const explicit: RevisionExamSet['focusTopics'] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string' && entry.trim()) {
        explicit.push({ topic: normalizeText(entry), accuracy: null });
      } else if (entry && typeof entry === 'object') {
        const record = entry as Record<string, unknown>;
        const topicName = normalizeText(record.topic ?? record.name ?? record.title);
        if (!topicName) continue;
        const accuracy =
          record.accuracy === undefined || record.accuracy === null
            ? null
            : Number(record.accuracy);
        explicit.push({
          topic: topicName,
          accuracy: accuracy !== null && Number.isFinite(accuracy) ? accuracy : null,
        });
      }
    }
  } else {
    for (const entry of toStringList(raw)) {
      explicit.push({ topic: normalizeText(entry), accuracy: null });
    }
  }
  const seen = new Set<string>();
  return explicit
    .filter((entry) => {
      const key = entry.topic.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

export function generateRevisionSet(input: RevisionSetInput): RevisionExamSet {
  const focusTopics = resolveFocusTopics(input ?? {});
  const set = generateExamSet({
    ...input,
    topics: focusTopics.length > 0 ? focusTopics.map((entry) => entry.topic) : undefined,
  });
  const matchedFocus = focusTopics.filter((entry) =>
    set.questions.some((question) => question.topic.toLowerCase() === entry.topic.toLowerCase()),
  );
  return {
    ...set,
    focusTopics,
    instructions: [
      ...set.instructions,
      focusTopics.length > 0
        ? `Revision focus: ${focusTopics.map((entry) => entry.topic).join(', ')}.`
        : 'No weak topics on record yet; this mixed set doubles as a diagnostic.',
      ...(matchedFocus.length < focusTopics.length
        ? ['Some weak topics had no bank questions and were filled with template practice items.']
        : []),
    ],
  };
}

export interface ExamTopicStat {
  correct: number;
  wrong: number;
  unattempted: number;
  total: number;
  accuracy: number;
}

export interface ExamAttemptResult {
  exam: string;
  subject: string;
  totalQuestions: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  maxScore: number;
  percentage: number;
  accuracy: number;
  negativeMarking: number;
  topicStats: Record<string, ExamTopicStat>;
  questions: Array<{
    id: string;
    question: string;
    selected: number | null;
    correctAnswer: number;
    isCorrect: boolean;
    explanation: string;
    topic: string;
    difficulty: QuestionDifficulty;
  }>;
  generatedAt: string;
}

export function normalizeAttemptAnswers(
  answers: unknown,
  questions: ExamQuestion[],
): Array<number | null> {
  const pick = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 4) {
      return value;
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < 4) return parsed;
    }
    return null;
  };
  if (Array.isArray(answers)) {
    return questions.map((_, index) => pick(answers[index]));
  }
  if (answers && typeof answers === 'object') {
    const record = answers as Record<string, unknown>;
    return questions.map((question, index) => {
      const byId = record[question.id];
      if (byId !== undefined) return pick(byId);
      const byIndex = record[String(index)];
      return pick(byIndex);
    });
  }
  return questions.map(() => null);
}

export function gradeExamAttempt(
  set: Pick<ExamSet, 'exam' | 'subject' | 'questions' | 'negativeMarking'>,
  answers: unknown,
  options: { negativeMarking?: number; now?: Date } = {},
): ExamAttemptResult {
  const questions = Array.isArray(set?.questions) ? set.questions : [];
  const negativeMarking = clamp(options.negativeMarking ?? set?.negativeMarking ?? 0, 0, 1);
  const normalized = normalizeAttemptAnswers(answers, questions);
  const topicStats: Record<string, ExamTopicStat> = {};
  let correct = 0;
  let wrong = 0;
  let unattempted = 0;

  const details = questions.map((question, index) => {
    const selected = normalized[index];
    const isCorrect = selected === question.answer;
    const topic = question.topic || 'General';
    if (!topicStats[topic]) {
      topicStats[topic] = { correct: 0, wrong: 0, unattempted: 0, total: 0, accuracy: 0 };
    }
    const stat = topicStats[topic];
    stat.total += 1;
    if (selected === null) {
      unattempted += 1;
      stat.unattempted += 1;
    } else if (isCorrect) {
      correct += 1;
      stat.correct += 1;
    } else {
      wrong += 1;
      stat.wrong += 1;
    }
    return {
      id: question.id,
      question: question.question,
      selected,
      correctAnswer: question.answer,
      isCorrect,
      explanation: question.explanation,
      topic,
      difficulty: question.difficulty,
    };
  });

  for (const stat of Object.values(topicStats)) {
    const attempted = stat.correct + stat.wrong;
    stat.accuracy = attempted > 0 ? roundTo((stat.correct / attempted) * 100, 1) : 0;
  }

  const attempted = correct + wrong;
  const maxScore = questions.length;
  const score = roundTo(correct - wrong * negativeMarking, 2);
  const percentage = maxScore > 0 ? roundTo((Math.max(0, score) / maxScore) * 100, 1) : 0;
  const accuracy = attempted > 0 ? roundTo((correct / attempted) * 100, 1) : 0;

  return {
    exam: set?.exam ?? '',
    subject: set?.subject ?? '',
    totalQuestions: questions.length,
    correct,
    wrong,
    unattempted,
    score,
    maxScore,
    percentage,
    accuracy,
    negativeMarking,
    topicStats,
    questions: details,
    generatedAt: (options.now ?? new Date()).toISOString(),
  };
}

export interface ExamAttemptRecord {
  id?: string;
  createdAt?: string;
  exam?: string;
  subject?: string;
  setId?: string;
  result?: ExamAttemptResult;
}

export interface StudyPlanItem {
  topic: string;
  accuracy: number;
  priority: 'high' | 'medium' | 'low';
  minutesPerDay: number;
  actions: string[];
}

export interface StudyPlan {
  focusTopics: StudyPlanItem[];
  dailyMinutes: number;
  weeklySchedule: Array<{ day: string; focus: string; minutes: number }>;
  notes: string[];
}

const STUDY_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function buildStudyPlan(
  analytics: Pick<ExamAnalytics, 'weakTopics' | 'totalAttempts' | 'averageAccuracy'>,
): StudyPlan {
  const weak = Array.isArray(analytics?.weakTopics) ? analytics.weakTopics : [];
  const focusSource = weak.filter((topic) => topic.weak).slice(0, 3);
  const focusTopics: StudyPlanItem[] = focusSource.map((topic) => {
    const priority: StudyPlanItem['priority'] =
      topic.accuracy < 40 ? 'high' : topic.accuracy < 60 ? 'medium' : 'low';
    const minutesPerDay = priority === 'high' ? 45 : priority === 'medium' ? 30 : 20;
    return {
      topic: topic.topic,
      accuracy: topic.accuracy,
      priority,
      minutesPerDay,
      actions: [
        `Revise ${topic.topic} concepts and rework mistakes from the error log.`,
        `Solve 10 timed ${topic.topic} questions and check each explanation.`,
        `Re-attempt a short ${topic.topic} quiz after 48 hours.`,
      ],
    };
  });

  const dailyMinutes = focusTopics.reduce((sum, item) => sum + item.minutesPerDay, 0);
  const weeklySchedule = STUDY_DAYS.map((day, index) => {
    if (day === 'Sun') {
      return { day, focus: 'Weekly review, error log and full-length mock', minutes: 60 };
    }
    if (focusTopics.length === 0) {
      return { day, focus: 'Full-length timed mock and analysis', minutes: 45 };
    }
    const item = focusTopics[index % focusTopics.length];
    return { day, focus: `${item.topic} revision + practice`, minutes: item.minutesPerDay };
  });

  const notes: string[] = [];
  if (focusTopics.length === 0) {
    notes.push(
      (analytics?.totalAttempts ?? 0) === 0
        ? 'Attempt a diagnostic exam first so the plan can target weak topics.'
        : 'No topic is below 70% accuracy; keep accuracy steady with timed mocks and harder sets.',
    );
  } else {
    notes.push(
      `Focus on ${focusTopics.map((item) => item.topic).join(', ')} first; revisit the plan after the next attempt.`,
    );
  }
  if ((analytics?.totalAttempts ?? 0) > 0) {
    notes.push(`Current average accuracy: ${analytics.averageAccuracy}%.`);
  }

  return { focusTopics, dailyMinutes, weeklySchedule, notes };
}

export interface ExamAnalytics {
  totalAttempts: number;
  averageAccuracy: number;
  averageScorePercent: number;
  totalCorrect: number;
  totalWrong: number;
  totalUnattempted: number;
  weakTopics: Array<{
    topic: string;
    correct: number;
    total: number;
    accuracy: number;
    weak: boolean;
  }>;
  byExam: Array<{ exam: string; attempts: number; averageAccuracy: number }>;
  recentAttempts: Array<{
    id?: string;
    exam: string;
    subject: string;
    score: number;
    maxScore: number;
    percentage: number;
    accuracy: number;
    createdAt?: string;
  }>;
  recommendations: string[];
  studyPlan: StudyPlan;
}

export function buildExamAnalytics(attempts: ExamAttemptRecord[]): ExamAnalytics {
  const list = Array.isArray(attempts) ? attempts.filter((item) => item && item.result) : [];
  const topicAgg: Record<string, { correct: number; total: number }> = {};
  const examAgg: Record<string, { attempts: number; accuracySum: number }> = {};
  let accuracySum = 0;
  let percentSum = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalUnattempted = 0;

  for (const attempt of list) {
    const result = attempt.result as ExamAttemptResult;
    accuracySum += Number(result.accuracy) || 0;
    percentSum += Number(result.percentage) || 0;
    totalCorrect += Number(result.correct) || 0;
    totalWrong += Number(result.wrong) || 0;
    totalUnattempted += Number(result.unattempted) || 0;
    const examKey = normalizeText(attempt.exam ?? result.exam) || 'Unknown';
    if (!examAgg[examKey]) examAgg[examKey] = { attempts: 0, accuracySum: 0 };
    examAgg[examKey].attempts += 1;
    examAgg[examKey].accuracySum += Number(result.accuracy) || 0;

    for (const [topic, stat] of Object.entries(result.topicStats ?? {})) {
      if (!topicAgg[topic]) topicAgg[topic] = { correct: 0, total: 0 };
      topicAgg[topic].correct += stat.correct;
      topicAgg[topic].total += stat.correct + stat.wrong;
    }
  }

  const weakTopics = Object.entries(topicAgg)
    .map(([topic, stat]) => {
      const accuracy = stat.total > 0 ? roundTo((stat.correct / stat.total) * 100, 1) : 0;
      return { topic, correct: stat.correct, total: stat.total, accuracy, weak: accuracy < 70 };
    })
    .sort((a, b) => a.accuracy - b.accuracy);

  const recentAttempts = [...list]
    .sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    })
    .slice(0, 5)
    .map((attempt) => ({
      ...(attempt.id ? { id: attempt.id } : {}),
      exam: normalizeText(attempt.exam ?? attempt.result?.exam),
      subject: normalizeText(attempt.subject ?? attempt.result?.subject),
      score: attempt.result?.score ?? 0,
      maxScore: attempt.result?.maxScore ?? 0,
      percentage: attempt.result?.percentage ?? 0,
      accuracy: attempt.result?.accuracy ?? 0,
      ...(attempt.createdAt ? { createdAt: attempt.createdAt } : {}),
    }));

  const recommendations = weakTopics
    .filter((topic) => topic.weak)
    .slice(0, 3)
    .map(
      (topic) =>
        `Revise ${topic.topic} (${topic.accuracy}% accuracy) and re-attempt a focused mock set.`,
    );
  if (recommendations.length === 0 && list.length > 0) {
    recommendations.push(
      'Accuracy is steady; increase difficulty or move to full-length timed mocks.',
    );
  }

  const count = list.length;
  const averageAccuracy = count > 0 ? roundTo(accuracySum / count, 1) : 0;
  return {
    totalAttempts: count,
    averageAccuracy,
    averageScorePercent: count > 0 ? roundTo(percentSum / count, 1) : 0,
    totalCorrect,
    totalWrong,
    totalUnattempted,
    weakTopics,
    byExam: Object.entries(examAgg).map(([exam, stat]) => ({
      exam,
      attempts: stat.attempts,
      averageAccuracy: roundTo(stat.accuracySum / stat.attempts, 1),
    })),
    recentAttempts,
    recommendations,
    studyPlan: buildStudyPlan({ weakTopics, totalAttempts: count, averageAccuracy }),
  };
}
