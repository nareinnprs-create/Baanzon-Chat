import { clamp, normalizeText, seededShuffle, toFiniteNumber } from './utils';

export type CodingTrack = 'dsa' | 'sql' | 'dbms' | 'gate' | 'placement';
export type CodingDifficulty = 'easy' | 'medium' | 'hard';

export interface CodingQuestion {
  id: string;
  title: string;
  prompt: string;
  topic: string;
  difficulty: CodingDifficulty;
  hints: string[];
  approach: string;
  solutionOutline: string;
  complexity: { time: string; space: string };
  tags: string[];
  sampleInput?: string;
  sampleOutput?: string;
}

export interface CodingPracticeSet {
  track: CodingTrack;
  topic: string;
  count: number;
  questions: CodingQuestion[];
  studyTips: string[];
  createdAt: string;
}

const TRACK_ALIASES: Record<string, CodingTrack> = {
  dsa: 'dsa',
  coding: 'dsa',
  algorithms: 'dsa',
  algorithm: 'dsa',
  'data structures': 'dsa',
  'data-structures': 'dsa',
  sql: 'sql',
  dbms: 'dbms',
  database: 'dbms',
  databases: 'dbms',
  gate: 'gate',
  placement: 'placement',
  interview: 'placement',
  interviews: 'placement',
  aptitude: 'placement',
};

export function normalizeCodingTrack(value: unknown): CodingTrack {
  const key = normalizeText(value).toLowerCase().replace(/[_-]+/g, ' ');
  const normalized = TRACK_ALIASES[key];
  if (!normalized) {
    throw new Error('Unsupported track. Use one of: dsa, sql, dbms, gate, placement.');
  }
  return normalized;
}

const QUESTION_BANK: Array<Omit<CodingQuestion, 'id'> & { track: CodingTrack }> = [
  // ---------------- DSA ----------------
  {
    track: 'dsa',
    title: 'Two Sum',
    prompt:
      'Given an array of integers nums and an integer target, return indices of the two numbers that add up to target. Assume exactly one solution exists and you may not use the same element twice.',
    topic: 'Hashing',
    difficulty: 'easy',
    hints: [
      'Can you check for the complement of each number in O(1)?',
      'Store value → index in a hash map while scanning once.',
    ],
    approach:
      'Iterate through the array and for each element x check whether target - x is already in a hash map. If yes, return the stored index and current index; otherwise store x with its index.',
    solutionOutline:
      'const seen = new Map();\nfor (let i = 0; i < nums.length; i++) {\n  const need = target - nums[i];\n  if (seen.has(need)) return [seen.get(need), i];\n  seen.set(nums[i], i);\n}',
    complexity: { time: 'O(n)', space: 'O(n)' },
    tags: ['array', 'hash-map', 'two-pointers'],
    sampleInput: 'nums = [2,7,11,15], target = 9',
    sampleOutput: '[0,1]',
  },
  {
    track: 'dsa',
    title: 'Reverse a Linked List',
    prompt: 'Given the head of a singly linked list, reverse the list and return the new head.',
    topic: 'Linked List',
    difficulty: 'easy',
    hints: [
      'Track previous, current and next pointers.',
      'Update current.next to previous before moving forward.',
    ],
    approach:
      'Use three pointers: prev = null, curr = head. For each node, save next = curr.next, point curr.next = prev, then advance prev = curr and curr = next.',
    solutionOutline:
      'let prev = null, curr = head;\nwhile (curr) {\n  const next = curr.next;\n  curr.next = prev;\n  prev = curr;\n  curr = next;\n}\nreturn prev;',
    complexity: { time: 'O(n)', space: 'O(1)' },
    tags: ['linked-list', 'pointers'],
    sampleInput: '1 -> 2 -> 3 -> null',
    sampleOutput: '3 -> 2 -> 1 -> null',
  },
  {
    track: 'dsa',
    title: 'Valid Parentheses',
    prompt:
      'Given a string containing only "(", ")", "{", "}", "[" and "]", determine if the string is valid: every opening bracket must be closed in the correct order.',
    topic: 'Stack',
    difficulty: 'easy',
    hints: [
      'Push opening brackets.',
      'When you see a closing bracket, the stack top must match it.',
    ],
    approach:
      'Scan left to right. Push opening brackets onto a stack. For a closing bracket, check the top of stack matches; otherwise return false. At the end the stack must be empty.',
    solutionOutline:
      'const pairs = { ")": "(", "}": "{", "]": "[" };\nconst stack = [];\nfor (const ch of s) {\n  if (!pairs[ch]) stack.push(ch);\n  else if (stack.pop() !== pairs[ch]) return false;\n}\nreturn stack.length === 0;',
    complexity: { time: 'O(n)', space: 'O(n)' },
    tags: ['stack', 'string'],
    sampleInput: 's = "{[()]}"',
    sampleOutput: 'true',
  },
  {
    track: 'dsa',
    title: 'Binary Search',
    prompt:
      'Given a sorted array of distinct integers and a target, return the index of target if found, otherwise return -1. Aim for O(log n).',
    topic: 'Binary Search',
    difficulty: 'easy',
    hints: [
      'Maintain low and high inclusive pointers.',
      'Use mid = low + Math.floor((high - low) / 2) to avoid overflow.',
    ],
    approach:
      'Repeatedly compare target with the middle element. If equal return mid; if target is smaller search the left half, else search the right half.',
    solutionOutline:
      'let low = 0, high = nums.length - 1;\nwhile (low <= high) {\n  const mid = low + Math.floor((high - low) / 2);\n  if (nums[mid] === target) return mid;\n  if (nums[mid] < target) low = mid + 1;\n  else high = mid - 1;\n}\nreturn -1;',
    complexity: { time: 'O(log n)', space: 'O(1)' },
    tags: ['array', 'binary-search'],
    sampleInput: 'nums = [-1,0,3,5,9,12], target = 9',
    sampleOutput: '4',
  },
  {
    track: 'dsa',
    title: 'Longest Substring Without Repeating Characters',
    prompt:
      'Given a string s, find the length of the longest substring without repeating characters.',
    topic: 'Sliding Window',
    difficulty: 'medium',
    hints: [
      'Use a window [left, right].',
      'Store the last seen index of each character and move left past duplicates.',
    ],
    approach:
      'Expand right across the string. If s[right] was seen at or after left, move left to lastSeen + 1. Update the maximum window length and lastSeen index.',
    solutionOutline:
      'const last = new Map();\nlet left = 0, best = 0;\nfor (let right = 0; right < s.length; right++) {\n  if (last.has(s[right]) && last.get(s[right]) >= left) left = last.get(s[right]) + 1;\n  last.set(s[right], right);\n  best = Math.max(best, right - left + 1);\n}\nreturn best;',
    complexity: { time: 'O(n)', space: 'O(min(n, alphabet))' },
    tags: ['string', 'sliding-window', 'hash-map'],
    sampleInput: 's = "abcabcbb"',
    sampleOutput: '3',
  },
  {
    track: 'dsa',
    title: 'Merge Intervals',
    prompt:
      'Given an array of intervals [start, end], merge all overlapping intervals and return the non-overlapping result sorted by start.',
    topic: 'Sorting',
    difficulty: 'medium',
    hints: [
      'Sort intervals by start time first.',
      'Two intervals overlap when next.start <= current.end.',
    ],
    approach:
      'Sort by start. Iterate and either merge into the last result interval (extend end to max of ends) or push a new interval.',
    solutionOutline:
      'intervals.sort((a, b) => a[0] - b[0]);\nconst out = [];\nfor (const [s, e] of intervals) {\n  if (!out.length || out[out.length - 1][1] < s) out.push([s, e]);\n  else out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);\n}\nreturn out;',
    complexity: { time: 'O(n log n)', space: 'O(n)' },
    tags: ['array', 'sorting', 'intervals'],
    sampleInput: 'intervals = [[1,3],[2,6],[8,10],[15,18]]',
    sampleOutput: '[[1,6],[8,10],[15,18]]',
  },
  {
    track: 'dsa',
    title: 'Maximum Subarray Sum (Kadane)',
    prompt:
      'Given an integer array nums (may contain negatives), find the contiguous subarray with the largest sum and return that sum.',
    topic: 'Dynamic Programming',
    difficulty: 'medium',
    hints: [
      'At each index decide whether to extend the current subarray or start fresh.',
      'Track best and current maximum.',
    ],
    approach:
      'Keep current = max(nums[i], current + nums[i]) and best = max(best, current) while scanning once.',
    solutionOutline:
      'let best = nums[0], current = nums[0];\nfor (let i = 1; i < nums.length; i++) {\n  current = Math.max(nums[i], current + nums[i]);\n  best = Math.max(best, current);\n}\nreturn best;',
    complexity: { time: 'O(n)', space: 'O(1)' },
    tags: ['array', 'dynamic-programming', 'kadane'],
    sampleInput: 'nums = [-2,1,-3,4,-1,2,1,-5,4]',
    sampleOutput: '6',
  },
  {
    track: 'dsa',
    title: 'Top K Frequent Elements',
    prompt:
      'Given a non-empty integer array nums and an integer k, return the k most frequent elements in any order.',
    topic: 'Heap',
    difficulty: 'medium',
    hints: [
      'Count frequencies with a hash map.',
      'Use a min-heap of size k or bucket sort by frequency.',
    ],
    approach:
      'Count frequencies, then maintain a min-heap of (frequency, value) capped at k. The heap contents are the top k frequent elements. Bucket sort gives O(n) average time.',
    solutionOutline:
      'const freq = new Map();\nfor (const n of nums) freq.set(n, (freq.get(n) || 0) + 1);\n// use buckets[f] or a size-k min-heap\nreturn topKKeysByFrequency(freq, k);',
    complexity: { time: 'O(n log k)', space: 'O(n)' },
    tags: ['hash-map', 'heap', 'bucket-sort'],
    sampleInput: 'nums = [1,1,1,2,2,3], k = 2',
    sampleOutput: '[1,2]',
  },

  // ---------------- SQL ----------------
  {
    track: 'sql',
    title: 'Second Highest Salary',
    prompt:
      'Table Employee(id, salary). Write a SQL query to return the second highest distinct salary, or NULL if it does not exist.',
    topic: 'Subqueries',
    difficulty: 'easy',
    hints: [
      'Use DISTINCT and ORDER BY salary DESC.',
      'LIMIT 1 OFFSET 1 handles the second row; wrap it to return NULL when missing.',
    ],
    approach:
      'Select distinct salaries ordered descending and take the second row with OFFSET 1, or use DENSE_RANK() OVER (ORDER BY salary DESC) and filter rank = 2.',
    solutionOutline:
      'SELECT (\n  SELECT DISTINCT salary\n  FROM Employee\n  ORDER BY salary DESC\n  LIMIT 1 OFFSET 1\n) AS SecondHighestSalary;',
    complexity: { time: 'O(n log n) with sort, O(n) with index', space: 'O(1)' },
    tags: ['sql', 'order-by', 'limit'],
  },
  {
    track: 'sql',
    title: 'Find Duplicate Emails',
    prompt: 'Table Person(id, email). Write a query to report all duplicate emails.',
    topic: 'Group By',
    difficulty: 'easy',
    hints: ['Group rows by email.', 'Keep groups with COUNT(*) greater than 1.'],
    approach: 'SELECT email FROM Person GROUP BY email HAVING COUNT(*) > 1;',
    solutionOutline: 'SELECT email\nFROM Person\nGROUP BY email\nHAVING COUNT(*) > 1;',
    complexity: { time: 'O(n) with hash aggregation', space: 'O(n)' },
    tags: ['sql', 'group-by', 'having'],
  },
  {
    track: 'sql',
    title: 'Employees Earning More Than Their Manager',
    prompt:
      'Table Employee(id, name, salary, managerId). Write a query to find employees whose salary is strictly greater than their manager’s salary.',
    topic: 'Self Join',
    difficulty: 'medium',
    hints: [
      'Join the table to itself on employee.managerId = manager.id.',
      'Compare employee.salary > manager.salary.',
    ],
    approach:
      'Use a self join aliasing Employee as e and Employee as m where e.managerId = m.id and e.salary > m.salary.',
    solutionOutline:
      'SELECT e.name AS Employee\nFROM Employee e\nJOIN Employee m ON e.managerId = m.id\nWHERE e.salary > m.salary;',
    complexity: { time: 'O(n log n) with index on id, O(n²) naive', space: 'O(1)' },
    tags: ['sql', 'self-join'],
  },
  {
    track: 'sql',
    title: 'Department Highest Salary',
    prompt:
      'Tables Employee(id, name, salary, departmentId) and Department(id, name). Find employees who earn the highest salary in each department.',
    topic: 'Window Functions',
    difficulty: 'medium',
    hints: [
      'Use DENSE_RANK() partitioned by department.',
      'Include ties if multiple employees share the top salary.',
    ],
    approach:
      'Join employees with departments, rank salaries within each department using DENSE_RANK() OVER (PARTITION BY departmentId ORDER BY salary DESC), then filter rank = 1.',
    solutionOutline:
      'WITH ranked AS (\n  SELECT d.name AS Department, e.name AS Employee, e.salary,\n         DENSE_RANK() OVER (PARTITION BY e.departmentId ORDER BY e.salary DESC) AS rnk\n  FROM Employee e JOIN Department d ON e.departmentId = d.id\n)\nSELECT Department, Employee, Salary FROM ranked WHERE rnk = 1;',
    complexity: { time: 'O(n log n)', space: 'O(n)' },
    tags: ['sql', 'window-function', 'cte'],
  },
  {
    track: 'sql',
    title: 'Customers Who Never Order',
    prompt:
      'Tables Customer(id, name) and Orders(id, customerId). Find all customers who never placed an order.',
    topic: 'Joins',
    difficulty: 'easy',
    hints: [
      'A LEFT JOIN keeps customers without orders.',
      'Filter rows where the order id IS NULL, or use NOT EXISTS.',
    ],
    approach: 'LEFT JOIN Customer to Orders on customer id and keep rows where Orders.id IS NULL.',
    solutionOutline:
      'SELECT c.name AS Customers\nFROM Customer c\nLEFT JOIN Orders o ON c.id = o.customerId\nWHERE o.id IS NULL;',
    complexity: { time: 'O(n + m)', space: 'O(1)' },
    tags: ['sql', 'left-join', 'null'],
  },
  {
    track: 'sql',
    title: 'Running Total of Orders',
    prompt:
      'Table Orders(order_date, amount). Write a query returning each order_date and the cumulative sum of amount ordered by date.',
    topic: 'Window Functions',
    difficulty: 'medium',
    hints: [
      'SUM(amount) OVER (ORDER BY order_date) gives a running total.',
      'Add ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW for clarity.',
    ],
    approach:
      'Use a window aggregate SUM(amount) OVER (ORDER BY order_date ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW).',
    solutionOutline:
      'SELECT order_date,\n       SUM(amount) OVER (ORDER BY order_date ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total\nFROM Orders\nORDER BY order_date;',
    complexity: { time: 'O(n log n)', space: 'O(n)' },
    tags: ['sql', 'window-function', 'aggregate'],
  },

  // ---------------- DBMS ----------------
  {
    track: 'dbms',
    title: 'Normalization up to 3NF/BCNF',
    prompt:
      'Explain 1NF, 2NF, 3NF and BCNF with an example table Student(courseId, studentId, studentName, courseName, instructorName).',
    topic: 'Normalization',
    difficulty: 'medium',
    hints: [
      '1NF: atomic values, no repeating groups.',
      '2NF: remove partial dependencies; 3NF: remove transitive dependencies; BCNF: every determinant is a candidate key.',
    ],
    approach:
      'Walk through each normal form, identify the functional dependencies in the example, decompose step by step and explain the anomaly each step removes.',
    solutionOutline:
      '1NF: atomic columns. 2NF: split course info from enrollment using full composite key. 3NF: move instructorName into Course table. BCNF: verify every determinant (courseId, studentId) is a candidate key; if instructor determines course, split further.',
    complexity: { time: 'Design-time analysis', space: 'More tables, less redundancy' },
    tags: ['dbms', 'normalization', 'functional-dependency'],
  },
  {
    track: 'dbms',
    title: 'ACID Properties and Transactions',
    prompt:
      'Explain ACID properties and show how a bank transfer transaction demonstrates each one.',
    topic: 'Transactions',
    difficulty: 'easy',
    hints: [
      'Atomicity: all or nothing.',
      'Isolation: concurrent transactions do not see partial state; Durability: committed data survives crash.',
    ],
    approach:
      'Define each property and map it to a transfer of ₹500 from account A to B: debit + credit succeed together, constraints hold, concurrent reads see consistent data, and commit is persisted.',
    solutionOutline:
      'BEGIN; UPDATE accounts SET balance = balance - 500 WHERE id = A; UPDATE accounts SET balance = balance + 500 WHERE id = B; COMMIT; — rollback on failure for atomicity.',
    complexity: { time: 'Depends on concurrency control', space: 'Undo/redo logs' },
    tags: ['dbms', 'acid', 'transactions'],
  },
  {
    track: 'dbms',
    title: 'Indexing and B+ Trees',
    prompt: 'How does a B+ tree index speed up queries, and when can an index hurt performance?',
    topic: 'Indexing',
    difficulty: 'medium',
    hints: [
      'B+ tree keeps keys sorted with high fan-out and linked leaves for range scans.',
      'Indexes add write and storage overhead; low-selectivity columns rarely help.',
    ],
    approach:
      'Explain B+ tree structure, point/range lookup complexity O(log n), covering indexes, and downsides on INSERT/UPDATE/DELETE plus planner ignoring indexes when selectivity is poor.',
    solutionOutline:
      'Index entries sorted by key; leaves linked for range queries. Use on selective filter/join columns. Avoid on frequently updated or low-cardinality columns.',
    complexity: { time: 'Lookup O(log n)', space: 'O(n) index storage' },
    tags: ['dbms', 'index', 'b-tree'],
  },
  {
    track: 'dbms',
    title: 'Isolation Levels and Anomalies',
    prompt:
      'Compare READ UNCOMMITTED, READ COMMITTED, REPEATABLE READ and SERIALIZABLE with dirty read, non-repeatable read and phantom read.',
    topic: 'Concurrency Control',
    difficulty: 'medium',
    hints: [
      'Higher isolation prevents more anomalies but lowers concurrency.',
      'MVCC in PostgreSQL uses snapshots for repeatable read.',
    ],
    approach:
      'Create a table mapping each isolation level to the anomalies it allows/prevented, then explain locking vs MVCC implementation trade-offs.',
    solutionOutline:
      'READ UNCOMMITTED allows dirty reads; READ COMMITTED prevents dirty reads; REPEATABLE READ prevents non-repeatable reads; SERIALIZABLE prevents phantoms using range locks or SSI.',
    complexity: { time: 'Higher isolation → more aborts/locking', space: 'Snapshot/undo storage' },
    tags: ['dbms', 'isolation', 'concurrency'],
  },
  {
    track: 'dbms',
    title: 'Deadlocks in Databases',
    prompt: 'What causes a deadlock in a DBMS and how can it be prevented or resolved?',
    topic: 'Locking',
    difficulty: 'medium',
    hints: [
      'Two transactions each hold a lock the other needs.',
      'Wait-for graph cycle detection or timeouts; prevention via lock ordering.',
    ],
    approach:
      'Explain circular wait, detection using wait-for graph, victim selection/rollback, timeout approach, and prevention with consistent lock ordering and short transactions.',
    solutionOutline:
      'Detect cycle in wait-for graph → abort youngest transaction. Prevent by acquiring locks in a global order and keeping transactions short.',
    complexity: { time: 'Detection O(V+E) on wait graph', space: 'O(V+E)' },
    tags: ['dbms', 'deadlock', 'locking'],
  },
  {
    track: 'dbms',
    title: 'SQL vs NoSQL and CAP Theorem',
    prompt:
      'When would you choose a relational database over a NoSQL database? Explain CAP theorem.',
    topic: 'Database Design',
    difficulty: 'medium',
    hints: [
      'Relational: strong consistency, joins, transactions.',
      'CAP: during a partition you choose consistency or availability.',
    ],
    approach:
      'Compare schema flexibility, scaling model, consistency guarantees and query patterns; then explain CAP with examples (banking vs social feed/cache).',
    solutionOutline:
      'Choose SQL for transactional relational data; NoSQL for flexible/high-volume access patterns. Under partition, CP systems reject writes to stay consistent; AP systems stay available with eventual consistency.',
    complexity: { time: 'Architecture decision', space: 'N/A' },
    tags: ['dbms', 'nosql', 'cap'],
  },

  // ---------------- GATE ----------------
  {
    track: 'gate',
    title: 'Recurrence via Master Theorem',
    prompt: 'Solve the recurrence T(n) = 2T(n/2) + n and state its time complexity.',
    topic: 'Algorithms',
    difficulty: 'easy',
    hints: ['Compare n^log_b(a) with f(n).', 'Here a = 2, b = 2, f(n) = n.'],
    approach:
      'a = 2, b = 2 gives n^log₂2 = n. Since f(n) = Θ(n^log_b(a)), Master Theorem case 2 applies, giving T(n) = Θ(n log n).',
    solutionOutline:
      'T(n) = 2T(n/2) + n → Θ(n log n) (case 2 of Master Theorem, also merge sort recurrence).',
    complexity: { time: 'Θ(n log n)', space: 'O(log n) recursion stack' },
    tags: ['gate', 'recurrence', 'master-theorem'],
  },
  {
    track: 'gate',
    title: 'SJF CPU Scheduling',
    prompt:
      'Processes P1, P2, P3 arrive at time 0 with burst times 6, 8, 7. Compute average waiting time under non-preemptive Shortest Job First.',
    topic: 'Operating Systems',
    difficulty: 'medium',
    hints: [
      'Order by burst time: P1(6), P3(7), P2(8).',
      'Waiting time = start time - arrival time.',
    ],
    approach:
      'Execution order is P1 (0-6), P3 (6-13), P2 (13-21). Waiting times: P1 = 0, P3 = 6, P2 = 13. Average = 19/3 ≈ 6.33.',
    solutionOutline:
      'Gantt: P1[0-6], P3[6-13], P2[13-21]; average waiting = (0 + 6 + 13) / 3 = 6.33.',
    complexity: { time: 'O(n log n) with sorting', space: 'O(n)' },
    tags: ['gate', 'os', 'scheduling'],
  },
  {
    track: 'gate',
    title: 'Paging Address Translation',
    prompt:
      'A system has 32-bit virtual addresses and 4 KB page size. How many bits are used for page offset and page number?',
    topic: 'Operating Systems',
    difficulty: 'easy',
    hints: ['4 KB = 2^12 bytes.', 'Offset bits = log2(page size); remaining bits are page number.'],
    approach:
      'Page size 4 KB = 4096 bytes = 2^12, so offset = 12 bits. Page number = 32 - 12 = 20 bits.',
    solutionOutline: 'Offset = log2(4096) = 12 bits; page number = 32 - 12 = 20 bits.',
    complexity: { time: 'O(1)', space: 'Page table entries = 2^20' },
    tags: ['gate', 'paging', 'virtual-memory'],
  },
  {
    track: 'gate',
    title: 'TCP Three-Way Handshake',
    prompt: 'Explain the TCP three-way handshake and why UDP does not need it.',
    topic: 'Computer Networks',
    difficulty: 'easy',
    hints: [
      'SYN → SYN-ACK → ACK.',
      'UDP is connectionless and does not guarantee delivery or ordering.',
    ],
    approach:
      'Describe sequence number synchronization and connection establishment; contrast with UDP datagrams that carry no handshake state.',
    solutionOutline:
      'Client sends SYN(seq=x); server replies SYN-ACK(seq=y, ack=x+1); client sends ACK(ack=y+1). UDP sends independent datagrams with no connection setup.',
    complexity: { time: '1 RTT setup', space: 'Connection state at both ends' },
    tags: ['gate', 'networks', 'tcp'],
  },
  {
    track: 'gate',
    title: 'Regular Languages Closure',
    prompt:
      'Are regular languages closed under union, concatenation, Kleene star and complement? Justify briefly.',
    topic: 'Theory of Computation',
    difficulty: 'medium',
    hints: [
      'Use product construction for union/intersection and DFA complementation by flipping final states.',
    ],
    approach:
      'Explain constructions: union via NFA epsilon branch or DFA product, concatenation via epsilon transition, Kleene star via loop, complement by swapping accepting/non-accepting states in a complete DFA.',
    solutionOutline:
      'Yes: all four operations preserve regularity; closure under complement also enables closure under intersection via De Morgan.',
    complexity: { time: 'N/A', space: 'Product automaton can be O(n·m)' },
    tags: ['gate', 'automata', 'regular-languages'],
  },
  {
    track: 'gate',
    title: 'Candidate Keys from Functional Dependencies',
    prompt: 'Relation R(A, B, C, D) with FDs AB → C, C → D, D → A. Find the candidate keys.',
    topic: 'Databases',
    difficulty: 'hard',
    hints: [
      'Attributes never on the right-hand side must be in every candidate key.',
      'Check closures of B, AB, BC, BD.',
    ],
    approach:
      'B is not on any RHS, so B must be in every key. Compute closures: B+ = {B}; AB+ = {A,B,C,D}; BC+ = {A,B,C,D}; BD+ = {A,B,C,D}. Candidate keys: AB, BC, BD.',
    solutionOutline: 'B+={B}; AB+=ABCD; BC+=ABCD; BD+=ABCD → candidate keys {AB, BC, BD}.',
    complexity: { time: 'O(attributes × FDs)', space: 'O(attributes)' },
    tags: ['gate', 'databases', 'functional-dependency'],
  },
  {
    track: 'gate',
    title: 'Compiler Phases',
    prompt: 'List the phases of a compiler and state the output of each phase.',
    topic: 'Compiler Design',
    difficulty: 'easy',
    hints: [
      'Lexical → syntax → semantic → IR → optimization → code generation.',
      'Symbol table is used across phases.',
    ],
    approach:
      'Describe each phase in order with its input/output and mention symbol table management and error handling.',
    solutionOutline:
      'Lexical analysis → tokens; syntax analysis → parse tree; semantic analysis → annotated tree/type checks; IR generation → three-address code; optimization → improved IR; code generation → target code.',
    complexity: { time: 'N/A', space: 'Symbol table grows with program size' },
    tags: ['gate', 'compiler', 'phases'],
  },

  // ---------------- Placement ----------------
  {
    track: 'placement',
    title: 'Time and Work Aptitude',
    prompt:
      'If 5 workers complete a job in 12 days, how many days will 6 workers take at the same rate?',
    topic: 'Aptitude',
    difficulty: 'easy',
    hints: ['Total work = workers × days.', 'Inverse proportion: more workers take fewer days.'],
    approach: 'Total work = 5 × 12 = 60 worker-days. With 6 workers, days = 60 / 6 = 10 days.',
    solutionOutline: 'M1 × D1 = M2 × D2 → 5 × 12 = 6 × D2 → D2 = 10 days.',
    complexity: { time: 'O(1)', space: 'O(1)' },
    tags: ['placement', 'aptitude', 'time-and-work'],
  },
  {
    track: 'placement',
    title: 'Profit and Percentage Aptitude',
    prompt:
      'A shopkeeper marks an item 40% above cost and gives a 25% discount. What is the profit percentage?',
    topic: 'Aptitude',
    difficulty: 'medium',
    hints: ['Assume cost = 100.', 'Marked price = 140, selling price = 140 × 0.75.'],
    approach:
      'Let CP = 100. MP = 140. After 25% discount, SP = 140 × 0.75 = 105. Profit = 5, so profit % = 5%.',
    solutionOutline: 'CP = 100, MP = 140, SP = 140 × 0.75 = 105 → profit = 5%.',
    complexity: { time: 'O(1)', space: 'O(1)' },
    tags: ['placement', 'aptitude', 'percentage'],
  },
  {
    track: 'placement',
    title: 'Move All Zeros to End',
    prompt:
      'Given an integer array, move all zeros to the end while maintaining the relative order of non-zero elements, in-place.',
    topic: 'Arrays',
    difficulty: 'easy',
    hints: [
      'Use a write pointer for the next non-zero position.',
      'Swap or overwrite then fill remaining positions with zeros.',
    ],
    approach:
      'Maintain index k = 0. For each non-zero element, place it at nums[k++] in order. Then set positions k..n-1 to zero.',
    solutionOutline:
      'let k = 0;\nfor (let i = 0; i < nums.length; i++) if (nums[i] !== 0) nums[k++] = nums[i];\nwhile (k < nums.length) nums[k++] = 0;',
    complexity: { time: 'O(n)', space: 'O(1)' },
    tags: ['placement', 'array', 'two-pointers'],
    sampleInput: 'nums = [0,1,0,3,12]',
    sampleOutput: '[1,3,12,0,0]',
  },
  {
    track: 'placement',
    title: 'OOP Four Pillars',
    prompt:
      'Explain encapsulation, abstraction, inheritance and polymorphism with one example each.',
    topic: 'CS Fundamentals',
    difficulty: 'easy',
    hints: [
      'Use a simple class hierarchy such as Vehicle/Car.',
      'Give a real code-level example for each pillar.',
    ],
    approach:
      'Define each pillar, give a short example and explain the benefit (maintainability, reuse, flexibility, security).',
    solutionOutline:
      'Encapsulation: private fields with getters/setters. Abstraction: interface PaymentGateway. Inheritance: Car extends Vehicle. Polymorphism: same method area() behaves differently for Circle and Rectangle.',
    complexity: { time: 'N/A', space: 'N/A' },
    tags: ['placement', 'oop', 'fundamentals'],
  },
  {
    track: 'placement',
    title: 'Behavioral: Deadline Conflict (STAR)',
    prompt:
      'Tell me about a time you had to handle conflicting deadlines on two important tasks. Structure your answer using STAR.',
    topic: 'Behavioral',
    difficulty: 'medium',
    hints: [
      'Situation and Task briefly.',
      'Action: prioritization and communication. Result: measurable outcome and lesson.',
    ],
    approach:
      'Use a concrete example: identify impact/deadline, confirm priorities with the stakeholder, timebox and communicate blockers early, then report the outcome and what you improved.',
    solutionOutline:
      'S: Two deliverables due same week. T: Both needed by different teams. A: Clarified priority, negotiated a 1-day extension on the lower-impact one, blocked deep work time. R: Delivered both with quality and no escalation.',
    complexity: { time: '60-90 second answer', space: 'N/A' },
    tags: ['placement', 'behavioral', 'star'],
  },
  {
    track: 'placement',
    title: 'Design a URL Shortener (Lite System Design)',
    prompt: 'Design a basic URL shortener. Cover API, key generation, storage and redirect flow.',
    topic: 'System Design',
    difficulty: 'medium',
    hints: [
      'API: POST /shorten, GET /:code.',
      'Use a unique base62 ID or hash with collision check; cache hot redirects.',
    ],
    approach:
      'Create short code from auto-increment ID encoded in base62 or random with uniqueness check. Store code → long URL mapping. On redirect, look up code (cache first) and return 301/302. Discuss expiry, analytics and rate limiting.',
    solutionOutline:
      'POST /urls {longUrl} → {shortUrl}; GET /:code → 302 Location longUrl. DB table (code PK, longUrl, createdAt, expiresAt), Redis cache, base62 counter with distributed ID generator.',
    complexity: { time: 'O(1) average lookup', space: 'O(n) mappings' },
    tags: ['placement', 'system-design', 'backend'],
  },
  {
    track: 'placement',
    title: 'SQL: Top 3 Salaries per Department',
    prompt:
      'Given Employee(id, name, salary, department) write a query to return the top 3 distinct salaries per department.',
    topic: 'SQL',
    difficulty: 'medium',
    hints: [
      'Use DENSE_RANK() OVER (PARTITION BY department ORDER BY salary DESC).',
      'Filter rank <= 3.',
    ],
    approach:
      'Rank distinct salary values per department with DENSE_RANK, then filter rows with rank <= 3.',
    solutionOutline:
      'WITH ranked AS (\n  SELECT name, department, salary,\n         DENSE_RANK() OVER (PARTITION BY department ORDER BY salary DESC) AS rnk\n  FROM Employee\n)\nSELECT name, department, salary FROM ranked WHERE rnk <= 3;',
    complexity: { time: 'O(n log n)', space: 'O(n)' },
    tags: ['placement', 'sql', 'window-function'],
  },
];

const STUDY_TIPS: Record<CodingTrack, string[]> = {
  dsa: [
    'Solve by pattern (two pointers, sliding window, BFS/DFS, DP), not by memorising solutions.',
    'State time and space complexity before coding and test edge cases (empty, single, duplicates).',
    'Revisit failed problems after 2-3 days and re-implement without looking.',
  ],
  sql: [
    'Write the expected columns and grain (one row per what?) before writing the query.',
    'Practise joins, GROUP BY/HAVING and window functions with small sample tables.',
    'Check NULL handling and duplicate elimination (DISTINCT vs GROUP BY).',
  ],
  dbms: [
    'Explain concepts with a concrete table example and the anomaly it prevents.',
    'Practise normalization decompositions and candidate-key derivations.',
    'Link concurrency topics (isolation, deadlocks) to real transaction scenarios.',
  ],
  gate: [
    'Use previous-year GATE questions to find weak topics and revise formulas.',
    'For numerical questions, write the given values and units before solving.',
    'Practise recurrence solving, scheduling and paging numericals under time pressure.',
  ],
  placement: [
    'Prepare 2-3 STAR stories covering conflict, failure, leadership and deadline pressure.',
    'Practise aptitude with a timer and maintain an error log of silly mistakes.',
    'For interviews, explain your approach aloud before writing code and state complexity.',
  ],
};

export interface CodingPracticeInput {
  track?: unknown;
  topic?: unknown;
  difficulty?: unknown;
  count?: unknown;
  seed?: unknown;
}

export function generateCodingPractice(input: CodingPracticeInput): CodingPracticeSet {
  const track = normalizeCodingTrack(input?.track ?? 'dsa');
  const topic = normalizeText(input?.topic);
  const difficultyRaw = normalizeText(input?.difficulty).toLowerCase();
  const difficulty =
    difficultyRaw === 'easy' || difficultyRaw === 'medium' || difficultyRaw === 'hard'
      ? difficultyRaw
      : undefined;
  const count = clamp(Math.floor(toFiniteNumber(input?.count, 5)), 1, 20);

  let pool = QUESTION_BANK.filter((question) => question.track === track);
  if (difficulty) {
    const difficultyMatches = pool.filter((question) => question.difficulty === difficulty);
    if (difficultyMatches.length > 0) pool = difficultyMatches;
  }
  if (topic) {
    const lowerTopic = topic.toLowerCase();
    const topicMatches = pool.filter((question) => {
      const haystack =
        `${question.topic} ${question.title} ${question.tags.join(' ')} ${question.prompt}`.toLowerCase();
      return (
        haystack.includes(lowerTopic) ||
        lowerTopic.split(/\s+/).some((word) => word.length > 2 && haystack.includes(word))
      );
    });
    if (topicMatches.length > 0) pool = topicMatches;
  }

  const seed = normalizeText(input?.seed) || `${track}|${topic}|${difficulty ?? 'any'}`;
  const shuffled = seededShuffle(pool, seed);
  const questions = shuffled.slice(0, count).map((question, index) => {
    const { track: _track, ...rest } = question;
    return { id: `${track}-${index + 1}`, ...rest };
  });

  return {
    track,
    topic: topic || 'Mixed',
    count: questions.length,
    questions,
    studyTips: STUDY_TIPS[track],
    createdAt: new Date().toISOString(),
  };
}

export interface CodingJudgeInput {
  questionTitle?: unknown;
  title?: unknown;
  track?: unknown;
  expectedOutput?: unknown;
  sampleOutput?: unknown;
  actualOutput?: unknown;
  output?: unknown;
  tolerance?: unknown;
}

export interface CodingJudgeResult {
  passed: boolean;
  expected: string;
  actual: string;
  normalizedExpected: string;
  normalizedActual: string;
  reason: string;
  question?: { title: string; track: CodingTrack; topic: string };
}

function findBankQuestion(
  title: string,
  track?: CodingTrack,
): (Omit<CodingQuestion, 'id'> & { track: CodingTrack }) | undefined {
  const needle = title.trim().toLowerCase();
  if (!needle) return undefined;
  const candidates = QUESTION_BANK.filter((question) => !track || question.track === track);
  return (
    candidates.find((question) => question.title.toLowerCase() === needle) ??
    candidates.find(
      (question) =>
        question.title.toLowerCase().replace(/[^a-z0-9]/g, '') === needle.replace(/[^a-z0-9]/g, ''),
    )
  );
}

export function findCodingQuestion(
  title: string,
  track?: unknown,
): (Omit<CodingQuestion, 'id'> & { track: CodingTrack }) | undefined {
  const normalizedTrack =
    track === undefined || track === null || track === '' ? undefined : normalizeCodingTrack(track);
  return findBankQuestion(normalizeText(title), normalizedTrack);
}

function outputToText(value: unknown, label: string): string {
  if (value === undefined || value === null) {
    throw new Error(`${label} is required`);
  }
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    throw new Error(`${label} must be a string, number, boolean, array or object`);
  }
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.keys(source)
      .sort()
      .reduce<Record<string, unknown>>((out, key) => {
        out[key] = canonicalJson(source[key]);
        return out;
      }, {});
  }
  return value;
}

function jsonEqual(a: unknown, b: unknown, tolerance: number): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => jsonEqual(item, b[index], tolerance));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aKeys = Object.keys(a as Record<string, unknown>);
    const bKeys = Object.keys(b as Record<string, unknown>);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every(
      (key) =>
        key in (b as Record<string, unknown>) &&
        jsonEqual(
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key],
          tolerance,
        ),
    );
  }
  return a === b;
}

function parseJsonOutput(text: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = text.trim();
  if (!/^[[{"]|^-?\d|^(true|false|null)$/.test(trimmed)) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

function normalizeTextOutput(value: string, track?: CodingTrack): string {
  const collapsed = value.trim().replace(/\s+/g, ' ');
  const looksSql = track === 'sql' || /^(select|with|insert|update|delete)\b/i.test(collapsed);
  if (looksSql) {
    return collapsed
      .toLowerCase()
      .replace(/;+\s*$/, '')
      .replace(/\s*([(),])\s*/g, '$1')
      .trim();
  }
  return collapsed;
}

/**
 * Deterministic output checker for coding practice. Compares JSON arrays/objects
 * and numbers with tolerance, normalizes SQL whitespace/case, and otherwise
 * compares whitespace-collapsed text.
 */
export function judgeCodingAnswer(input: CodingJudgeInput): CodingJudgeResult {
  const track =
    input.track !== undefined && input.track !== null && input.track !== ''
      ? normalizeCodingTrack(input.track)
      : undefined;
  const title = normalizeText(input.questionTitle ?? input.title);
  const bankQuestion = title ? findBankQuestion(title, track) : undefined;
  const rawExpected = input.expectedOutput ?? input.sampleOutput ?? bankQuestion?.sampleOutput;
  if (
    rawExpected === undefined ||
    rawExpected === null ||
    normalizeText(String(rawExpected)) === ''
  ) {
    throw new Error(
      'Expected output is required (pass expectedOutput or a question title that has a sample output)',
    );
  }
  const expected = outputToText(rawExpected, 'Expected output');
  const actual = outputToText(input.actualOutput ?? input.output, 'Actual output');
  const toleranceRaw = toFiniteNumber(input.tolerance, 1e-6);
  const tolerance = toleranceRaw > 0 ? toleranceRaw : 1e-6;

  const effectiveTrack = track ?? bankQuestion?.track;
  const parsedExpected = parseJsonOutput(expected);
  const parsedActual = parseJsonOutput(actual);
  let passed = false;
  let normalizedExpected = '';
  let normalizedActual = '';

  if (parsedExpected.ok && parsedActual.ok) {
    normalizedExpected = JSON.stringify(canonicalJson(parsedExpected.value));
    normalizedActual = JSON.stringify(canonicalJson(parsedActual.value));
    passed = jsonEqual(parsedExpected.value, parsedActual.value, tolerance);
  } else {
    const numericExpected = expected.trim();
    const numericActual = actual.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(numericExpected) && /^-?\d+(?:\.\d+)?$/.test(numericActual)) {
      normalizedExpected = String(Number(numericExpected));
      normalizedActual = String(Number(numericActual));
      passed = jsonEqual(Number(numericExpected), Number(numericActual), tolerance);
    } else {
      normalizedExpected = normalizeTextOutput(expected, effectiveTrack);
      normalizedActual = normalizeTextOutput(actual, effectiveTrack);
      passed = normalizedExpected === normalizedActual;
    }
  }

  return {
    passed,
    expected,
    actual,
    normalizedExpected,
    normalizedActual,
    reason: passed ? 'Output matches expected output' : 'Output differs from expected output',
    ...(bankQuestion
      ? {
          question: {
            title: bankQuestion.title,
            track: bankQuestion.track,
            topic: bankQuestion.topic,
          },
        }
      : {}),
  };
}
