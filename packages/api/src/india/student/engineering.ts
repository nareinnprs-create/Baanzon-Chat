import {
  evaluateExpression,
  formatStudentNumber,
  parsePolynomial,
  polynomialToString,
  polyDerivative,
  polyIntegral,
  polySub,
} from './math';
import {
  clamp,
  normalizeText,
  roundTo,
  seededShuffle,
  toFiniteNumber,
  toStringList,
} from './utils';

export interface LabReport {
  title: string;
  branch: string;
  aim: string;
  apparatus: string[];
  theory: string;
  procedure: string[];
  observations: string[];
  calculations: string[];
  result: string;
  conclusion: string;
  precautions: string[];
  vivaQuestions: Array<{ question: string; answer: string }>;
  generatedBy: 'template' | 'input' | 'mixed';
  templateId: string;
}

export interface LabTemplateSummary {
  id: string;
  title: string;
  aim: string;
  branches: string[];
}

interface LabTemplate {
  id: string;
  title: string;
  branches: string[];
  pattern: RegExp;
  build: (
    experiment: string,
    branch: string,
  ) => Omit<LabReport, 'title' | 'branch' | 'vivaQuestions' | 'generatedBy' | 'templateId'>;
}

const LAB_TEMPLATES: LabTemplate[] = [
  {
    id: 'ohms-law',
    title: "Verification of Ohm's Law",
    branches: ['first', 'eee', 'ece', 'mech', 'civil', 'chemical', 'biotech', 'general'],
    pattern: /ohm|resistance|v\s*=\s*i\s*r/i,
    build: () => ({
      aim: "To verify Ohm's law and determine the resistance of a given resistor using a voltmeter-ammeter method.",
      apparatus: [
        'Given resistor',
        'DC regulated power supply',
        'Voltmeter (0-10 V)',
        'Ammeter (0-1 A)',
        'Rheostat',
        'Plug key',
        'Connecting wires',
      ],
      theory:
        "Ohm's law states that at constant temperature, the current (I) flowing through a conductor is directly proportional to the potential difference (V) across it, so V = I × R where R is resistance in ohms. A plot of V versus I is a straight line through the origin whose slope gives R.",
      procedure: [
        'Draw the circuit diagram and connect the resistor, ammeter in series and voltmeter in parallel as shown.',
        'Keep the rheostat at maximum resistance and the power supply at minimum output before switching on.',
        'Increase the current in regular steps using the rheostat and record ammeter and voltmeter readings.',
        'Repeat for at least six readings and plot a graph of V (y-axis) against I (x-axis).',
        'Calculate the slope of the straight-line portion and compare with the marked resistance.',
      ],
      observations: [
        'Least count of voltmeter: ___ V; least count of ammeter: ___ A',
        'Observation table: S.No. | Current I (A) | Voltage V (V) | R = V/I (ohm)',
        'Record 6 readings and compute mean resistance.',
      ],
      calculations: [
        'Mean resistance R = (sum of V/I values) / number of readings',
        'Percentage error = |R_experimental - R_marked| / R_marked × 100',
      ],
      result:
        "The experimental value of resistance is ___ ohm, which agrees with the marked value within experimental error, verifying Ohm's law.",
      conclusion:
        'The V-I graph is a straight line through the origin, confirming that current is proportional to voltage at constant temperature.',
      precautions: [
        'Check meter zero error before starting and connect polarities correctly.',
        'Do not pass excessive current through the resistor to avoid heating.',
        'Tighten all connections and keep the rheostat at maximum initially.',
      ],
    }),
  },
  {
    id: 'logic-gates',
    title: 'Verification of Logic Gates',
    branches: ['ece', 'eee', 'cse', 'it', 'first', 'general'],
    pattern: /logic\s*gate|and\s*gate|or\s*gate|nand|truth\s*table/i,
    build: () => ({
      aim: 'To verify the truth tables of basic and universal logic gates (AND, OR, NOT, NAND) using ICs.',
      apparatus: [
        'IC 7408 (AND), IC 7432 (OR), IC 7404 (NOT), IC 7400 (NAND)',
        'Breadboard',
        '5 V regulated DC power supply',
        'LED indicators with 330 ohm resistors',
        'Toggle switches',
        'Multimeter and jumper wires',
      ],
      theory:
        'Logic gates implement Boolean operations on binary inputs (0 = low, 1 = high). AND gives output 1 only when all inputs are 1, OR gives 1 when any input is 1, NOT inverts the input, and NAND is the complement of AND. NAND is called a universal gate because any logic function can be built from it.',
      procedure: [
        'Place the IC on the breadboard and connect Vcc (pin 14) to +5 V and GND (pin 7) to ground.',
        'Connect the input pins to toggle switches and the output pin to an LED through a 330 ohm resistor.',
        'Apply all four input combinations (00, 01, 10, 11) for two-input gates and both (0, 1) for NOT.',
        'Record the LED state and output voltage for each combination in the truth table.',
        'Verify that measured outputs match the expected Boolean truth table.',
      ],
      observations: [
        'Truth table columns: A | B | Output | LED state (ON/OFF) | Output voltage (V)',
        'Note Vcc and IC pin numbers used for each gate.',
      ],
      calculations: [
        'Verify each row against the Boolean expression (for example, Y = A·B for AND).',
        'Compare measured high/low voltages with logic thresholds (typically >2.4 V high, <0.8 V low).',
      ],
      result: 'The observed truth table for each logic gate matches the theoretical truth table.',
      conclusion:
        'Basic and universal logic gates were verified, and NAND can be used to realise any Boolean function.',
      precautions: [
        'Observe IC pin orientation and notch before inserting the chip.',
        'Never exceed 5 V supply and avoid shorting output to ground.',
        'Check LED polarity and resistor value before powering the circuit.',
      ],
    }),
  },
  {
    id: 'pn-junction-diode',
    title: 'PN Junction Diode V-I Characteristics',
    branches: ['ece', 'eee', 'first', 'general'],
    pattern: /pn\s*junction|diode|zener|v-i\s*characteristic/i,
    build: () => ({
      aim: 'To study the forward and reverse V-I characteristics of a PN junction diode and determine its cut-in voltage.',
      apparatus: [
        'PN junction diode (1N4007)',
        'Regulated DC power supply (0-15 V)',
        'Voltmeter and milliammeter/microammeter',
        'Series resistor (1 kohm)',
        'Rheostat, plug key and connecting wires',
      ],
      theory:
        'A PN junction diode conducts appreciably in forward bias once the applied voltage exceeds the barrier potential (about 0.7 V for silicon). In reverse bias only a small reverse saturation current flows until breakdown. The V-I curve shows the diode as a unidirectional switch.',
      procedure: [
        'Connect the diode in forward bias with a series resistor and meters as per the circuit diagram.',
        'Increase the forward voltage in small steps and record forward current.',
        'Reverse the supply connections for reverse bias and record reverse current in microamperes.',
        'Plot forward and reverse characteristics on suitable scales.',
        'Determine the cut-in voltage from the forward curve and breakdown voltage if observed.',
      ],
      observations: [
        'Forward bias table: V_f (V) | I_f (mA); Reverse bias table: V_r (V) | I_r (µA)',
        'Diode type: silicon/germanium; room temperature: ___ °C',
      ],
      calculations: [
        'Static resistance R_f = V_f / I_f at a chosen operating point.',
        'Dynamic resistance r_d = ΔV_f / ΔI_f from the linear region of the forward curve.',
      ],
      result:
        'The diode conducts only in forward bias beyond the cut-in voltage of about ___ V; reverse saturation current is ___ µA.',
      conclusion:
        'The PN junction diode behaves as a unidirectional device and its V-I characteristics confirm forward conduction and reverse blocking.',
      precautions: [
        'Do not exceed the rated forward current of the diode.',
        'Limit reverse voltage to avoid permanent breakdown in a standard diode.',
        'Take meter readings carefully, especially microampere range in reverse bias.',
      ],
    }),
  },
  {
    id: 'simple-pendulum',
    title: 'Acceleration due to Gravity using Simple Pendulum',
    branches: ['first', 'mech', 'civil', 'chemical', 'biotech', 'general'],
    pattern: /pendulum|acceleration\s*due\s*to\s*gravity|\bg\b/i,
    build: () => ({
      aim: 'To determine the acceleration due to gravity using a simple pendulum and plot L-T² graph.',
      apparatus: [
        'Simple pendulum with bob',
        'Stopwatch',
        'Metre scale',
        'Clamp stand',
        'Vernier calipers',
      ],
      theory:
        'For small angular displacement, the period of a simple pendulum is T = 2π√(L/g), where L is the effective length and g is acceleration due to gravity. Rearranging gives g = 4π²L/T², and the slope of an L versus T² graph equals g/(4π²).',
      procedure: [
        'Measure the diameter of the bob with vernier calipers and the length of thread with a metre scale.',
        'Suspend the bob from the clamp stand and keep the effective length around 80-100 cm.',
        'Displace the bob by a small angle (<10°) and release it smoothly.',
        'Measure the time for 20 oscillations with a stopwatch and repeat for five different lengths.',
        'Plot L against T² and compute g from the slope.',
      ],
      observations: [
        'Diameter of bob: ___ cm; radius: ___ cm',
        'Table: S.No. | Thread length (cm) | Effective length L (m) | Time for 20 oscillations (s) | T (s) | T² (s²)',
      ],
      calculations: [
        'T = time for 20 oscillations / 20',
        'g = 4π²L / T² for each reading; take the mean',
        'Slope of L vs T² graph = g / (4π²)',
      ],
      result:
        'The acceleration due to gravity determined experimentally is ___ m/s² (standard value 9.8 m/s²).',
      conclusion:
        'The value of g obtained from the L-T² graph agrees with the standard value within experimental error.',
      precautions: [
        'Keep amplitude small so the simple harmonic approximation holds.',
        'Measure time for multiple oscillations to reduce human reaction error.',
        'Ensure the pendulum swings in one plane without twisting.',
      ],
    }),
  },
  {
    id: 'volumetric-titration',
    title: 'Volumetric Titration',
    branches: ['first', 'chemical', 'biotech', 'general'],
    pattern: /titration|volumetric|neutrali|molarity|acid\s*base/i,
    build: () => ({
      aim: 'To determine the concentration of a given acid/base solution by volumetric titration using a standard solution.',
      apparatus: [
        'Burette (50 mL)',
        'Pipette (20 mL)',
        'Conical flask',
        'Stand with burette clamp',
        'Standard solution and analyte solution',
        'Indicator (phenolphthalein or methyl orange)',
      ],
      theory:
        'In a neutralisation titration, the amount of acid reacts with an equivalent amount of base: N1V1 = N2V2 (or M1V1/n1 = M2V2/n2 for molarity). The equivalence point is detected using an acid-base indicator that changes colour near the endpoint pH.',
      procedure: [
        'Rinse the burette with the standard solution and fill it without air bubbles.',
        'Pipette out 20 mL of the analyte into a clean conical flask and add 2-3 drops of indicator.',
        'Titrate slowly while swirling until a persistent faint colour change appears.',
        'Record the initial and final burette readings and repeat for concordant readings.',
        'Compute the concentration using the normality/molarity equation.',
      ],
      observations: [
        'Burette readings table: Trial | Initial (mL) | Final (mL) | Volume used (mL)',
        'Take at least three concordant readings within ±0.1 mL.',
      ],
      calculations: [
        'Mean titre volume V1 = ___ mL',
        'Using N1V1 = N2V2, calculate unknown normality N2',
        'Convert normality to molarity using equivalent factor of the acid/base',
      ],
      result: 'The concentration of the given solution is ___ N (___ M).',
      conclusion:
        'The unknown concentration was determined accurately by volumetric titration and agrees with expected values within experimental error.',
      precautions: [
        'Read the burette meniscus at eye level and avoid parallax error.',
        'Remove air bubbles from the burette tip before recording readings.',
        'Add indicator in small quantity and stop at the first persistent colour change.',
      ],
    }),
  },
  {
    id: 'youngs-modulus',
    title: "Young's Modulus of Elasticity",
    branches: ['mech', 'civil', 'general'],
    pattern: /young|tensile|stress|strain|elongation/i,
    build: () => ({
      aim: "To determine Young's modulus of elasticity of a given wire/material using a tensile test or Searle's apparatus.",
      apparatus: [
        'Test wire specimen',
        'Searle apparatus / universal testing machine',
        'Vernier scale and screw gauge',
        'Slotted weights',
        'Metre scale',
      ],
      theory:
        "Within the elastic limit, stress is proportional to strain (Hooke's law). Young's modulus E = stress / strain = (F/A) / (ΔL/L) = F·L / (A·ΔL), where F is applied load, A is cross-sectional area, L is original length and ΔL is elongation.",
      procedure: [
        'Measure the original length L and diameter d of the wire at several points using a screw gauge.',
        'Set up the apparatus and adjust the vernier to zero with the initial dead load.',
        'Add known loads in equal steps and record the corresponding elongation from the vernier scale.',
        'Unload and check for elastic recovery; repeat readings if needed.',
        'Plot load versus elongation and calculate the slope.',
      ],
      observations: [
        'Original length L = ___ m; mean diameter d = ___ mm; area A = πd²/4 = ___ m²',
        'Table: S.No. | Load F (N) | Elongation ΔL (mm) | Strain = ΔL/L | Stress = F/A',
      ],
      calculations: [
        'E = (F × L) / (A × ΔL) or E = (L/A) × (slope of F vs ΔL)',
        'Compare with standard Young’s modulus of the material.',
      ],
      result: "Young's modulus of the given material is ___ N/m² (Pa).",
      conclusion:
        'The material obeys Hooke’s law within the tested load range and its experimental Young’s modulus agrees with the standard value.',
      precautions: [
        'Measure wire diameter at multiple positions and take the mean.',
        'Apply loads gently and avoid exceeding the elastic limit.',
        'Account for initial sag and zero error of the vernier.',
      ],
    }),
  },
  {
    id: 'programming-lab',
    title: 'Programming & Data Structures Lab',
    branches: ['cse', 'it', 'general'],
    pattern: /sorting|searching|algorithm|program|data\s*structure|stack|queue|linked\s*list/i,
    build: (experiment) => ({
      aim: `To design, implement and test ${experiment} using a suitable programming language and analyse its time complexity.`,
      apparatus: [
        'PC with C/C++/Java/Python compiler or IDE',
        'Sample input data sets',
        'Algorithm design notes',
      ],
      theory:
        'An algorithm is a finite sequence of well-defined steps that transforms input into output. Complexity analysis estimates how running time and memory grow with input size n (Big-O notation), which helps choose the right data structure for a problem.',
      procedure: [
        'Study the problem statement and write the algorithm/pseudocode with input, output and edge cases.',
        'Implement the algorithm in the chosen language with clear functions and comments.',
        'Run the program on sample inputs including boundary cases (empty, single element, sorted/reverse sorted).',
        'Record outputs and measure execution time for increasing input sizes.',
        'Compare observed time growth with the expected Big-O complexity.',
      ],
      observations: [
        'Sample test cases table: Input | Expected output | Actual output | Pass/Fail',
        'Timing table: Input size n | Observed time (ms) | Expected complexity',
      ],
      calculations: [
        'Count basic operations for the best, average and worst cases.',
        'Estimate time complexity from the growth of execution time with n.',
      ],
      result: `The program for ${experiment} produces the expected outputs for all test cases and matches the predicted time complexity.`,
      conclusion:
        'The implementation was verified against sample and boundary cases, and complexity analysis confirms its scalability.',
      precautions: [
        'Test boundary cases and invalid inputs as well as typical inputs.',
        'Free dynamically allocated memory where applicable.',
        'Avoid platform-dependent assumptions while measuring time.',
      ],
    }),
  },
  {
    id: 'sql-dbms-lab',
    title: 'SQL & DBMS Lab',
    branches: ['cse', 'it', 'general'],
    pattern: /\bsql\b|dbms|database|query|normalization/i,
    build: (experiment) => ({
      aim: `To design database tables and execute SQL queries to demonstrate ${experiment}.`,
      apparatus: [
        'DBMS software (MySQL/PostgreSQL/SQLite)',
        'Sample schema and data',
        'SQL client/CLI',
      ],
      theory:
        'A relational database stores data in tables with keys and constraints. SQL supports DDL for schema definition and DML for querying and modifying data. Normalization reduces redundancy and update anomalies, while indexes speed up lookups at the cost of extra storage and write overhead.',
      procedure: [
        'Create the required tables with primary keys, foreign keys and appropriate constraints.',
        'Insert sample records covering normal and edge cases.',
        'Write and execute the required SELECT/JOIN/GROUP BY queries.',
        'Verify query outputs against manually computed results.',
        'Record query plans using EXPLAIN and note the effect of indexes where applicable.',
      ],
      observations: [
        'Schema table: Table name | Columns | Keys/constraints',
        'Query output tables for each query with expected vs actual rows.',
      ],
      calculations: [
        'Count rows returned and verify joins/aggregates manually.',
        'Compare EXPLAIN cost before and after adding an index.',
      ],
      result: `All required SQL statements executed successfully and produced the expected result sets for ${experiment}.`,
      conclusion:
        'The schema satisfies the required normal form and the queries return accurate results with predictable performance.',
      precautions: [
        'Back up or use a test database before running UPDATE/DELETE statements.',
        'Use transactions where multiple related writes must succeed together.',
        'Handle NULL values explicitly in aggregates and joins.',
      ],
    }),
  },
  {
    id: 'concrete-compressive-strength',
    title: 'Compressive Strength of Concrete Cubes',
    branches: ['civil', 'general'],
    pattern: /concrete|compressive\s*strength|slump|cube\s*test|cement/i,
    build: (experiment) => ({
      aim: `To determine the compressive strength of concrete cubes and workability for ${experiment}.`,
      apparatus: [
        'Concrete cube moulds (150 mm × 150 mm × 150 mm)',
        'Compression testing machine',
        'Slump cone and tamping rod',
        'Weighing balance and mixing tray',
        'Curing tank',
      ],
      theory:
        'Concrete gains strength through hydration of cement. Compressive strength is measured on standard cubes cured for 7 and 28 days and loaded until failure: f_ck = P / A, where P is the ultimate load in N and A is the cube face area in mm². Slump measures workability of the fresh mix.',
      procedure: [
        'Proportion cement, fine aggregate, coarse aggregate and water as per the mix design.',
        'Perform the slump test on the fresh mix and record the slump value in mm.',
        'Fill the cube moulds in three layers, tamping each layer 25 times, and level the top surface.',
        'Demould the cubes after 24 hours and cure them in water for 7 or 28 days.',
        'Test the cubes in the compression testing machine at a steady loading rate and record the failure load.',
      ],
      observations: [
        'Mix ratio: ___ ; water-cement ratio: ___ ; slump: ___ mm',
        'Table: Cube ID | Age (days) | Mass (kg) | Failure load P (kN) | Compressive strength (N/mm²)',
      ],
      calculations: [
        'A = 150 mm × 150 mm = 22500 mm² (for 150 mm cubes)',
        'f_ck = P / A, converting P from kN to N',
        'Compare mean strength with the target characteristic strength for the grade.',
      ],
      result: 'The average compressive strength of the concrete cubes at ___ days is ___ N/mm².',
      conclusion:
        'The measured compressive strength and slump confirm whether the mix meets the specified grade and workability requirements.',
      precautions: [
        'Cure cubes continuously and test at the specified age.',
        'Apply load without shock and at a uniform rate.',
        'Use standard moulds and compact each layer uniformly to avoid honeycombing.',
      ],
    }),
  },
  {
    id: 'thevenin-norton',
    title: "Thevenin's and Norton's Theorem",
    branches: ['ece', 'eee', 'first', 'general'],
    pattern: /thevenin|norton|superposition|kirchhoff|kvl|kcl/i,
    build: (experiment) => ({
      aim: `To verify Thevenin's and Norton's theorem for a DC network in ${experiment}.`,
      apparatus: [
        'DC regulated power supply',
        'Resistors of known values',
        'Breadboard and connecting wires',
        'Digital multimeter',
        'Variable load resistor (potentiometer or decade box)',
      ],
      theory:
        'Any linear two-terminal network can be replaced by a Thevenin equivalent voltage source V_th in series with resistance R_th, or a Norton equivalent current source I_N in parallel with R_N. R_th is the resistance seen from the load terminals with independent sources replaced by their internal resistances, and V_th = I_N × R_th.',
      procedure: [
        'Connect the given DC network on the breadboard and measure the load current and voltage.',
        'Remove the load and measure the open-circuit voltage V_th across the load terminals.',
        'Short the source and measure the equivalent resistance R_th across the load terminals.',
        'Construct the Thevenin equivalent circuit with V_th and R_th and reconnect the load resistor.',
        'Measure load current and voltage for several load values and compare with the original network.',
      ],
      observations: [
        'Original network: V_L = ___ V, I_L = ___ mA',
        'Thevenin values: V_th = ___ V, R_th = ___ ohm, I_N = V_th / R_th = ___ mA',
        'Table: Load R_L (ohm) | Original I_L (mA) | Thevenin I_L (mA) | Error (%)',
      ],
      calculations: [
        'R_th = V_oc / I_sc where I_sc is the short-circuit current',
        'I_L = V_th / (R_th + R_L) for the Thevenin equivalent',
        'Percentage error = |I_original - I_equivalent| / I_original × 100',
      ],
      result:
        'The Thevenin and Norton equivalent circuits give load currents that agree with the original network within experimental error.',
      conclusion:
        'Thevenin and Norton theorems were verified, showing that a linear network can be reduced to a single source and resistance for load analysis.',
      precautions: [
        'Switch off the supply before changing circuit connections.',
        'Measure R_th with all independent sources replaced by their internal resistances, not left active.',
        'Use multimeter ranges that suit the expected voltage and current values.',
      ],
    }),
  },
];

const BRANCH_NAMES: Record<string, string> = {
  cse: 'Computer Science & Engineering',
  it: 'Information Technology',
  computer: 'Computer Science & Engineering',
  ece: 'Electronics & Communication Engineering',
  electronics: 'Electronics & Communication Engineering',
  eee: 'Electrical & Electronics Engineering',
  electrical: 'Electrical & Electronics Engineering',
  mech: 'Mechanical Engineering',
  mechanical: 'Mechanical Engineering',
  civil: 'Civil Engineering',
  chemical: 'Chemical Engineering',
  biotech: 'Biotechnology',
  biotechnology: 'Biotechnology',
  first: 'First Year Engineering Sciences',
  physics: 'First Year Engineering Sciences',
  chemistry: 'First Year Engineering Sciences',
  general: 'General Engineering',
};

export function normalizeEngineeringBranch(value: unknown): string {
  const raw = normalizeText(value);
  if (!raw) return 'General Engineering';
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  return BRANCH_NAMES[key] ?? raw;
}

const BRANCH_KEY_ALIASES: Record<string, string> = {
  cse: 'cse',
  computer: 'cse',
  computerscience: 'cse',
  computerscienceengineering: 'cse',
  it: 'it',
  informationtechnology: 'it',
  ece: 'ece',
  electronics: 'ece',
  electronicscommunication: 'ece',
  electronicsandcommunicationengineering: 'ece',
  eee: 'eee',
  electrical: 'eee',
  electricalelectronics: 'eee',
  electricalandelectronicsengineering: 'eee',
  mech: 'mech',
  mechanical: 'mech',
  mechanicalengineering: 'mech',
  civil: 'civil',
  civilengineering: 'civil',
  chemical: 'chemical',
  chemicalengineering: 'chemical',
  biotech: 'biotech',
  biotechnology: 'biotech',
  first: 'first',
  firstyear: 'first',
  firstyearengineering: 'first',
  firstyearengineeringsciences: 'first',
  physics: 'first',
  chemistry: 'first',
  general: 'general',
  generalengineering: 'general',
};

export function engineeringBranchKey(value: unknown): string {
  const raw = normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (!raw) return 'general';
  if (BRANCH_KEY_ALIASES[raw]) return BRANCH_KEY_ALIASES[raw];
  const canonical = normalizeEngineeringBranch(value);
  for (const [key, name] of Object.entries(BRANCH_NAMES)) {
    if (name === canonical) return BRANCH_KEY_ALIASES[key] ?? key;
  }
  return 'general';
}

export function listLabReportTemplates(branch?: unknown): LabTemplateSummary[] {
  const key =
    branch === undefined || branch === null || normalizeText(branch) === ''
      ? 'general'
      : engineeringBranchKey(branch);
  const templates = LAB_TEMPLATES.filter(
    (template) => key === 'general' || template.branches.includes(key),
  );
  return templates.map((template) => {
    const sample = template.build(template.title, normalizeEngineeringBranch(branch));
    return {
      id: template.id,
      title: template.title,
      aim: sample.aim,
      branches: [...template.branches],
    };
  });
}

interface VivaBankEntry {
  keywords: string[];
  label: string;
  questions: Array<{ question: string; answer: string; difficulty: 'easy' | 'medium' | 'hard' }>;
}

const VIVA_BANK: VivaBankEntry[] = [
  {
    label: 'Data Structures & Algorithms',
    keywords: [
      'dsa',
      'algorithm',
      'data structure',
      'sorting',
      'searching',
      'tree',
      'graph',
      'linked list',
      'stack',
      'queue',
      'hashing',
      'complexity',
      'dynamic programming',
    ],
    questions: [
      {
        question: 'What is the time complexity of binary search and why?',
        answer: 'O(log n), because each comparison halves the search space.',
        difficulty: 'easy',
      },
      {
        question: 'Compare an array and a linked list.',
        answer:
          'Arrays provide O(1) random access but costly middle insertion; linked lists allow O(1) insertion at a known node but O(n) access and extra pointer memory.',
        difficulty: 'easy',
      },
      {
        question: 'When does a hash table degrade to O(n) lookup?',
        answer:
          'When many keys collide into the same bucket, for example with a poor hash function or high load factor.',
        difficulty: 'medium',
      },
      {
        question: 'Explain the difference between BFS and DFS.',
        answer:
          'BFS explores level by level using a queue and finds shortest paths in unweighted graphs; DFS explores depth-first using a stack/recursion and is useful for connectivity, cycles and topological sort.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'DBMS & SQL',
    keywords: [
      'dbms',
      'sql',
      'database',
      'normalization',
      'transaction',
      'acid',
      'index',
      'join',
      'primary key',
      'foreign key',
    ],
    questions: [
      {
        question: 'What is the difference between a primary key and a unique key?',
        answer:
          'A primary key uniquely identifies each row, cannot be NULL and only one is allowed per table; a unique key also enforces uniqueness but can allow NULLs and multiple unique constraints can exist.',
        difficulty: 'easy',
      },
      {
        question: 'Explain ACID properties with an example.',
        answer:
          'Atomicity (all-or-nothing), Consistency (valid state transitions), Isolation (concurrent transactions do not interfere) and Durability (committed changes survive failures), for example in a bank transfer.',
        difficulty: 'easy',
      },
      {
        question: 'What is 3NF and how does it differ from BCNF?',
        answer:
          'A relation is in 3NF if it is in 2NF and has no transitive dependency of non-key attributes on the key; BCNF additionally requires every determinant to be a candidate key.',
        difficulty: 'medium',
      },
      {
        question: 'Why do we use indexes and what is their downside?',
        answer:
          'Indexes (often B+ trees) speed up lookups, joins and range queries, but consume extra storage and slow down inserts, updates and deletes.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Operating Systems',
    keywords: [
      'operating system',
      'os',
      'process',
      'thread',
      'scheduling',
      'deadlock',
      'paging',
      'virtual memory',
      'semaphore',
      'mutex',
    ],
    questions: [
      {
        question: 'What is the difference between a process and a thread?',
        answer:
          'A process has its own address space and resources; threads share the address space of a process and are lighter to create and switch.',
        difficulty: 'easy',
      },
      {
        question: 'What are the necessary conditions for a deadlock?',
        answer:
          'Mutual exclusion, hold and wait, no preemption and circular wait must all hold simultaneously.',
        difficulty: 'medium',
      },
      {
        question: 'Explain virtual memory and page faults.',
        answer:
          'Virtual memory lets processes use more memory than physical RAM by mapping pages to disk; a page fault occurs when a referenced page is not resident and must be loaded.',
        difficulty: 'medium',
      },
      {
        question: 'How does Round Robin scheduling work?',
        answer:
          'Each ready process runs for a fixed time quantum in a circular queue; it improves response time but has context-switch overhead and can favour short jobs.',
        difficulty: 'easy',
      },
    ],
  },
  {
    label: 'Computer Networks',
    keywords: ['network', 'tcp', 'udp', 'http', 'dns', 'osi', 'ip', 'routing', 'socket'],
    questions: [
      {
        question: 'Why does TCP use a three-way handshake?',
        answer:
          'SYN, SYN-ACK, ACK synchronizes sequence numbers and confirms both sides can send and receive before data transfer.',
        difficulty: 'easy',
      },
      {
        question: 'Compare TCP and UDP.',
        answer:
          'TCP is connection-oriented, reliable and ordered with flow/congestion control; UDP is connectionless, unreliable and lower overhead, suited to real-time streams and DNS queries.',
        difficulty: 'easy',
      },
      {
        question: 'What happens when you type a website address in a browser?',
        answer:
          'DNS resolves the host, TCP/TLS connection is established, an HTTP request is sent, the server responds and the browser renders the page while fetching subresources.',
        difficulty: 'medium',
      },
      {
        question: 'What is the difference between a router and a switch?',
        answer:
          'A switch forwards frames within a local network using MAC addresses (layer 2); a router forwards packets between networks using IP addresses (layer 3).',
        difficulty: 'easy',
      },
    ],
  },
  {
    label: 'Thermodynamics & Thermal Engineering',
    keywords: [
      'thermodynamic',
      'entropy',
      'enthalpy',
      'heat engine',
      'carnot',
      'boiler',
      'refrigeration',
      'thermal',
    ],
    questions: [
      {
        question: 'State the first law of thermodynamics.',
        answer:
          'Energy is conserved: ΔU = Q - W for a closed system, where heat added minus work done equals change in internal energy.',
        difficulty: 'easy',
      },
      {
        question: 'Why is the Carnot cycle efficiency the maximum possible?',
        answer:
          'It is a reversible cycle operating between two reservoirs; any irreversibility reduces efficiency, giving η = 1 - T_cold/T_hot.',
        difficulty: 'medium',
      },
      {
        question: 'What is entropy and how does it change in a reversible process?',
        answer:
          'Entropy is a measure of molecular disorder; for a reversible adiabatic process it stays constant, and for any real process the universe entropy increases.',
        difficulty: 'medium',
      },
      {
        question: 'Differentiate between a heat engine and a heat pump.',
        answer:
          'A heat engine converts heat from a hot reservoir into work; a heat pump uses work to transfer heat from a cold space to a hot space.',
        difficulty: 'easy',
      },
    ],
  },
  {
    label: 'Strength of Materials & Mechanics',
    keywords: [
      'som',
      'mechanics',
      'stress',
      'strain',
      'young',
      'bending',
      'torsion',
      'beam',
      'truss',
      'moment',
    ],
    questions: [
      {
        question: "Define Young's modulus.",
        answer:
          'It is the ratio of longitudinal stress to longitudinal strain within the elastic limit, E = stress/strain, measured in Pa.',
        difficulty: 'easy',
      },
      {
        question: 'What is the difference between engineering stress and true stress?',
        answer:
          'Engineering stress uses the original cross-sectional area, while true stress uses the instantaneous area during deformation.',
        difficulty: 'medium',
      },
      {
        question:
          'Why is a hollow shaft preferred over a solid shaft of the same weight for torsion?',
        answer:
          'Torsional shear stress is highest at the outer surface, so moving material away from the axis increases the polar moment of inertia and strength per unit weight.',
        difficulty: 'medium',
      },
      {
        question: 'What are the assumptions of simple bending theory?',
        answer:
          'The beam is initially straight and homogeneous, material is elastic and follows Hooke’s law, and plane sections remain plane after bending.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Electronics & Circuits',
    keywords: [
      'electronics',
      'diode',
      'transistor',
      'bjt',
      'mosfet',
      'amplifier',
      'rectifier',
      'logic gate',
      'op amp',
      'circuit',
      'ohm',
    ],
    questions: [
      {
        question: 'Why is a PN junction diode used as a rectifier?',
        answer:
          'It conducts in forward bias and blocks in reverse bias, converting alternating current into pulsating direct current.',
        difficulty: 'easy',
      },
      {
        question: 'What is the difference between a BJT and a MOSFET?',
        answer:
          'A BJT is current-controlled with lower input impedance; a MOSFET is voltage-controlled with very high input impedance and is widely used in integrated circuits.',
        difficulty: 'medium',
      },
      {
        question: 'State the ideal op-amp assumptions.',
        answer:
          'Infinite open-loop gain, infinite input impedance, zero output impedance and zero input offset, which support virtual short analysis in negative feedback.',
        difficulty: 'medium',
      },
      {
        question: 'What is the purpose of a bypass capacitor in an amplifier?',
        answer:
          'It provides a low-impedance path for AC signals around an emitter/source resistor, preserving DC bias stability while maintaining AC gain.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Electrical Engineering',
    keywords: [
      'electrical',
      'transformer',
      'motor',
      'generator',
      'ac circuit',
      'dc circuit',
      'power system',
      'three phase',
      'induction',
    ],
    questions: [
      {
        question: 'Why is a transformer rated in kVA and not kW?',
        answer:
          'Its losses depend on voltage (iron loss) and current (copper loss), not on the load power factor, so the rating reflects apparent power.',
        difficulty: 'medium',
      },
      {
        question: 'What is the principle of an induction motor?',
        answer:
          'A rotating magnetic field from stator windings induces currents in the rotor, which interact with the field to produce torque.',
        difficulty: 'easy',
      },
      {
        question: 'What is the difference between series and parallel circuits?',
        answer:
          'In series the same current flows and voltage divides; in parallel the same voltage appears across branches and current divides.',
        difficulty: 'easy',
      },
      {
        question: 'What is power factor and how can it be improved?',
        answer:
          'Power factor is the cosine of the phase angle between voltage and current; it can be improved by adding shunt capacitors to supply reactive power.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Signals, Control & Mathematics',
    keywords: [
      'signal',
      'control',
      'laplace',
      'fourier',
      'transfer function',
      'calculus',
      'matrix',
      'linear algebra',
      'probability',
      'differential equation',
      'mathematics',
    ],
    questions: [
      {
        question: 'What is the Laplace transform used for in engineering?',
        answer:
          'It converts linear differential equations in time into algebraic equations in the s-domain, making transfer function and stability analysis easier.',
        difficulty: 'medium',
      },
      {
        question: 'What is the significance of poles in a transfer function?',
        answer:
          'Poles determine natural response and stability; for a causal system to be stable all poles must lie in the left half of the s-plane.',
        difficulty: 'medium',
      },
      {
        question: 'State the condition for a square matrix to be invertible.',
        answer:
          'Its determinant must be non-zero, equivalently its columns/rows are linearly independent.',
        difficulty: 'easy',
      },
      {
        question: 'Explain the difference between definite and indefinite integrals.',
        answer:
          'An indefinite integral gives a family of antiderivatives with + C, while a definite integral gives a number representing signed area between limits.',
        difficulty: 'easy',
      },
    ],
  },
  {
    label: 'Physics & Optics',
    keywords: [
      'physics',
      'optics',
      'lens',
      'mirror',
      'refraction',
      'reflection',
      'interference',
      'diffraction',
      'pendulum',
      'wave',
      'semiconductor',
    ],
    questions: [
      {
        question: 'State Snell’s law of refraction.',
        answer:
          'n1 sin θ1 = n2 sin θ2, where n is refractive index and angles are measured from the normal.',
        difficulty: 'easy',
      },
      {
        question: 'What is the condition for total internal reflection?',
        answer:
          'Light travels from a denser to a rarer medium and the angle of incidence exceeds the critical angle.',
        difficulty: 'easy',
      },
      {
        question: 'Why does a prism disperse white light?',
        answer:
          'Refractive index depends on wavelength, so different colours bend by different amounts.',
        difficulty: 'medium',
      },
      {
        question: 'What is the photoelectric effect?',
        answer:
          'Emission of electrons from a metal surface when light of frequency above the threshold shines on it; electron energy depends on frequency, not intensity.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Chemistry',
    keywords: [
      'chemistry',
      'titration',
      'mole',
      'molarity',
      'ph',
      'reaction',
      'acid',
      'base',
      'organic',
      'periodic',
      'bonding',
    ],
    questions: [
      {
        question: 'What is a mole and how is it related to Avogadro’s number?',
        answer:
          'One mole contains 6.022 × 10²³ particles and its mass in grams equals the molar mass of the substance.',
        difficulty: 'easy',
      },
      {
        question: 'How does pH depend on hydrogen ion concentration?',
        answer: 'pH = -log10[H+], so a tenfold increase in [H+] lowers pH by one unit.',
        difficulty: 'easy',
      },
      {
        question: 'What is the difference between molarity and molality?',
        answer:
          'Molarity is moles of solute per litre of solution and changes with temperature; molality is moles per kilogram of solvent and is temperature independent.',
        difficulty: 'medium',
      },
      {
        question: 'Why is water a polar molecule?',
        answer:
          'Oxygen is more electronegative than hydrogen, creating partial charges and a bent molecular geometry with a net dipole moment.',
        difficulty: 'easy',
      },
    ],
  },
  {
    label: 'Machine Learning & AI',
    keywords: [
      'machine learning',
      'ml',
      'artificial intelligence',
      'ai',
      'neural network',
      'regression',
      'classification',
      'overfitting',
      'deep learning',
    ],
    questions: [
      {
        question: 'What is overfitting and how can it be reduced?',
        answer:
          'Overfitting is fitting noise in training data and failing to generalize; reduce it with more data, simpler models, regularization, dropout or early stopping.',
        difficulty: 'easy',
      },
      {
        question: 'Explain the bias-variance tradeoff.',
        answer:
          'High bias underfits and high variance overfits; model complexity should balance both to minimise expected test error.',
        difficulty: 'medium',
      },
      {
        question: 'What is the difference between supervised and unsupervised learning?',
        answer:
          'Supervised learning uses labelled examples to predict a target; unsupervised learning finds patterns or clusters in unlabelled data.',
        difficulty: 'easy',
      },
      {
        question: 'Why is gradient descent used in training neural networks?',
        answer:
          'It iteratively updates weights in the direction that reduces the loss using gradients computed by backpropagation.',
        difficulty: 'medium',
      },
    ],
  },
  {
    label: 'Civil Engineering',
    keywords: [
      'civil',
      'concrete',
      'structure',
      'foundation',
      'surveying',
      'soil',
      'fluid',
      'hydraulics',
      'construction',
    ],
    questions: [
      {
        question: 'What is the purpose of curing concrete?',
        answer:
          'Curing maintains moisture and temperature so cement hydrates properly, developing strength and durability while reducing cracking.',
        difficulty: 'easy',
      },
      {
        question: 'What is the difference between a shallow and a deep foundation?',
        answer:
          'Shallow foundations transfer loads near the surface through footings/rafts; deep foundations use piles or wells to reach stronger strata when surface soil is weak.',
        difficulty: 'easy',
      },
      {
        question: 'State Bernoulli’s principle.',
        answer:
          'For steady incompressible frictionless flow, pressure energy plus kinetic energy plus potential energy per unit volume stays constant along a streamline.',
        difficulty: 'medium',
      },
      {
        question: 'Why is soil compaction important before construction?',
        answer:
          'Compaction removes air voids, increases density and bearing capacity, and reduces settlement and permeability.',
        difficulty: 'easy',
      },
    ],
  },
];

function buildGenericViva(
  topic: string,
  index: number,
): { question: string; answer: string; difficulty: 'easy' | 'medium' | 'hard' } {
  const templates = [
    {
      question: `Define ${topic} and explain its importance in engineering.`,
      answer: `State a precise definition of ${topic}, the governing principle or law, and one practical application or design consideration.`,
      difficulty: 'easy' as const,
    },
    {
      question: `What are the key assumptions or limitations when applying ${topic}?`,
      answer: `List the idealised assumptions, explain when they fail, and describe the safety factor or correction used in practice.`,
      difficulty: 'medium' as const,
    },
    {
      question: `How would you verify or measure results related to ${topic} in a laboratory?`,
      answer: `Describe the apparatus, measurement procedure, sources of error and how you would compare results with theory.`,
      difficulty: 'medium' as const,
    },
    {
      question: `Give a real-world application of ${topic} and one precaution.`,
      answer: `Link the concept to a practical system, mention the relevant standard or design constraint, and note a key safety precaution.`,
      difficulty: 'hard' as const,
    },
  ];
  const template = templates[index % templates.length];
  return {
    question: index >= templates.length ? `${template.question} (${topic})` : template.question,
    answer: template.answer,
    difficulty: template.difficulty,
  };
}

export function generateLabReport(input: Record<string, unknown>): LabReport {
  const experiment = normalizeText(input?.experiment ?? input?.title);
  if (!experiment) {
    throw new Error('Experiment is required');
  }
  const branch = normalizeEngineeringBranch(input.branch);
  const requestedTemplateId = normalizeText(input.templateId).toLowerCase();
  let template: LabTemplate | undefined;
  if (requestedTemplateId && requestedTemplateId !== 'auto') {
    template = LAB_TEMPLATES.find((entry) => entry.id === requestedTemplateId);
    if (!template) {
      throw new Error(`Unknown lab template: ${requestedTemplateId}`);
    }
  } else {
    template = LAB_TEMPLATES.find((entry) => entry.pattern.test(experiment));
  }
  const base = template
    ? template.build(experiment, branch)
    : {
        aim: `To study and verify ${experiment} and record observations systematically.`,
        apparatus: [
          'Laboratory setup for the experiment',
          'Measuring instruments',
          'Recording sheets and calculator',
        ],
        theory: `${experiment} is studied using the governing principle of the subject. State the relevant law, formula and assumptions before analysing the observations.`,
        procedure: [
          `Arrange the apparatus required for ${experiment} and check initial zero/calibration.`,
          'Record the initial readings and set the independent variable to defined values.',
          'Measure the corresponding dependent variable for at least five readings and repeat if needed.',
          'Tabulate the observations, perform calculations with correct units and estimate errors.',
          'Compare the experimental result with the theoretical/standard value and write conclusions.',
        ],
        observations: [
          'Observation table: S.No. | Independent variable | Dependent variable | Calculated result | Unit',
        ],
        calculations: [
          'Show one sample calculation with formula, substitution and units.',
          'Compute percentage error where a standard value is known.',
        ],
        result: `The experiment on ${experiment} was completed and the measured result is ___ (with unit).`,
        conclusion: `The observations support the underlying principle of ${experiment} within experimental error.`,
        precautions: [
          'Follow laboratory safety instructions and handle apparatus carefully.',
          'Record readings without parallax or zero error.',
          'Repeat measurements to improve reliability.',
        ],
      };

  const provided = (key: string, fallback: string): string => {
    const value = normalizeText(input[key]);
    return value || fallback;
  };
  const providedList = (key: string, fallback: string[]): string[] => {
    const list = toStringList(input[key]);
    return list.length > 0 ? list : fallback;
  };
  const apparatus = providedList('apparatus', base.apparatus);
  const procedure = providedList('procedure', base.procedure);
  const observations = providedList('observations', base.observations);
  const calculations = providedList('calculations', base.calculations);
  const precautions = providedList('precautions', base.precautions);

  const explicitFields = ['aim', 'theory', 'result', 'conclusion'].filter(
    (key) => normalizeText(input[key]).length > 0,
  );
  const customLists = [
    'apparatus',
    'procedure',
    'observations',
    'calculations',
    'precautions',
  ].filter((key) => toStringList(input[key]).length > 0);
  let generatedBy: LabReport['generatedBy'] = 'mixed';
  if (explicitFields.length + customLists.length === 0) {
    generatedBy = 'template';
  } else if (explicitFields.length === 4 && customLists.length === 5) {
    generatedBy = 'input';
  }

  const vivaCount = clamp(Math.floor(toFiniteNumber(input.vivaCount, 6)), 3, 12);
  const viva = generateVivaQuestions({ topic: experiment, branch, count: vivaCount });

  return {
    title: experiment,
    branch,
    aim: provided('aim', base.aim),
    apparatus,
    theory: provided('theory', base.theory),
    procedure,
    observations,
    calculations,
    result: provided('result', base.result),
    conclusion: provided('conclusion', base.conclusion),
    precautions,
    vivaQuestions: viva.questions.map((item) => ({ question: item.question, answer: item.answer })),
    generatedBy,
    templateId: template?.id ?? 'generic',
  };
}

export interface VivaQuestion {
  id: string;
  question: string;
  answer: string;
  difficulty: 'easy' | 'medium' | 'hard';
  topic: string;
}

export function generateVivaQuestions(input: Record<string, unknown>): {
  topic: string;
  subject: string;
  branch: string;
  questions: VivaQuestion[];
  tips: string[];
} {
  const topic = normalizeText(input?.topic ?? input?.subject);
  if (!topic) {
    throw new Error('Topic or subject is required');
  }
  const subject = normalizeText(input.subject) || topic;
  const branch = normalizeEngineeringBranch(input.branch);
  const count = clamp(Math.floor(toFiniteNumber(input.count, 6)), 1, 20);
  const difficultyRaw = normalizeText(input.difficulty).toLowerCase();
  const difficulty =
    difficultyRaw === 'easy' || difficultyRaw === 'medium' || difficultyRaw === 'hard'
      ? difficultyRaw
      : undefined;
  const haystack = `${topic} ${subject} ${branch}`.toLowerCase();

  const scored = VIVA_BANK.map((entry) => ({
    entry,
    score: entry.keywords.reduce((sum, keyword) => (haystack.includes(keyword) ? sum + 1 : sum), 0),
  })).sort((a, b) => b.score - a.score);

  const matched = scored.filter((item) => item.score > 0);
  let pool: Array<{
    question: string;
    answer: string;
    difficulty: 'easy' | 'medium' | 'hard';
    source: string;
  }> = matched.flatMap((item) =>
    item.entry.questions.map((question) => ({ ...question, source: item.entry.label })),
  );
  if (difficulty) {
    const filtered = pool.filter((question) => question.difficulty === difficulty);
    if (filtered.length > 0) pool = filtered;
  }
  const selected = seededShuffle(pool, `${topic}|${subject}|${branch}|${difficulty ?? 'any'}`);
  const questions: VivaQuestion[] = [];
  const used = new Set<string>();
  for (const item of selected) {
    if (questions.length >= count) break;
    if (used.has(item.question)) continue;
    used.add(item.question);
    questions.push({
      id: `viva-${questions.length + 1}`,
      question: item.question,
      answer: item.answer,
      difficulty: item.difficulty,
      topic,
    });
  }
  let genericIndex = 0;
  while (questions.length < count) {
    const generic = buildGenericViva(topic, genericIndex);
    genericIndex += 1;
    questions.push({
      id: `viva-${questions.length + 1}`,
      ...generic,
      topic,
    });
  }

  return {
    topic,
    subject,
    branch,
    questions,
    tips: [
      'Answer in three parts: definition/principle, working or derivation, then application or example.',
      'If unsure, state the assumption you are making and reason from first principles.',
      'Mention units, boundary conditions and one real engineering example when relevant.',
    ],
  };
}

export interface StemSolveInput {
  problem?: unknown;
  subject?: unknown;
  variables?: Record<string, unknown>;
}

export interface StemStep {
  title: string;
  expression?: string;
  explanation: string;
}

export interface StemSolution {
  subject: string;
  problem: string;
  steps: StemStep[];
  answer: string;
  answerNumeric?: number;
  unit?: string;
  method: 'deterministic' | 'llm' | 'fallback';
  notes?: string[];
}

function makeSolution(
  subject: string,
  problem: string,
  steps: StemStep[],
  answer: string,
  extra: Partial<StemSolution> = {},
): StemSolution {
  return {
    subject,
    problem,
    steps,
    answer,
    method: 'deterministic',
    ...extra,
  };
}

function solveAlgebra(problem: string, variables?: Record<string, unknown>): StemSolution | null {
  const clean = problem.replace(/^(solve|find|simplify)\s*:?\s*/i, '').trim();
  if (clean.includes('=')) {
    const parts = clean.split('=');
    if (parts.length !== 2) return null;
    const variableMatch = clean.match(/[a-zA-Z]/);
    const variable = variableMatch ? variableMatch[0].toLowerCase() : 'x';
    const left = parsePolynomial(parts[0], variable);
    const right = parsePolynomial(parts[1], variable);
    if (!left || !right) return null;
    const poly = polySub(left, right);
    const degree = poly.length - 1;
    if (degree === 0) {
      const identity = Math.abs(poly[0]) < 1e-12;
      return makeSolution(
        'algebra',
        problem,
        [
          {
            title: 'Simplify both sides',
            expression: `${parts[0]} = ${parts[1]}`,
            explanation: 'Move all terms to one side.',
          },
          {
            title: 'Check constant equation',
            expression: formatStudentNumber(poly[0]),
            explanation: identity ? 'Both sides are identical.' : 'The equation has no solution.',
          },
        ],
        identity ? 'Infinitely many solutions' : 'No solution',
        { notes: ['Equation reduces to a constant statement.'] },
      );
    }
    if (degree === 1) {
      const c = poly[0];
      const b = poly[1];
      const root = -c / b;
      return makeSolution(
        'algebra',
        problem,
        [
          {
            title: 'Write in standard form',
            expression: `${polynomialToString(poly, variable)} = 0`,
            explanation: 'Bring all terms to the left-hand side.',
          },
          {
            title: 'Isolate the variable term',
            expression: `${formatStudentNumber(b)}${variable} = ${formatStudentNumber(-c)}`,
            explanation: 'Move the constant term to the right.',
          },
          {
            title: 'Divide by the coefficient',
            expression: `${variable} = ${formatStudentNumber(-c)} / ${formatStudentNumber(b)}`,
            explanation: 'Divide both sides by the coefficient of the variable.',
          },
        ],
        `${variable} = ${formatStudentNumber(root)}`,
        { answerNumeric: root, unit: '' },
      );
    }
    if (degree === 2) {
      const c = poly[0];
      const b = poly[1];
      const a = poly[2];
      const discriminant = b * b - 4 * a * c;
      const steps: StemStep[] = [
        {
          title: 'Write in standard form',
          expression: `${polynomialToString(poly, variable)} = 0`,
          explanation: 'Identify a, b and c for the quadratic formula.',
        },
        {
          title: 'Identify coefficients',
          expression: `a = ${formatStudentNumber(a)}, b = ${formatStudentNumber(b)}, c = ${formatStudentNumber(c)}`,
          explanation: 'Compare with a·x² + b·x + c = 0.',
        },
        {
          title: 'Compute discriminant',
          expression: `D = b² - 4ac = ${formatStudentNumber(discriminant)}`,
          explanation: 'The sign of D determines the nature of roots.',
        },
      ];
      if (discriminant < 0) {
        const real = -b / (2 * a);
        const imag = Math.sqrt(-discriminant) / (2 * a);
        return makeSolution(
          'algebra',
          problem,
          steps,
          `${variable} = ${formatStudentNumber(real)} ± ${formatStudentNumber(imag)}i`,
          { notes: ['Discriminant is negative, so roots are complex conjugates.'] },
        );
      }
      const sqrtD = Math.sqrt(discriminant);
      const r1 = (-b + sqrtD) / (2 * a);
      const r2 = (-b - sqrtD) / (2 * a);
      steps.push({
        title: 'Apply quadratic formula',
        expression: `${variable} = (-b ± √D) / (2a) = (${formatStudentNumber(-b)} ± ${formatStudentNumber(sqrtD)}) / ${formatStudentNumber(2 * a)}`,
        explanation: 'Substitute coefficients into the formula.',
      });
      const answer =
        Math.abs(r1 - r2) < 1e-12
          ? `${variable} = ${formatStudentNumber(r1)} (repeated root)`
          : `${variable} = ${formatStudentNumber(r1)} or ${variable} = ${formatStudentNumber(r2)}`;
      return makeSolution('algebra', problem, steps, answer, {
        answerNumeric: r1,
        notes: [`Roots: ${formatStudentNumber(r1)}, ${formatStudentNumber(r2)}`],
      });
    }
    return null;
  }

  // Evaluate or simplify an expression, optionally with x=value in text or variables.
  const evalMatch = clean.match(/^(.*?)(?:,|for|at)\s*([a-zA-Z])\s*=\s*(-?\d+(?:\.\d+)?)$/i);
  if (evalMatch) {
    const expression = evalMatch[1].trim();
    const vars: Record<string, number> = { [evalMatch[2].toLowerCase()]: Number(evalMatch[3]) };
    for (const [key, value] of Object.entries(variables ?? {})) {
      const num = Number(value);
      if (Number.isFinite(num)) vars[key.toLowerCase()] = num;
    }
    try {
      const value = evaluateExpression(expression, { variables: vars });
      return makeSolution(
        'algebra',
        problem,
        [
          {
            title: 'Substitute given values',
            expression: expression,
            explanation: `Substitute ${evalMatch[2]} = ${evalMatch[3]}.`,
          },
          {
            title: 'Evaluate',
            expression: formatStudentNumber(value),
            explanation: 'Simplify using order of operations.',
          },
        ],
        formatStudentNumber(value),
        { answerNumeric: value },
      );
    } catch {
      // fall through
    }
  }

  if (Object.keys(variables ?? {}).length > 0) {
    try {
      const vars: Record<string, number> = {};
      for (const [key, value] of Object.entries(variables ?? {})) {
        const num = Number(value);
        if (Number.isFinite(num)) vars[key.toLowerCase()] = num;
      }
      const value = evaluateExpression(clean, { variables: vars });
      return makeSolution(
        'algebra',
        problem,
        [
          {
            title: 'Substitute values',
            expression: clean,
            explanation: 'Substitute the given variables into the expression.',
          },
          {
            title: 'Evaluate',
            expression: formatStudentNumber(value),
            explanation: 'Apply arithmetic operations.',
          },
        ],
        formatStudentNumber(value),
        { answerNumeric: value },
      );
    } catch {
      // fall through
    }
  }

  const variableMatch = clean.match(/[a-zA-Z]/);
  const variable = variableMatch ? variableMatch[0].toLowerCase() : 'x';
  const poly = parsePolynomial(clean, variable);
  if (poly) {
    return makeSolution(
      'algebra',
      problem,
      [
        {
          title: 'Collect like terms',
          expression: polynomialToString(poly, variable),
          explanation: 'Combine terms with the same power of the variable.',
        },
      ],
      polynomialToString(poly, variable),
    );
  }
  try {
    const value = evaluateExpression(clean);
    return makeSolution(
      'algebra',
      problem,
      [
        {
          title: 'Evaluate expression',
          expression: clean,
          explanation: 'Apply order of operations.',
        },
      ],
      formatStudentNumber(value),
      { answerNumeric: value },
    );
  } catch {
    return null;
  }
}

function extractCalculusExpression(
  problem: string,
): { expression: string; kind: 'derivative' | 'integral' } | null {
  const isIntegral = /integrat|antiderivative|∫/i.test(problem);
  let expression = problem;
  if (isIntegral) {
    expression = expression
      .replace(
        /^\s*(?:find|evaluate|compute|calculate)?\s*(?:the\s+)?(?:indefinite\s+)?(?:integral|integrate|antiderivative)(?:\s+of)?\s*:?\s*/i,
        '',
      )
      .replace(/∫/g, '')
      .replace(/\bdx\b/gi, '')
      .replace(/\bwith respect to\s+[a-z]\b/gi, '');
  } else {
    expression = expression
      .replace(
        /^\s*(?:find|evaluate|compute|calculate)?\s*(?:the\s+)?(?:derivative|differentiate)(?:\s+of)?\s*:?\s*/i,
        '',
      )
      .replace(/^\s*d\s*\/\s*d[a-z]\s*/i, '')
      .replace(/\bwith respect to\s+[a-z]\b/gi, '');
  }
  expression = expression.trim();
  // Remove wrapping parentheses around the whole expression.
  while (expression.startsWith('(') && expression.endsWith(')')) {
    expression = expression.slice(1, -1).trim();
  }
  return { expression, kind: isIntegral ? 'integral' : 'derivative' };
}

function solveCalculus(problem: string, variables?: Record<string, unknown>): StemSolution | null {
  const extracted = extractCalculusExpression(problem);
  if (!extracted) return null;
  const variableMatch = extracted.expression.match(/[a-zA-Z]/);
  const variable = variableMatch ? variableMatch[0].toLowerCase() : 'x';
  const poly = parsePolynomial(extracted.expression, variable);
  const atMatch = problem.match(/at\s*([a-zA-Z])\s*=\s*(-?\d+(?:\.\d+)?)/i);
  const pointVariable = atMatch ? atMatch[1].toLowerCase() : variable;
  const pointValue = atMatch ? Number(atMatch[2]) : undefined;

  if (poly) {
    if (extracted.kind === 'derivative') {
      const derivative = polyDerivative(poly);
      const steps: StemStep[] = [
        {
          title: 'Identify the function',
          expression: `f(${variable}) = ${polynomialToString(poly, variable)}`,
          explanation: 'Write the expression in polynomial form.',
        },
        {
          title: 'Apply the power rule',
          expression: `d/d${variable} (a·${variable}^n) = n·a·${variable}^(n-1)`,
          explanation: 'Differentiate each term.',
        },
        {
          title: 'Simplify',
          expression: `f'(${variable}) = ${polynomialToString(derivative, variable)}`,
          explanation: 'Combine the differentiated terms.',
        },
      ];
      let answer = polynomialToString(derivative, variable);
      let answerNumeric: number | undefined;
      if (pointValue !== undefined) {
        try {
          answerNumeric = evaluateExpression(answer, {
            variables: { [pointVariable]: pointValue },
          });
          answer = `${answer}  (at ${pointVariable} = ${pointValue}: ${formatStudentNumber(answerNumeric)})`;
          steps.push({
            title: 'Evaluate at the given point',
            expression: `f'(${pointValue}) = ${formatStudentNumber(answerNumeric)}`,
            explanation: 'Substitute the point into the derivative.',
          });
        } catch {
          // ignore
        }
      }
      return makeSolution('calculus', problem, steps, answer, {
        answerNumeric,
        notes: ['+ C not applicable for derivatives.'],
      });
    }
    const integral = polyIntegral(poly);
    const steps: StemStep[] = [
      {
        title: 'Identify the integrand',
        expression: `f(${variable}) = ${polynomialToString(poly, variable)}`,
        explanation: 'Write the expression in polynomial form.',
      },
      {
        title: 'Apply the power rule for integration',
        expression: `∫ a·${variable}^n d${variable} = a·${variable}^(n+1)/(n+1) + C`,
        explanation: 'Integrate each term.',
      },
      {
        title: 'Simplify',
        expression: `∫ f(${variable}) d${variable} = ${polynomialToString(integral, variable)} + C`,
        explanation: 'Add the constant of integration.',
      },
    ];
    let answer = `${polynomialToString(integral, variable)} + C`;
    let answerNumeric: number | undefined;
    if (pointValue !== undefined) {
      try {
        answerNumeric = evaluateExpression(polynomialToString(integral, variable), {
          variables: { [pointVariable]: pointValue },
        });
        answer = `${answer}  (value at ${pointVariable} = ${pointValue}: ${formatStudentNumber(answerNumeric)} + C)`;
      } catch {
        // ignore
      }
    }
    return makeSolution('calculus', problem, steps, answer, { answerNumeric });
  }

  // Basic single-function forms: sin(x), cos(x), exp(x)/e^x, ln(x)
  const norm = extracted.expression.replace(/\s+/g, '').toLowerCase();
  const simpleDerivatives: Record<string, string> = {
    'sin(x)': 'cos(x)',
    'cos(x)': '-sin(x)',
    'e^x': 'e^x',
    'exp(x)': 'exp(x)',
    'ln(x)': '1/x',
    'log(x)': '1/(x*ln(10))',
  };
  const simpleIntegrals: Record<string, string> = {
    'sin(x)': '-cos(x) + C',
    'cos(x)': 'sin(x) + C',
    'e^x': 'e^x + C',
    'exp(x)': 'exp(x) + C',
  };
  if (extracted.kind === 'derivative' && simpleDerivatives[norm]) {
    return makeSolution(
      'calculus',
      problem,
      [
        {
          title: 'Identify the standard form',
          expression: norm,
          explanation: 'Recognise a standard derivative.',
        },
        {
          title: 'Differentiate',
          expression: simpleDerivatives[norm],
          explanation: 'Use the standard derivative table.',
        },
      ],
      simpleDerivatives[norm],
    );
  }
  if (extracted.kind === 'integral' && simpleIntegrals[norm]) {
    return makeSolution(
      'calculus',
      problem,
      [
        {
          title: 'Identify the standard form',
          expression: norm,
          explanation: 'Recognise a standard integral.',
        },
        {
          title: 'Integrate',
          expression: simpleIntegrals[norm],
          explanation: 'Use the standard integral table.',
        },
      ],
      simpleIntegrals[norm],
    );
  }
  void variables;
  return null;
}

function parseVariablesRecord(variables?: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(variables ?? {})) {
    const num = toFiniteNumber(value, NaN);
    if (Number.isFinite(num)) out[key.toLowerCase()] = num;
  }
  return out;
}

function extractPhysicsQuantities(
  problem: string,
  variables?: Record<string, unknown>,
): Record<string, number> {
  const q = parseVariablesRecord(variables);
  const aliasMap: Record<string, string> = {
    u: 'initial_velocity',
    v: 'velocity',
    a: 'acceleration',
    t: 'time',
    s: 'distance',
    d: 'distance',
    distance: 'distance',
    m: 'mass',
    mass: 'mass',
    f: 'force',
    force: 'force',
    w: 'work',
    work: 'work',
    power: 'power',
    voltage: 'voltage',
    current: 'current',
    resistance: 'resistance',
    g: 'gravity',
    h: 'height',
    height: 'height',
    frequency: 'frequency',
    wavelength: 'wavelength',
    lambda: 'wavelength',
    density: 'density',
    rho: 'density',
    pressure: 'pressure',
    area: 'area',
    period: 'period',
  };
  for (const [key, value] of Object.entries(q)) {
    const canonical = aliasMap[key];
    if (canonical && q[canonical] === undefined) {
      q[canonical] = value;
    }
  }
  // Explicit key=value pairs in the problem text.
  const pairRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(problem)) !== null) {
    const key = match[1].toLowerCase();
    const value = Number(match[2]);
    const canonical = aliasMap[key] ?? key;
    if (q[canonical] === undefined) q[canonical] = value;
    if (q[key] === undefined) q[key] = value;
  }
  // Value + unit pairs in the problem text.
  const unitRegex =
    /(-?\d+(?:\.\d+)?)\s*(m\/s\^?2|m\/s²|m\/s|km\/h|kg\/m\^?3|kg\/m³|n\/m\^?2|pa|kpa|n|kg|g\b|cm|mm|km|m\b|s\b|min\b|h\b|j\b|kj\b|w\b|kw\b|v\b|a\b|ohm|Ω|hz|ml\b|l\b)/gi;
  const unitToQuantity: Record<string, { key: string; factor: number }> = {
    'm/s^2': { key: 'acceleration', factor: 1 },
    'm/s²': { key: 'acceleration', factor: 1 },
    'm/s': { key: 'velocity', factor: 1 },
    'km/h': { key: 'velocity', factor: 1 / 3.6 },
    'kg/m^3': { key: 'density', factor: 1 },
    'kg/m³': { key: 'density', factor: 1 },
    'n/m^2': { key: 'pressure', factor: 1 },
    pa: { key: 'pressure', factor: 1 },
    kpa: { key: 'pressure', factor: 1000 },
    n: { key: 'force', factor: 1 },
    kg: { key: 'mass', factor: 1 },
    g: { key: 'mass', factor: 0.001 },
    km: { key: 'distance', factor: 1000 },
    cm: { key: 'distance', factor: 0.01 },
    mm: { key: 'distance', factor: 0.001 },
    m: { key: 'distance', factor: 1 },
    s: { key: 'time', factor: 1 },
    min: { key: 'time', factor: 60 },
    h: { key: 'time', factor: 3600 },
    j: { key: 'energy', factor: 1 },
    kj: { key: 'energy', factor: 1000 },
    w: { key: 'power', factor: 1 },
    kw: { key: 'power', factor: 1000 },
    v: { key: 'voltage', factor: 1 },
    a: { key: 'current', factor: 1 },
    ohm: { key: 'resistance', factor: 1 },
    Ω: { key: 'resistance', factor: 1 },
    hz: { key: 'frequency', factor: 1 },
    ml: { key: 'volume', factor: 0.001 },
    l: { key: 'volume', factor: 1 },
  };
  while ((match = unitRegex.exec(problem)) !== null) {
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();
    const mapped = unitToQuantity[unit];
    if (!mapped) continue;
    const before = problem.slice(Math.max(0, match.index - 12), match.index);
    if (/[a-zA-Z_]\s*=\s*$/.test(before)) continue;
    if (q[mapped.key] === undefined) {
      q[mapped.key] = value * mapped.factor;
    }
  }
  return q;
}

type PhysicsWanted =
  | 'force'
  | 'acceleration'
  | 'mass'
  | 'velocity'
  | 'distance'
  | 'energy'
  | 'power'
  | 'voltage'
  | 'current'
  | 'resistance'
  | 'density'
  | 'pressure'
  | 'frequency'
  | 'wavelength'
  | 'period'
  | 'work'
  | 'momentum';

function detectWanted(problem: string): PhysicsWanted | undefined {
  const lower = problem.toLowerCase();
  const map: Array<[PhysicsWanted, RegExp]> = [
    ['resistance', /\bresistance\b/],
    ['voltage', /\b(voltage|potential difference)\b/],
    ['current', /\bcurrent\b/],
    ['density', /\bdensity\b/],
    ['pressure', /\bpressure\b/],
    ['frequency', /\bfrequency\b/],
    ['wavelength', /\bwavelength\b/],
    ['period', /\b(period|time period)\b/],
    ['momentum', /\bmomentum\b/],
    ['power', /\bpower\b/],
    ['work', /\bwork\b/],
    ['energy', /\b(energy|kinetic|potential)\b/],
    ['force', /\b(force|weight)\b/],
    ['acceleration', /\bacceleration\b/],
    ['mass', /\bmass\b/],
    ['distance', /\b(distance|displacement|height)\b/],
    ['velocity', /\b(velocity|speed)\b/],
  ];
  const askSegment = lower.match(
    /(?:find|calculate|determine|compute|what\s+is|what\s+are)\s+(?:the\s+)?([a-z ]+)/,
  );
  if (askSegment) {
    for (const [wanted, pattern] of map) {
      if (pattern.test(askSegment[1])) return wanted;
    }
  }
  for (const [wanted, pattern] of map) {
    if (pattern.test(lower)) return wanted;
  }
  return undefined;
}

interface PhysicsFormula {
  label: string;
  result: PhysicsWanted;
  formula: string;
  needs: string[];
  compute: (q: Record<string, number>) => number;
  unit: string;
  when?: (problem: string, q: Record<string, number>) => boolean;
  substitution: (q: Record<string, number>) => string;
}

const PHYSICS_FORMULAS: PhysicsFormula[] = [
  {
    label: 'Force from Newton’s second law',
    result: 'force',
    formula: 'F = m × a',
    needs: ['mass', 'acceleration'],
    compute: (q) => q.mass * q.acceleration,
    unit: 'N',
    substitution: (q) =>
      `F = ${formatStudentNumber(q.mass)} × ${formatStudentNumber(q.acceleration)}`,
  },
  {
    label: 'Acceleration from force',
    result: 'acceleration',
    formula: 'a = F / m',
    needs: ['force', 'mass'],
    compute: (q) => q.force / q.mass,
    unit: 'm/s²',
    substitution: (q) => `a = ${formatStudentNumber(q.force)} / ${formatStudentNumber(q.mass)}`,
  },
  {
    label: 'Mass from force and acceleration',
    result: 'mass',
    formula: 'm = F / a',
    needs: ['force', 'acceleration'],
    compute: (q) => q.force / q.acceleration,
    unit: 'kg',
    substitution: (q) =>
      `m = ${formatStudentNumber(q.force)} / ${formatStudentNumber(q.acceleration)}`,
  },
  {
    label: 'Weight',
    result: 'force',
    formula: 'W = m × g',
    needs: ['mass'],
    compute: (q) => q.mass * (q.gravity ?? 9.8),
    unit: 'N',
    when: (problem) => /weight/i.test(problem),
    substitution: (q) =>
      `W = ${formatStudentNumber(q.mass)} × ${formatStudentNumber(q.gravity ?? 9.8)}`,
  },
  {
    label: 'Final velocity (kinematics)',
    result: 'velocity',
    formula: 'v = u + a × t',
    needs: ['initial_velocity', 'acceleration', 'time'],
    compute: (q) => q.initial_velocity + q.acceleration * q.time,
    unit: 'm/s',
    substitution: (q) =>
      `v = ${formatStudentNumber(q.initial_velocity)} + ${formatStudentNumber(q.acceleration)} × ${formatStudentNumber(q.time)}`,
  },
  {
    label: 'Displacement (kinematics)',
    result: 'distance',
    formula: 's = u × t + ½ × a × t²',
    needs: ['initial_velocity', 'acceleration', 'time'],
    compute: (q) => q.initial_velocity * q.time + 0.5 * q.acceleration * q.time * q.time,
    unit: 'm',
    substitution: (q) =>
      `s = ${formatStudentNumber(q.initial_velocity)} × ${formatStudentNumber(q.time)} + 0.5 × ${formatStudentNumber(q.acceleration)} × ${formatStudentNumber(q.time)}²`,
  },
  {
    label: 'Final velocity from displacement',
    result: 'velocity',
    formula: 'v = √(u² + 2as)',
    needs: ['initial_velocity', 'acceleration', 'distance'],
    compute: (q) =>
      Math.sqrt(Math.max(0, q.initial_velocity ** 2 + 2 * q.acceleration * q.distance)),
    unit: 'm/s',
    substitution: (q) =>
      `v = √(${formatStudentNumber(q.initial_velocity)}² + 2 × ${formatStudentNumber(q.acceleration)} × ${formatStudentNumber(q.distance)})`,
  },
  {
    label: 'Acceleration from velocity change',
    result: 'acceleration',
    formula: 'a = (v - u) / t',
    needs: ['velocity', 'initial_velocity', 'time'],
    compute: (q) => (q.velocity - q.initial_velocity) / q.time,
    unit: 'm/s²',
    substitution: (q) =>
      `a = (${formatStudentNumber(q.velocity)} - ${formatStudentNumber(q.initial_velocity)}) / ${formatStudentNumber(q.time)}`,
  },
  {
    label: 'Kinetic energy',
    result: 'energy',
    formula: 'KE = ½ × m × v²',
    needs: ['mass', 'velocity'],
    compute: (q) => 0.5 * q.mass * q.velocity ** 2,
    unit: 'J',
    when: (problem) => /kinetic|\bKE\b/i.test(problem) || !/potential|\bPE\b|height/i.test(problem),
    substitution: (q) =>
      `KE = 0.5 × ${formatStudentNumber(q.mass)} × ${formatStudentNumber(q.velocity)}²`,
  },
  {
    label: 'Potential energy',
    result: 'energy',
    formula: 'PE = m × g × h',
    needs: ['mass', 'height'],
    compute: (q) => q.mass * (q.gravity ?? 9.8) * q.height,
    unit: 'J',
    when: (problem) => /potential|\bPE\b|height/i.test(problem),
    substitution: (q) =>
      `PE = ${formatStudentNumber(q.mass)} × ${formatStudentNumber(q.gravity ?? 9.8)} × ${formatStudentNumber(q.height)}`,
  },
  {
    label: 'Work done',
    result: 'work',
    formula: 'W = F × d',
    needs: ['force', 'distance'],
    compute: (q) => q.force * q.distance,
    unit: 'J',
    substitution: (q) => `W = ${formatStudentNumber(q.force)} × ${formatStudentNumber(q.distance)}`,
  },
  {
    label: 'Electric power from voltage and current',
    result: 'power',
    formula: 'P = V × I',
    needs: ['voltage', 'current'],
    compute: (q) => q.voltage * q.current,
    unit: 'W',
    substitution: (q) =>
      `P = ${formatStudentNumber(q.voltage)} × ${formatStudentNumber(q.current)}`,
  },
  {
    label: 'Electric power from current and resistance',
    result: 'power',
    formula: 'P = I² × R',
    needs: ['current', 'resistance'],
    compute: (q) => q.current ** 2 * q.resistance,
    unit: 'W',
    substitution: (q) =>
      `P = ${formatStudentNumber(q.current)}² × ${formatStudentNumber(q.resistance)}`,
  },
  {
    label: 'Mechanical power',
    result: 'power',
    formula: 'P = W / t',
    needs: ['work', 'time'],
    compute: (q) => q.work / q.time,
    unit: 'W',
    substitution: (q) => `P = ${formatStudentNumber(q.work)} / ${formatStudentNumber(q.time)}`,
  },
  {
    label: 'Ohm’s law (voltage)',
    result: 'voltage',
    formula: 'V = I × R',
    needs: ['current', 'resistance'],
    compute: (q) => q.current * q.resistance,
    unit: 'V',
    substitution: (q) =>
      `V = ${formatStudentNumber(q.current)} × ${formatStudentNumber(q.resistance)}`,
  },
  {
    label: 'Ohm’s law (current)',
    result: 'current',
    formula: 'I = V / R',
    needs: ['voltage', 'resistance'],
    compute: (q) => q.voltage / q.resistance,
    unit: 'A',
    substitution: (q) =>
      `I = ${formatStudentNumber(q.voltage)} / ${formatStudentNumber(q.resistance)}`,
  },
  {
    label: 'Ohm’s law (resistance)',
    result: 'resistance',
    formula: 'R = V / I',
    needs: ['voltage', 'current'],
    compute: (q) => q.voltage / q.current,
    unit: 'Ω',
    substitution: (q) =>
      `R = ${formatStudentNumber(q.voltage)} / ${formatStudentNumber(q.current)}`,
  },
  {
    label: 'Density',
    result: 'density',
    formula: 'ρ = m / V',
    needs: ['mass', 'volume'],
    compute: (q) => q.mass / (q.volume / 1000),
    unit: 'kg/m³',
    substitution: (q) =>
      `ρ = ${formatStudentNumber(q.mass)} / (${formatStudentNumber(q.volume)} L × 10⁻³ m³/L)`,
  },
  {
    label: 'Pressure',
    result: 'pressure',
    formula: 'P = F / A',
    needs: ['force', 'area'],
    compute: (q) => q.force / q.area,
    unit: 'Pa',
    substitution: (q) => `P = ${formatStudentNumber(q.force)} / ${formatStudentNumber(q.area)}`,
  },
  {
    label: 'Wave speed',
    result: 'velocity',
    formula: 'v = f × λ',
    needs: ['frequency', 'wavelength'],
    compute: (q) => q.frequency * q.wavelength,
    unit: 'm/s',
    substitution: (q) =>
      `v = ${formatStudentNumber(q.frequency)} × ${formatStudentNumber(q.wavelength)}`,
  },
  {
    label: 'Frequency from wave speed',
    result: 'frequency',
    formula: 'f = v / λ',
    needs: ['velocity', 'wavelength'],
    compute: (q) => q.velocity / q.wavelength,
    unit: 'Hz',
    substitution: (q) =>
      `f = ${formatStudentNumber(q.velocity)} / ${formatStudentNumber(q.wavelength)}`,
  },
  {
    label: 'Wavelength',
    result: 'wavelength',
    formula: 'λ = v / f',
    needs: ['velocity', 'frequency'],
    compute: (q) => q.velocity / q.frequency,
    unit: 'm',
    substitution: (q) =>
      `λ = ${formatStudentNumber(q.velocity)} / ${formatStudentNumber(q.frequency)}`,
  },
  {
    label: 'Time period from frequency',
    result: 'period',
    formula: 'T = 1 / f',
    needs: ['frequency'],
    compute: (q) => 1 / q.frequency,
    unit: 's',
    substitution: (q) => `T = 1 / ${formatStudentNumber(q.frequency)}`,
  },
  {
    label: 'Frequency from time period',
    result: 'frequency',
    formula: 'f = 1 / T',
    needs: ['period'],
    compute: (q) => 1 / q.period,
    unit: 'Hz',
    substitution: (q) => `f = 1 / ${formatStudentNumber(q.period)}`,
  },
  {
    label: 'Linear momentum',
    result: 'momentum',
    formula: 'p = m × v',
    needs: ['mass', 'velocity'],
    compute: (q) => q.mass * q.velocity,
    unit: 'kg·m/s',
    when: (problem) => /momentum/i.test(problem),
    substitution: (q) => `p = ${formatStudentNumber(q.mass)} × ${formatStudentNumber(q.velocity)}`,
  },
];

function solvePhysics(problem: string, variables?: Record<string, unknown>): StemSolution | null {
  const q = extractPhysicsQuantities(problem, variables);
  const wanted = detectWanted(problem);
  const candidates = PHYSICS_FORMULAS.filter(
    (formula) =>
      formula.needs.every((name) => q[name] !== undefined && Number.isFinite(q[name])) &&
      (!formula.when || formula.when(problem, q)),
  );
  if (candidates.length === 0) return null;
  const chosen =
    (wanted ? candidates.find((formula) => formula.result === wanted) : undefined) ?? candidates[0];
  if (chosen.needs.some((name) => Math.abs(q[name]) < 1e-15 && name !== 'initial_velocity')) {
    return null;
  }
  const value = chosen.compute(q);
  if (!Number.isFinite(value)) return null;
  const steps: StemStep[] = [
    {
      title: chosen.label,
      expression: chosen.formula,
      explanation: `Use ${chosen.formula} with the given quantities.`,
    },
    {
      title: 'Substitute values',
      expression: chosen.substitution(q),
      explanation: `Substitute the known values (SI units).`,
    },
    {
      title: 'Calculate',
      expression: `${formatStudentNumber(value)} ${chosen.unit}`,
      explanation: 'Simplify and attach the correct unit.',
    },
  ];
  return makeSolution('physics', problem, steps, `${formatStudentNumber(value)} ${chosen.unit}`, {
    answerNumeric: roundTo(value, 6),
    unit: chosen.unit,
    notes: [`Assumed g = ${formatStudentNumber(q.gravity ?? 9.8)} m/s² where needed.`],
  });
}

const ATOMIC_MASSES: Record<string, number> = {
  H: 1.008,
  He: 4.0026,
  Li: 6.94,
  Be: 9.0122,
  B: 10.81,
  C: 12.011,
  N: 14.007,
  O: 15.999,
  F: 18.998,
  Ne: 20.18,
  Na: 22.99,
  Mg: 24.305,
  Al: 26.982,
  Si: 28.085,
  P: 30.974,
  S: 32.06,
  Cl: 35.45,
  Ar: 39.948,
  K: 39.098,
  Ca: 40.078,
  Cr: 51.996,
  Mn: 54.938,
  Fe: 55.845,
  Co: 58.933,
  Ni: 58.693,
  Cu: 63.546,
  Zn: 65.38,
  Br: 79.904,
  Ag: 107.868,
  I: 126.904,
  Ba: 137.327,
  Hg: 200.592,
  Pb: 207.2,
};

export function computeMolarMass(formula: string): number | null {
  const cleaned = formula.trim();
  if (!cleaned || !/^[A-Za-z0-9]+$/.test(cleaned)) return null;
  const regex = /([A-Z][a-z]?)(\d*)/g;
  let match: RegExpExecArray | null;
  let consumed = 0;
  let total = 0;
  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index !== consumed) return null;
    consumed = regex.lastIndex;
    const symbol = match[1];
    const count = match[2] ? Number(match[2]) : 1;
    const mass = ATOMIC_MASSES[symbol];
    if (!mass) return null;
    total += mass * count;
  }
  if (consumed !== cleaned.length || total <= 0) return null;
  return roundTo(total, 3);
}

function extractChemistryQuantities(
  problem: string,
  variables?: Record<string, unknown>,
): Record<string, number> {
  const q = parseVariablesRecord(variables);
  const aliasMap: Record<string, string> = {
    m: 'mass',
    mass: 'mass',
    molar_mass: 'molar_mass',
    molarmass: 'molar_mass',
    mm: 'molar_mass',
    n: 'moles',
    moles: 'moles',
    molarity: 'molarity',
    concentration: 'molarity',
    c: 'molarity',
    v: 'volume',
    volume: 'volume',
    p: 'pressure',
    pressure: 'pressure',
    t: 'temperature',
    temperature: 'temperature',
    c1: 'c1',
    v1: 'v1',
    c2: 'c2',
    v2: 'v2',
  };
  for (const [key, value] of Object.entries(q)) {
    const canonical = aliasMap[key];
    if (canonical && q[canonical] === undefined) q[canonical] = value;
  }
  const pairRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(problem)) !== null) {
    const key = match[1].toLowerCase();
    const value = Number(match[2]);
    const canonical = aliasMap[key] ?? key;
    if (q[canonical] === undefined) q[canonical] = value;
  }
  // Numeric value with chemistry units.
  const unitRegex =
    /(-?\d+(?:\.\d+)?)\s*(mol\/l|m|g\/mol|g\b|kg|mg|ml|l\b|atm|kpa|pa|k\b|°c|c\b|j\b|kj)/gi;
  while ((match = unitRegex.exec(problem)) !== null) {
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'g' && q.mass === undefined) q.mass = value;
    else if (unit === 'kg' && q.mass === undefined) q.mass = value * 1000;
    else if (unit === 'mg' && q.mass === undefined) q.mass = value / 1000;
    else if (unit === 'g/mol' && q.molar_mass === undefined) q.molar_mass = value;
    else if (unit === 'ml' && q.volume === undefined) q.volume = value / 1000;
    else if (unit === 'l' && q.volume === undefined) q.volume = value;
    else if ((unit === 'mol/l' || unit === 'm') && q.molarity === undefined) q.molarity = value;
    else if (unit === 'atm' && q.pressure === undefined) q.pressure = value;
    else if (unit === 'kpa' && q.pressure === undefined) q.pressure = value / 101.325;
    else if (unit === 'pa' && q.pressure === undefined) q.pressure = value / 101325;
    else if (unit === 'k' && q.temperature === undefined) q.temperature = value;
    else if ((unit === '°c' || unit === 'c') && q.temperature === undefined)
      q.temperature = value + 273.15;
  }
  return q;
}

function solveChemistry(problem: string, variables?: Record<string, unknown>): StemSolution | null {
  const lower = problem.toLowerCase();
  const q = extractChemistryQuantities(problem, variables);

  const formulaMatch = problem.match(
    /(?:molar|molecular)\s*(?:mass|weight)\s*(?:of)?\s*([A-Za-z][A-Za-z0-9]*)/i,
  );
  if (formulaMatch) {
    const molarMass = computeMolarMass(formulaMatch[1]);
    if (molarMass !== null) {
      const mass = q.mass;
      if (/moles?/i.test(lower) && mass !== undefined) {
        const moles = mass / molarMass;
        return makeSolution(
          'chemistry',
          problem,
          [
            {
              title: 'Compute molar mass',
              expression: `M(${formulaMatch[1]}) = ${formatStudentNumber(molarMass)} g/mol`,
              explanation: 'Sum atomic masses of all atoms in the formula.',
            },
            {
              title: 'Use n = m / M',
              expression: `n = ${formatStudentNumber(mass)} / ${formatStudentNumber(molarMass)}`,
              explanation: 'Divide given mass by molar mass.',
            },
          ],
          `${formatStudentNumber(moles)} mol`,
          { answerNumeric: roundTo(moles, 6), unit: 'mol' },
        );
      }
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Identify formula',
            expression: formulaMatch[1],
            explanation: 'List each element and its count.',
          },
          {
            title: 'Sum atomic masses',
            expression: `M = ${formatStudentNumber(molarMass)} g/mol`,
            explanation: 'Multiply each atomic mass by atom count and add.',
          },
        ],
        `${formatStudentNumber(molarMass)} g/mol`,
        { answerNumeric: molarMass, unit: 'g/mol' },
      );
    }
  }

  if (/dilut|c1|v1/i.test(problem) || (q.c1 !== undefined && q.v1 !== undefined)) {
    const keys: Array<'c1' | 'v1' | 'c2' | 'v2'> = ['c1', 'v1', 'c2', 'v2'];
    const missing = keys.filter((key) => q[key] === undefined);
    if (missing.length === 1 && q.c1 !== undefined && q.v1 !== undefined) {
      const target = missing[0];
      let value: number;
      let expression: string;
      if (target === 'c2') {
        value = (q.c1 * q.v1) / q.v2;
        expression = `C2 = C1 × V1 / V2 = ${formatStudentNumber(q.c1)} × ${formatStudentNumber(q.v1)} / ${formatStudentNumber(q.v2)}`;
      } else if (target === 'v2') {
        value = (q.c1 * q.v1) / q.c2;
        expression = `V2 = C1 × V1 / C2 = ${formatStudentNumber(q.c1)} × ${formatStudentNumber(q.v1)} / ${formatStudentNumber(q.c2)}`;
      } else if (target === 'c1') {
        value = (q.c2 * q.v2) / q.v1;
        expression = `C1 = C2 × V2 / V1 = ${formatStudentNumber(q.c2)} × ${formatStudentNumber(q.v2)} / ${formatStudentNumber(q.v1)}`;
      } else {
        value = (q.c2 * q.v2) / q.c1;
        expression = `V1 = C2 × V2 / C1 = ${formatStudentNumber(q.c2)} × ${formatStudentNumber(q.v2)} / ${formatStudentNumber(q.c1)}`;
      }
      const unit = target === 'c1' || target === 'c2' ? 'M' : 'L';
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Use dilution equation',
            expression: 'C1 × V1 = C2 × V2',
            explanation: 'Moles of solute stay constant on dilution.',
          },
          {
            title: 'Rearrange for the unknown',
            expression,
            explanation: 'Substitute the known values with consistent units.',
          },
        ],
        `${formatStudentNumber(value)} ${unit}`,
        { answerNumeric: roundTo(value, 6), unit },
      );
    }
  }

  if (/\bph\b/i.test(lower) || /h\+|hydrogen ion/i.test(lower)) {
    const conc = q.molarity ?? q.concentration;
    if (conc !== undefined && conc > 0) {
      const isBase = /naoh|koh|oh-|hydroxide/i.test(lower);
      const p = -Math.log10(conc);
      const ph = isBase ? 14 - p : p;
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: isBase ? 'Compute pOH' : 'Compute pH',
            expression: `pOH = -log10(${formatStudentNumber(conc)}) = ${formatStudentNumber(p)}`,
            explanation: 'Use the negative log of hydroxide (or hydrogen) ion concentration.',
          },
          ...(isBase
            ? [
                {
                  title: 'Relate pOH and pH',
                  expression: `pH = 14 - pOH = ${formatStudentNumber(ph)}`,
                  explanation: 'At 25 °C, pH + pOH = 14.',
                },
              ]
            : []),
        ],
        `pH = ${formatStudentNumber(roundTo(ph, 3))}`,
        { answerNumeric: roundTo(ph, 3), unit: '' },
      );
    }
  }

  if (/ideal gas|\bpv\s*=\s*nrt\b|pv=nrt/i.test(lower)) {
    const keys: Array<'pressure' | 'volume' | 'moles' | 'temperature'> = [
      'pressure',
      'volume',
      'moles',
      'temperature',
    ];
    const missing = keys.filter((key) => q[key] === undefined);
    if (missing.length === 1 && keys.filter((key) => q[key] !== undefined).length === 3) {
      const R = 0.0821;
      const target = missing[0];
      let value: number;
      let expression: string;
      if (target === 'pressure') {
        value = (q.moles * R * q.temperature) / q.volume;
        expression = `P = nRT / V = ${formatStudentNumber(q.moles)} × 0.0821 × ${formatStudentNumber(q.temperature)} / ${formatStudentNumber(q.volume)}`;
      } else if (target === 'volume') {
        value = (q.moles * R * q.temperature) / q.pressure;
        expression = `V = nRT / P = ${formatStudentNumber(q.moles)} × 0.0821 × ${formatStudentNumber(q.temperature)} / ${formatStudentNumber(q.pressure)}`;
      } else if (target === 'moles') {
        value = (q.pressure * q.volume) / (R * q.temperature);
        expression = `n = PV / RT = ${formatStudentNumber(q.pressure)} × ${formatStudentNumber(q.volume)} / (0.0821 × ${formatStudentNumber(q.temperature)})`;
      } else {
        value = (q.pressure * q.volume) / (q.moles * R);
        expression = `T = PV / nR = ${formatStudentNumber(q.pressure)} × ${formatStudentNumber(q.volume)} / (${formatStudentNumber(q.moles)} × 0.0821)`;
      }
      const unit =
        target === 'pressure'
          ? 'atm'
          : target === 'volume'
            ? 'L'
            : target === 'moles'
              ? 'mol'
              : 'K';
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Use the ideal gas law',
            expression: 'P × V = n × R × T (R = 0.0821 L·atm/(mol·K))',
            explanation: 'Convert quantities to atm, L, mol and K first.',
          },
          {
            title: 'Rearrange and substitute',
            expression,
            explanation: 'Solve for the missing variable.',
          },
        ],
        `${formatStudentNumber(value)} ${unit}`,
        { answerNumeric: roundTo(value, 6), unit },
      );
    }
  }

  if (
    /\bmolarity\b|\bmolar\b|\bM\b/i.test(problem) ||
    q.molarity !== undefined ||
    q.moles !== undefined
  ) {
    if (q.molarity !== undefined && q.volume !== undefined && /moles?/i.test(lower)) {
      const moles = q.molarity * q.volume;
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Use molarity definition',
            expression: 'M = n / V(L)  =>  n = M × V',
            explanation: 'Volume must be in litres.',
          },
          {
            title: 'Substitute values',
            expression: `n = ${formatStudentNumber(q.molarity)} × ${formatStudentNumber(q.volume)}`,
            explanation: 'Multiply molarity by volume in litres.',
          },
        ],
        `${formatStudentNumber(moles)} mol`,
        { answerNumeric: roundTo(moles, 6), unit: 'mol' },
      );
    }
    if (q.moles !== undefined && q.volume !== undefined) {
      const molarity = q.moles / q.volume;
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Use molarity definition',
            expression: 'M = n / V(L)',
            explanation: 'Divide moles of solute by solution volume in litres.',
          },
          {
            title: 'Substitute values',
            expression: `M = ${formatStudentNumber(q.moles)} / ${formatStudentNumber(q.volume)}`,
            explanation: 'Keep volume in litres.',
          },
        ],
        `${formatStudentNumber(molarity)} M`,
        { answerNumeric: roundTo(molarity, 6), unit: 'M' },
      );
    }
  }

  if (q.mass !== undefined && (q.molar_mass !== undefined || /moles?/i.test(lower))) {
    const molarMass = q.molar_mass;
    if (molarMass && molarMass > 0) {
      const moles = q.mass / molarMass;
      return makeSolution(
        'chemistry',
        problem,
        [
          {
            title: 'Use mole formula',
            expression: 'n = mass / molar mass',
            explanation: 'Moles equal given mass divided by molar mass.',
          },
          {
            title: 'Substitute values',
            expression: `n = ${formatStudentNumber(q.mass)} / ${formatStudentNumber(molarMass)}`,
            explanation: 'Mass must be in grams.',
          },
        ],
        `${formatStudentNumber(moles)} mol`,
        { answerNumeric: roundTo(moles, 6), unit: 'mol' },
      );
    }
  }

  return null;
}

const UNIT_TABLE: Record<string, { dimension: string; factor: number }> = {
  // length -> m
  m: { dimension: 'length', factor: 1 },
  km: { dimension: 'length', factor: 1000 },
  cm: { dimension: 'length', factor: 0.01 },
  mm: { dimension: 'length', factor: 0.001 },
  um: { dimension: 'length', factor: 1e-6 },
  nm: { dimension: 'length', factor: 1e-9 },
  inch: { dimension: 'length', factor: 0.0254 },
  in: { dimension: 'length', factor: 0.0254 },
  ft: { dimension: 'length', factor: 0.3048 },
  foot: { dimension: 'length', factor: 0.3048 },
  feet: { dimension: 'length', factor: 0.3048 },
  yard: { dimension: 'length', factor: 0.9144 },
  mile: { dimension: 'length', factor: 1609.344 },
  // mass -> kg
  kg: { dimension: 'mass', factor: 1 },
  g: { dimension: 'mass', factor: 0.001 },
  mg: { dimension: 'mass', factor: 1e-6 },
  tonne: { dimension: 'mass', factor: 1000 },
  lb: { dimension: 'mass', factor: 0.45359237 },
  oz: { dimension: 'mass', factor: 0.028349523 },
  // time -> s
  s: { dimension: 'time', factor: 1 },
  sec: { dimension: 'time', factor: 1 },
  min: { dimension: 'time', factor: 60 },
  hr: { dimension: 'time', factor: 3600 },
  hour: { dimension: 'time', factor: 3600 },
  day: { dimension: 'time', factor: 86400 },
  // volume -> L
  l: { dimension: 'volume', factor: 1 },
  litre: { dimension: 'volume', factor: 1 },
  liter: { dimension: 'volume', factor: 1 },
  ml: { dimension: 'volume', factor: 0.001 },
  m3: { dimension: 'volume', factor: 1000 },
  cm3: { dimension: 'volume', factor: 0.001 },
  gallon: { dimension: 'volume', factor: 3.785411784 },
  // pressure -> Pa
  pa: { dimension: 'pressure', factor: 1 },
  kpa: { dimension: 'pressure', factor: 1000 },
  atm: { dimension: 'pressure', factor: 101325 },
  bar: { dimension: 'pressure', factor: 100000 },
  mmhg: { dimension: 'pressure', factor: 133.322387 },
  psi: { dimension: 'pressure', factor: 6894.757 },
  // energy -> J
  j: { dimension: 'energy', factor: 1 },
  kj: { dimension: 'energy', factor: 1000 },
  cal: { dimension: 'energy', factor: 4.184 },
  kcal: { dimension: 'energy', factor: 4184 },
  wh: { dimension: 'energy', factor: 3600 },
  kwh: { dimension: 'energy', factor: 3.6e6 },
  ev: { dimension: 'energy', factor: 1.602176634e-19 },
  // speed -> m/s
  'm/s': { dimension: 'speed', factor: 1 },
  'km/h': { dimension: 'speed', factor: 1 / 3.6 },
  kmph: { dimension: 'speed', factor: 1 / 3.6 },
  mph: { dimension: 'speed', factor: 0.44704 },
  // data -> byte
  byte: { dimension: 'data', factor: 1 },
  kb: { dimension: 'data', factor: 1024 },
  mb: { dimension: 'data', factor: 1024 ** 2 },
  gb: { dimension: 'data', factor: 1024 ** 3 },
  tb: { dimension: 'data', factor: 1024 ** 4 },
  bit: { dimension: 'data', factor: 0.125 },
  // angle -> rad
  rad: { dimension: 'angle', factor: 1 },
  deg: { dimension: 'angle', factor: Math.PI / 180 },
  degree: { dimension: 'angle', factor: Math.PI / 180 },
  // area -> m2
  m2: { dimension: 'area', factor: 1 },
  km2: { dimension: 'area', factor: 1e6 },
  cm2: { dimension: 'area', factor: 1e-4 },
  hectare: { dimension: 'area', factor: 10000 },
  acre: { dimension: 'area', factor: 4046.8564224 },
  sqft: { dimension: 'area', factor: 0.09290304 },
  // power -> W
  w: { dimension: 'power', factor: 1 },
  kw: { dimension: 'power', factor: 1000 },
  hp: { dimension: 'power', factor: 745.699872 },
  // force -> N
  n: { dimension: 'force', factor: 1 },
  kn: { dimension: 'force', factor: 1000 },
  kgf: { dimension: 'force', factor: 9.80665 },
  lbf: { dimension: 'force', factor: 4.448221615 },
  // temperature
  c: { dimension: 'temperature', factor: 1 },
  celsius: { dimension: 'temperature', factor: 1 },
  f: { dimension: 'temperature', factor: 1 },
  fahrenheit: { dimension: 'temperature', factor: 1 },
  k: { dimension: 'temperature', factor: 1 },
  kelvin: { dimension: 'temperature', factor: 1 },
};

const UNIT_ALIASES: Record<string, string> = {
  meter: 'm',
  metre: 'm',
  meters: 'm',
  metres: 'm',
  kilometer: 'km',
  kilometre: 'km',
  kilometers: 'km',
  centimetre: 'cm',
  centimeter: 'cm',
  millimetre: 'mm',
  millimeter: 'mm',
  kilogram: 'kg',
  kilograms: 'kg',
  gram: 'g',
  grams: 'g',
  second: 's',
  seconds: 's',
  minutes: 'min',
  hours: 'hr',
  litres: 'l',
  liters: 'l',
  millilitre: 'ml',
  milliliter: 'ml',
  'km/hr': 'km/h',
  kmph: 'kmph',
  kph: 'kmph',
  'm/sec': 'm/s',
  'meters/second': 'm/s',
  '°c': 'c',
  degc: 'c',
  '°f': 'f',
  degf: 'f',
  'sq ft': 'sqft',
  sqft: 'sqft',
  'm^2': 'm2',
  'm²': 'm2',
  'km²': 'km2',
  'cm²': 'cm2',
  'm^3': 'm3',
  'm³': 'm3',
  'cm³': 'cm3',
  kb: 'kb',
  mb: 'mb',
  gb: 'gb',
};

function normalizeUnit(unit: string): string {
  const cleaned = unit
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/\^/g, '');
  return UNIT_ALIASES[cleaned] ?? cleaned;
}

function convertTemperature(value: number, from: string, to: string): number | null {
  const norm = (unit: string): 'c' | 'f' | 'k' | null => {
    if (unit === 'c' || unit === 'celsius') return 'c';
    if (unit === 'f' || unit === 'fahrenheit') return 'f';
    if (unit === 'k' || unit === 'kelvin') return 'k';
    return null;
  };
  const a = norm(from);
  const b = norm(to);
  if (!a || !b) return null;
  if (a === b) return value;
  let celsius: number;
  if (a === 'c') celsius = value;
  else if (a === 'f') celsius = ((value - 32) * 5) / 9;
  else celsius = value - 273.15;
  if (b === 'c') return celsius;
  if (b === 'f') return (celsius * 9) / 5 + 32;
  return celsius + 273.15;
}

function solveUnitConversion(problem: string): StemSolution | null {
  const clean = problem.trim();
  const match = clean.match(
    /^(?:convert\s+)?(-?\d+(?:\.\d+)?)\s*([a-zA-Z°²³^]+(?:\s*\/\s*[a-zA-Z0-9²³^]+)?)\s*(?:to|in|into|=|->|→)\s*([a-zA-Z°²³^]+(?:\s*\/\s*[a-zA-Z0-9²³^]+)?)\s*$/i,
  );
  if (!match) return null;
  const value = Number(match[1]);
  const from = normalizeUnit(match[2]);
  const to = normalizeUnit(match[3]);
  if (!from || !to) return null;

  const fromEntry = UNIT_TABLE[from];
  const toEntry = UNIT_TABLE[to];
  if (!fromEntry || !toEntry) return null;

  if (fromEntry.dimension === 'temperature' || toEntry.dimension === 'temperature') {
    if (fromEntry.dimension !== 'temperature' || toEntry.dimension !== 'temperature') return null;
    const converted = convertTemperature(value, from, to);
    if (converted === null) return null;
    const steps: StemStep[] = [
      {
        title: 'Identify temperature scales',
        expression: `${from} → ${to}`,
        explanation: 'Use the temperature conversion formula, not a simple ratio.',
      },
      {
        title: 'Convert',
        expression: `${formatStudentNumber(value)} ${from} = ${formatStudentNumber(converted)} ${to}`,
        explanation: 'Apply Celsius/Fahrenheit/Kelvin conversion.',
      },
    ];
    return makeSolution(
      'unit_conversion',
      problem,
      steps,
      `${formatStudentNumber(value)} ${from} = ${formatStudentNumber(roundTo(converted, 6))} ${to}`,
      {
        answerNumeric: roundTo(converted, 6),
        unit: to,
      },
    );
  }

  if (fromEntry.dimension !== toEntry.dimension) return null;
  const base = value * fromEntry.factor;
  const converted = base / toEntry.factor;
  const steps: StemStep[] = [
    {
      title: 'Check dimensions',
      expression: `${from} and ${to} are both ${fromEntry.dimension}`,
      explanation: 'Conversion is possible within the same physical quantity.',
    },
    {
      title: 'Convert to base unit',
      expression: `${formatStudentNumber(value)} × ${fromEntry.factor} = ${formatStudentNumber(base)}`,
      explanation: 'Multiply by the factor from the source unit to the base unit.',
    },
    {
      title: 'Convert to target unit',
      expression: `${formatStudentNumber(base)} ÷ ${toEntry.factor} = ${formatStudentNumber(converted)}`,
      explanation: 'Divide by the target unit factor.',
    },
  ];
  return makeSolution(
    'unit_conversion',
    problem,
    steps,
    `${formatStudentNumber(value)} ${from} = ${formatStudentNumber(roundTo(converted, 6))} ${to}`,
    {
      answerNumeric: roundTo(converted, 6),
      unit: to,
    },
  );
}

export interface UnitConversion {
  value: number;
  from: string;
  to: string;
  dimension: string;
  converted: number;
  answer: string;
}

/** Deterministic unit converter using the same unit table as the STEM solver. */
export function convertUnits(value: unknown, fromUnit: unknown, toUnit: unknown): UnitConversion {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(numeric)) {
    throw new Error('A finite numeric value is required');
  }
  const fromRaw = typeof fromUnit === 'string' ? fromUnit : '';
  const toRaw = typeof toUnit === 'string' ? toUnit : '';
  const from = normalizeUnit(fromRaw);
  const to = normalizeUnit(toRaw);
  if (!from || !to) {
    throw new Error('Both from and to units are required');
  }
  const fromEntry = UNIT_TABLE[from];
  const toEntry = UNIT_TABLE[to];
  if (!fromEntry) {
    throw new Error(`Unknown unit: ${fromRaw}`);
  }
  if (!toEntry) {
    throw new Error(`Unknown unit: ${toRaw}`);
  }
  if (fromEntry.dimension !== toEntry.dimension) {
    throw new Error(
      `Cannot convert ${from} to ${to}: different dimensions (${fromEntry.dimension} vs ${toEntry.dimension})`,
    );
  }
  let converted: number;
  if (fromEntry.dimension === 'temperature') {
    const result = convertTemperature(numeric, from, to);
    if (result === null) {
      throw new Error(`Cannot convert ${from} to ${to}`);
    }
    converted = result;
  } else {
    converted = (numeric * fromEntry.factor) / toEntry.factor;
  }
  const rounded = roundTo(converted, 6);
  return {
    value: numeric,
    from,
    to,
    dimension: fromEntry.dimension,
    converted: rounded,
    answer: `${formatStudentNumber(numeric)} ${from} = ${formatStudentNumber(rounded)} ${to}`,
  };
}

function inferSubject(problem: string): string {
  const lower = problem.toLowerCase();
  if (/differentiate|derivative|d\s*\/\s*d[a-z]|integrat|∫|antiderivative/.test(lower))
    return 'calculus';
  if (
    /(?:to|in|into|=|->|→)\s*[a-z°²³]+\s*$/i.test(problem.trim()) &&
    /\d/.test(problem) &&
    !/[=]/.test(problem.split(/\s+to\s+/i)[0] ?? '')
  ) {
    return 'unit_conversion';
  }
  if (/molar|mole|ph\b|titrat|dilut|ideal gas|concentration|solution|atom|reaction/.test(lower))
    return 'chemistry';
  if (
    /force|velocity|acceleration|energy|ohm|voltage|current|resistance|wave|frequency|pressure|density|momentum|power|mass|height|distance|speed/.test(
      lower,
    )
  ) {
    return 'physics';
  }
  if (/solve|simplify|evaluate|equation|\b[a-z]\s*\^|\d\s*[a-z]\b/.test(lower)) return 'algebra';
  return 'algebra';
}

export async function solveStemProblem(
  input: StemSolveInput,
  options: { llm?: { complete: (prompt: string) => Promise<string> } } = {},
): Promise<StemSolution> {
  const problem = normalizeText(input?.problem);
  if (!problem) {
    throw new Error('Problem is required');
  }
  const rawSubject = normalizeText(input?.subject)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const subject = rawSubject && rawSubject !== 'auto' ? rawSubject : inferSubject(problem);

  let solution: StemSolution | null = null;
  if (
    subject === 'unit_conversion' ||
    subject === 'unit' ||
    subject === 'units' ||
    subject === 'conversion'
  ) {
    solution = solveUnitConversion(problem);
  } else if (subject === 'algebra' || subject === 'math' || subject === 'mathematics') {
    solution = solveAlgebra(problem, input.variables) ?? solveCalculus(problem, input.variables);
  } else if (subject === 'calculus') {
    solution = solveCalculus(problem, input.variables) ?? solveAlgebra(problem, input.variables);
  } else if (subject === 'physics') {
    solution = solvePhysics(problem, input.variables) ?? solveUnitConversion(problem);
  } else if (subject === 'chemistry') {
    solution = solveChemistry(problem, input.variables) ?? solveUnitConversion(problem);
  } else {
    solution =
      solveAlgebra(problem, input.variables) ??
      solveCalculus(problem, input.variables) ??
      solveUnitConversion(problem) ??
      solvePhysics(problem, input.variables) ??
      solveChemistry(problem, input.variables);
  }

  if (solution) {
    return solution;
  }

  if (options.llm) {
    try {
      const prompt = [
        'Solve the following STEM problem step by step.',
        'Show each step with formula, substitution and final answer with units.',
        `Subject hint: ${subject}`,
        `Problem: ${problem}`,
      ].join('\n');
      const reply = await options.llm.complete(prompt);
      const text = normalizeText(reply);
      if (text) {
        return {
          subject,
          problem,
          steps: [{ title: 'AI-assisted solution', explanation: reply.trim() }],
          answer: text,
          method: 'llm',
          notes: ['Generated by the optional LLM; verify calculations independently.'],
        };
      }
    } catch {
      // fall through to deterministic fallback
    }
  }

  return {
    subject,
    problem,
    steps: [
      {
        title: 'Deterministic solver could not parse the problem',
        explanation:
          'Rephrase with explicit values/formula (for example: "solve 2x + 3 = 11", "differentiate x^3 + 2x", "v=u+a*t with u=5, a=2, t=3", or "5 km to m").',
      },
    ],
    answer: 'Unable to solve deterministically. Please provide the formula or clearer quantities.',
    method: 'fallback',
    notes: ['No LLM configured or the LLM call failed.'],
  };
}
