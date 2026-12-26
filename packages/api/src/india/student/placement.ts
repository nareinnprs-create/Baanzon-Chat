import { clamp, normalizeText, roundTo, seededShuffle, toStringList } from './utils';

export type PlacementJobStatus =
  | 'saved'
  | 'applied'
  | 'screening'
  | 'interview'
  | 'offer'
  | 'rejected'
  | 'withdrawn';

export type PlacementJobType = 'job' | 'internship';

export interface PlacementJob {
  company: string;
  role: string;
  type: PlacementJobType;
  status: PlacementJobStatus;
  location?: string;
  stipend?: string;
  ctc?: string;
  appliedAt?: string;
  deadline?: string;
  notes?: string;
  link?: string;
}

const STATUS_ALIASES: Record<string, PlacementJobStatus> = {
  saved: 'saved',
  wishlist: 'saved',
  tracked: 'saved',
  applied: 'applied',
  application: 'applied',
  screening: 'screening',
  oa: 'screening',
  test: 'screening',
  interview: 'interview',
  interviews: 'interview',
  offer: 'offer',
  offered: 'offer',
  selected: 'offer',
  hired: 'offer',
  rejected: 'rejected',
  reject: 'rejected',
  declined: 'rejected',
  withdrawn: 'withdrawn',
  withdraw: 'withdrawn',
};

export const PLACEMENT_JOB_STATUSES: PlacementJobStatus[] = [
  'saved',
  'applied',
  'screening',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
];

export function normalizeJobStatus(
  value: unknown,
  fallback: PlacementJobStatus = 'saved',
): PlacementJobStatus {
  const key = normalizeText(value).toLowerCase();
  return STATUS_ALIASES[key] ?? fallback;
}

function normalizeDateField(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function normalizePlacementJob(input: Record<string, unknown>): PlacementJob {
  const company = normalizeText(input?.company);
  const role = normalizeText(input?.role);
  if (!company) {
    throw new Error('Company is required');
  }
  if (!role) {
    throw new Error('Role is required');
  }

  const rawType = normalizeText(input.type).toLowerCase();
  const type: PlacementJobType =
    rawType.includes('intern') || /intern/i.test(role) ? 'internship' : 'job';
  const status = normalizeJobStatus(input.status, 'saved');

  const job: PlacementJob = { company, role, type, status };
  const location = normalizeText(input.location);
  const stipend = normalizeText(input.stipend);
  const ctc = normalizeText(input.ctc);
  const notes = normalizeText(input.notes);
  const link = normalizeText(input.link);
  const appliedAt = normalizeDateField(input.appliedAt);
  const deadline = normalizeDateField(input.deadline);

  if (location) job.location = location;
  if (stipend) job.stipend = stipend;
  if (ctc) job.ctc = ctc;
  if (appliedAt) job.appliedAt = appliedAt;
  if (deadline) job.deadline = deadline;
  if (notes) job.notes = notes;
  if (link) job.link = link;
  return job;
}

type RoleFamily =
  | 'software'
  | 'data'
  | 'marketing'
  | 'finance'
  | 'design'
  | 'product'
  | 'sales'
  | 'hr'
  | 'general';

const ROLE_KEYWORDS: Record<Exclude<RoleFamily, 'general'>, string[]> = {
  software: [
    'javascript',
    'typescript',
    'react',
    'node',
    'python',
    'java',
    'sql',
    'git',
    'api',
    'dsa',
    'testing',
    'docker',
    'aws',
    'linux',
    'html',
    'css',
    'mongodb',
    'express',
  ],
  data: [
    'python',
    'sql',
    'excel',
    'power bi',
    'tableau',
    'statistics',
    'machine learning',
    'pandas',
    'numpy',
    'spark',
    'etl',
    'analytics',
  ],
  marketing: [
    'seo',
    'social media',
    'content',
    'google analytics',
    'campaign',
    'copywriting',
    'email marketing',
    'brand',
    'crm',
  ],
  finance: [
    'accounting',
    'excel',
    'tally',
    'gst',
    'financial modelling',
    'audit',
    'taxation',
    'budgeting',
    'ifrs',
    'sap',
  ],
  design: [
    'figma',
    'ui',
    'ux',
    'wireframe',
    'prototype',
    'photoshop',
    'illustrator',
    'user research',
    'design system',
    'adobe',
  ],
  product: [
    'roadmap',
    'user stories',
    'agile',
    'scrum',
    'jira',
    'analytics',
    'stakeholder',
    'prd',
    'backlog',
    'okr',
  ],
  sales: [
    'crm',
    'lead generation',
    'negotiation',
    'pipeline',
    'b2b',
    'salesforce',
    'targets',
    'prospecting',
  ],
  hr: [
    'recruitment',
    'onboarding',
    'payroll',
    'hrms',
    'employee engagement',
    'labour law',
    'appraisal',
    'sourcing',
  ],
};

function detectRoleFamily(role: string): RoleFamily {
  const lower = role.toLowerCase();
  if (
    /\b(software|developer|engineer|sde|fullstack|frontend|backend|programmer|coder)\b/.test(lower)
  ) {
    if (/\b(data|ml|ai|analytics)\b/.test(lower)) return 'data';
    return 'software';
  }
  if (/\b(data|analyst|ml|ai|bi|business intelligence|statistic)\b/.test(lower)) return 'data';
  if (/\b(marketing|seo|content|brand|social media|growth)\b/.test(lower)) return 'marketing';
  if (/\b(finance|accounts|accountant|audit|tax|banking|ca|invest)\b/.test(lower)) return 'finance';
  if (/\b(design|ui|ux|graphic|product design)\b/.test(lower)) return 'design';
  if (/\b(product manager|product owner|product|associate product)\b/.test(lower)) return 'product';
  if (/\b(sales|business development|bd|account executive)\b/.test(lower)) return 'sales';
  if (/\b(hr|human resource|recruit|talent)\b/.test(lower)) return 'hr';
  return 'general';
}

interface NormalizedProject {
  title: string;
  description: string;
  tech: string[];
}

interface NormalizedExperience {
  title: string;
  organization: string;
  description: string;
}

const ACTION_VERBS = [
  'built',
  'developed',
  'led',
  'designed',
  'improved',
  'implemented',
  'managed',
  'created',
  'reduced',
  'increased',
  'automated',
  'analyzed',
  'launched',
  'optimized',
];

function parseSkills(value: unknown): string[] {
  const list = toStringList(value);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const skill of list) {
    const key = skill.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(skill);
    }
  }
  return out;
}

function parseProjects(value: unknown): NormalizedProject[] {
  if (!Array.isArray(value)) {
    const text = normalizeText(value);
    if (!text) return [];
    return [{ title: text.slice(0, 80), description: text, tech: [] }];
  }
  const projects: NormalizedProject[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (!text) continue;
      projects.push({ title: text.slice(0, 80), description: text, tech: [] });
    } else if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const title = normalizeText(record.title ?? record.name);
      const description = normalizeText(record.description ?? record.summary ?? record.details);
      const tech = toStringList(record.tech ?? record.technologies ?? record.stack);
      if (title || description) {
        projects.push({
          title: title || description.slice(0, 80),
          description: description || title,
          tech,
        });
      }
    }
  }
  return projects;
}

function parseExperience(value: unknown): NormalizedExperience[] {
  if (!Array.isArray(value)) {
    const text = normalizeText(value);
    if (!text) return [];
    return [{ title: text.slice(0, 80), organization: '', description: text }];
  }
  const experience: NormalizedExperience[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (!text) continue;
      experience.push({ title: text.slice(0, 80), organization: '', description: text });
    } else if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const title = normalizeText(record.title ?? record.role ?? record.position);
      const organization = normalizeText(record.company ?? record.organization ?? record.employer);
      const description = normalizeText(record.description ?? record.summary ?? record.details);
      if (title || organization || description) {
        experience.push({
          title: title || organization,
          organization,
          description: description || title,
        });
      }
    }
  }
  return experience;
}

export interface AtsResume {
  name: string;
  targetRole: string;
  contact: { email?: string; phone?: string };
  summary: string;
  skills: string[];
  projects: NormalizedProject[];
  experience: NormalizedExperience[];
  education: string[];
  sections: Array<{ heading: string; present: boolean }>;
  ats: {
    score: number;
    grade: 'A' | 'B' | 'C' | 'D';
    family: RoleFamily;
    keywordMatchPercent: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    improvements: string[];
  };
}

export function buildAtsResume(input: Record<string, unknown>): AtsResume {
  const name = normalizeText(input?.name);
  if (!name) {
    throw new Error('Name is required');
  }
  const targetRole = normalizeText(input.targetRole) || 'General Professional';
  const hasTargetRole = normalizeText(input.targetRole).length > 0;
  const email = normalizeText(input.email);
  const phone = normalizeText(input.phone);
  const skills = parseSkills(input.skills);
  const projects = parseProjects(input.projects);
  const experience = parseExperience(input.experience);
  const education = toStringList(input.education);
  const family = detectRoleFamily(targetRole);
  const keywords = family === 'general' ? [] : ROLE_KEYWORDS[family];

  const skillsText = skills.join(' ').toLowerCase();
  const allText = [
    skillsText,
    projects
      .map((project) => `${project.title} ${project.description} ${project.tech.join(' ')}`)
      .join(' '),
    experience.map((item) => `${item.title} ${item.organization} ${item.description}`).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const matchedKeywords = keywords.filter((keyword) => allText.includes(keyword));
  const missingKeywords = keywords.filter((keyword) => !skillsText.includes(keyword)).slice(0, 6);
  const keywordMatchPercent =
    keywords.length > 0 ? roundTo((matchedKeywords.length / keywords.length) * 100, 0) : 0;

  const impactText = [
    ...projects.map((project) => project.description),
    ...experience.map((item) => item.description),
  ].join(' ');
  const hasQuantifiedImpact = /\d/.test(impactText);
  const hasActionVerb = ACTION_VERBS.some((verb) =>
    new RegExp(`\\b${verb}\\b`, 'i').test(impactText),
  );

  let score = 20;
  if (hasTargetRole) score += 10;
  score += Math.min(skills.length, 10) * 2.5;
  if (keywords.length > 0) score += roundTo((matchedKeywords.length / keywords.length) * 15, 1);
  score += Math.min(projects.length, 3) * 5;
  score += Math.min(experience.length, 2) * 5;
  if (hasQuantifiedImpact) score += 5;
  if (hasActionVerb) score += 5;
  if (education.length > 0) score += 5;
  score = roundTo(clamp(score, 0, 100), 0);

  let grade: AtsResume['ats']['grade'] = 'D';
  if (score >= 85) {
    grade = 'A';
  } else if (score >= 70) {
    grade = 'B';
  } else if (score >= 50) {
    grade = 'C';
  }

  const improvements: string[] = [];
  if (!hasTargetRole) improvements.push('Add a clear target role so the resume can be tailored.');
  if (skills.length < 5)
    improvements.push(
      'List at least 5 relevant skills, starting with the ones in the job description.',
    );
  if (missingKeywords.length > 0) {
    improvements.push(`Add role-relevant keywords where true: ${missingKeywords.join(', ')}.`);
  }
  if (projects.length === 0)
    improvements.push('Add 1-2 projects with the problem, stack and measurable outcome.');
  if (experience.length === 0)
    improvements.push(
      'Add internships, freelance work or volunteering to show applied experience.',
    );
  if (!hasQuantifiedImpact)
    improvements.push(
      'Quantify impact with numbers, percentages or scale (for example, 30% faster, 500 users).',
    );
  if (!hasActionVerb)
    improvements.push(
      'Start bullet points with strong action verbs such as built, led or improved.',
    );
  if (improvements.length === 0)
    improvements.push(
      'Tailor the skills and summary keywords for each job description before applying.',
    );

  const summary =
    `${name} is a ${targetRole} candidate` +
    (skills.length > 0 ? ` skilled in ${skills.slice(0, 4).join(', ')}` : '') +
    (projects.length > 0
      ? ` with ${projects.length} project${projects.length > 1 ? 's' : ''}`
      : '') +
    '.';

  return {
    name,
    targetRole,
    contact: { ...(email ? { email } : {}), ...(phone ? { phone } : {}) },
    summary,
    skills,
    projects,
    experience,
    education,
    sections: [
      { heading: 'Summary', present: summary.length > 0 },
      { heading: 'Skills', present: skills.length > 0 },
      { heading: 'Projects', present: projects.length > 0 },
      { heading: 'Experience', present: experience.length > 0 },
      { heading: 'Education', present: education.length > 0 },
    ],
    ats: {
      score,
      grade,
      family,
      keywordMatchPercent,
      matchedKeywords,
      missingKeywords,
      improvements,
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderAtsResumeHtml(resume: AtsResume): string {
  if (!resume || typeof resume.name !== 'string' || !resume.name.trim()) {
    throw new Error('Name is required');
  }
  const name = escapeHtml(resume.name);
  const role = escapeHtml(resume.targetRole || '');
  const contact = [resume.contact?.email, resume.contact?.phone]
    .filter((value): value is string => Boolean(value && value.trim()))
    .map(escapeHtml)
    .join(' · ');
  const section = (heading: string, inner: string): string =>
    inner ? `<section>\n<h2>${escapeHtml(heading)}</h2>\n${inner}\n</section>` : '';

  const skills = resume.skills?.length
    ? `<ul>\n${resume.skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('\n')}\n</ul>`
    : '';
  const projects = resume.projects?.length
    ? resume.projects
        .map((project) => {
          const tech = project.tech?.length
            ? ` <span>(${project.tech.map(escapeHtml).join(', ')})</span>`
            : '';
          return `<article>\n<h3>${escapeHtml(project.title)}${tech}</h3>\n<p>${escapeHtml(project.description)}</p>\n</article>`;
        })
        .join('\n')
    : '';
  const experience = resume.experience?.length
    ? resume.experience
        .map((item) => {
          const org = item.organization ? ` — ${escapeHtml(item.organization)}` : '';
          return `<article>\n<h3>${escapeHtml(item.title)}${org}</h3>\n<p>${escapeHtml(item.description)}</p>\n</article>`;
        })
        .join('\n')
    : '';
  const education = resume.education?.length
    ? `<ul>\n${resume.education.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n')}\n</ul>`
    : '';

  const sections = [
    section('Summary', resume.summary ? `<p>${escapeHtml(resume.summary)}</p>` : ''),
    section('Skills', skills),
    section('Projects', projects),
    section('Experience', experience),
    section('Education', education),
  ]
    .filter(Boolean)
    .join('\n');

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${name} - ${role}</title>`,
    '<style>body{font-family:Arial,Helvetica,sans-serif;max-width:800px;margin:32px auto;padding:0 16px;color:#111;line-height:1.45}h1{margin:0 0 4px;font-size:28px}h2{font-size:16px;margin:24px 0 8px;border-bottom:1px solid #999;padding-bottom:4px}h3{font-size:14px;margin:12px 0 4px}p{margin:4px 0}ul{margin:4px 0;padding-left:20px}</style>',
    '</head>',
    '<body>',
    '<header>',
    `<h1>${name}</h1>`,
    `<p>${role}</p>`,
    contact ? `<p>${contact}</p>` : '',
    '</header>',
    sections,
    '</body>',
    '</html>',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

export interface CoverLetter {
  name: string;
  company: string;
  role: string;
  recipient: string;
  subject: string;
  date: string;
  body: string[];
  wordCount: number;
  tips: string[];
}

export function buildCoverLetter(
  input: Record<string, unknown>,
  options: { now?: Date } = {},
): CoverLetter {
  const resume = buildAtsResume(input);
  const company = normalizeText(input?.company ?? input?.organization ?? input?.employer);
  if (!company) {
    throw new Error('Company is required');
  }
  const role = normalizeText(input?.role) || resume.targetRole;
  const recipient = normalizeText(input?.hiringManager ?? input?.recipient) || 'Hiring Manager';
  const skills = resume.skills.slice(0, 5);
  const project = resume.projects[0];
  const experience = resume.experience[0];
  const highlight = project
    ? `In my ${project.title} project, ${project.description.replace(/[.\s]+$/, '')}.`
    : experience
      ? `In my role as ${experience.title}${
          experience.organization ? ` at ${experience.organization}` : ''
        }, ${experience.description.replace(/[.\s]+$/, '')}.`
      : '';
  const proof = [
    skills.length > 0 ? `My core skills include ${skills.join(', ')}.` : '',
    highlight,
    resume.ats.matchedKeywords.length > 0
      ? `I bring hands-on experience with ${resume.ats.matchedKeywords.slice(0, 5).join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const paragraphs = [
    `I am writing to apply for the ${role} role at ${company}. ${resume.summary}`,
    proof,
    `I would welcome the opportunity to discuss how I can contribute to ${company}. Thank you for your time and consideration.`,
  ].filter((paragraph) => paragraph.trim().length > 0);
  const body = [`Dear ${recipient},`, ...paragraphs, 'Sincerely,', resume.name];
  const wordCount = body.join(' ').split(/\s+/).filter(Boolean).length;
  const tips: string[] = [];
  if (resume.ats.missingKeywords.length > 0) {
    tips.push(
      `Mention these role keywords only where true: ${resume.ats.missingKeywords.join(', ')}.`,
    );
  }
  if (!project && !experience) {
    tips.push('Add one project or internship so the letter can cite concrete proof.');
  }
  if (tips.length === 0) {
    tips.push('Add one company-specific reason for applying before sending.');
  }
  return {
    name: resume.name,
    company,
    role,
    recipient,
    subject: `Application for ${role} at ${company}`,
    date: (options.now ?? new Date()).toISOString().slice(0, 10),
    body,
    wordCount,
    tips,
  };
}

interface InterviewQuestion {
  id: string;
  type: 'hr' | 'technical';
  question: string;
  tips: string[];
  modelAnswer: string;
}

export interface MockInterview {
  role: string;
  mode: 'hr' | 'technical' | 'mixed';
  family: RoleFamily;
  questions: InterviewQuestion[];
  preparationTips: string[];
}

const HR_QUESTIONS: Omit<InterviewQuestion, 'id' | 'type'>[] = [
  {
    question: 'Tell me about yourself.',
    tips: ['Use present-past-future structure', 'Keep it under 90 seconds', 'Connect to the role'],
    modelAnswer:
      'I am a final-year student focused on this domain. I built two relevant projects where I owned the core implementation, completed an internship where I shipped a measurable improvement, and I am now looking to apply those skills in this role.',
  },
  {
    question: 'What is your greatest strength and a weakness you are working on?',
    tips: ['Pick a role-relevant strength', 'Show a real weakness plus the concrete fix'],
    modelAnswer:
      'My strength is breaking ambiguous problems into small testable steps. My weakness was public speaking, so I joined a weekly presentation club and now lead project demos confidently.',
  },
  {
    question: 'Why do you want to work with our company?',
    tips: [
      'Mention the company product or values',
      'Link your skills to their work',
      'Avoid generic praise',
    ],
    modelAnswer:
      'I have used your product and admire the problem you are solving. My work on similar projects matches your team’s stack, and I want to learn from a team that ships quickly with high quality.',
  },
  {
    question: 'Describe a time you handled a conflict in a team.',
    tips: ['Use STAR format', 'Focus on the resolution and what you learned'],
    modelAnswer:
      'During a hackathon my teammate and I disagreed on scope. I proposed a short call, we listed must-haves versus nice-to-haves, agreed on a cut-off, and delivered a working demo on time. I learned to align on constraints early.',
  },
  {
    question: 'Where do you see yourself in five years?',
    tips: ['Show ambition that fits the company', 'Emphasize growth in skills and ownership'],
    modelAnswer:
      'In five years I want to be a trusted specialist who owns end-to-end outcomes, mentors juniors and contributes to architecture decisions, while staying hands-on with the technology.',
  },
  {
    question: 'Tell me about a failure and what you learned from it.',
    tips: ['Own the mistake', 'Show the process change you made afterwards'],
    modelAnswer:
      'I underestimated testing time in a project and missed a deadline. I now break work into smaller milestones with buffer time and review risks early, which helped me deliver the next project ahead of schedule.',
  },
  {
    question: 'How do you handle tight deadlines and multiple priorities?',
    tips: ['Mention prioritization framework', 'Show communication with stakeholders'],
    modelAnswer:
      'I list tasks by impact and deadline, confirm priorities with my manager, timebox deep work, and communicate blockers early instead of silently slipping.',
  },
  {
    question: 'Why should we hire you?',
    tips: ['Summarize fit in three points', 'Back each point with evidence'],
    modelAnswer:
      'I bring the required technical skills backed by projects, I learn quickly from feedback, and I communicate clearly in teams, so I can contribute from the first sprint.',
  },
];

const TECHNICAL_QUESTIONS: Record<
  Exclude<RoleFamily, 'general'>,
  Omit<InterviewQuestion, 'id' | 'type'>[]
> = {
  software: [
    {
      question:
        'Explain the difference between an array and a linked list. When would you choose each?',
      tips: ['Compare access, insertion and memory', 'Give a real use case'],
      modelAnswer:
        'Arrays give O(1) random access and better cache locality but costly middle inserts. Linked lists give O(1) inserts when the node is known and dynamic size but O(n) access, so use them for frequent inserts or queue-like structures.',
    },
    {
      question: 'How would you detect a cycle in a linked list?',
      tips: ['Mention Floyd’s tortoise and hare', 'State complexity'],
      modelAnswer:
        'Use two pointers moving one and two steps at a time. If they meet there is a cycle; if the fast pointer reaches null there is none. It runs in O(n) time and O(1) space.',
    },
    {
      question: 'What happens when you type a URL into a browser?',
      tips: ['Cover DNS, TCP/TLS, HTTP and rendering', 'Keep it structured'],
      modelAnswer:
        'The browser resolves the host via DNS, opens a TCP connection with TLS, sends an HTTP request, receives the response, then parses HTML and fetches subresources to build and paint the page.',
    },
    {
      question: 'Explain the difference between SQL and NoSQL databases.',
      tips: ['Talk about schema, scaling and consistency', 'Mention a suitable use case'],
      modelAnswer:
        'SQL databases use fixed schemas, joins and ACID transactions, ideal for relational financial data. NoSQL databases relax schema and scale horizontally with eventual consistency, useful for high-volume documents, caches or event data.',
    },
    {
      question: 'What is the difference between a process and a thread?',
      tips: ['Memory space', 'Context switching cost'],
      modelAnswer:
        'A process has its own memory space and resources, while threads share memory within a process and are cheaper to create and switch. Isolation is stronger between processes.',
    },
    {
      question: 'How would you optimize a slow API endpoint?',
      tips: ['Measure first', 'Mention indexes, caching and payload size'],
      modelAnswer:
        'Profile the endpoint, fix N+1 queries with eager loading and indexes, cache hot reads, paginate large responses, and move slow work to background jobs. Re-measure after each change.',
    },
    {
      question: 'Explain the SOLID principles with one example.',
      tips: ['Pick two principles and give concrete examples', 'Keep it practical'],
      modelAnswer:
        'Single Responsibility means one reason to change, such as separating email formatting from sending. Dependency Inversion means depending on an interface like a payment gateway so tests can swap a fake implementation.',
    },
    {
      question: 'How do you debug a bug that only appears in production?',
      tips: ['Logging and observability', 'Reproduce with data', 'Rollback safety'],
      modelAnswer:
        'Check logs, metrics and traces to locate the failure, reproduce with production-like data, add a failing test, and ship a targeted fix. If impact is high, roll back first and investigate afterwards.',
    },
  ],
  data: [
    {
      question: 'How do you handle missing values in a dataset?',
      tips: ['Explain when to drop versus impute', 'Mention leakage risk'],
      modelAnswer:
        'First understand why values are missing. Drop rows or columns only when missingness is small and random; otherwise impute with median/mode or a model, and fit imputers inside cross-validation to avoid leakage.',
    },
    {
      question: 'What is overfitting and how do you prevent it?',
      tips: ['Train vs validation gap', 'Regularization and data'],
      modelAnswer:
        'Overfitting is when a model memorizes training noise and performs poorly on unseen data. Prevent it with more data, simpler models, regularization, early stopping and cross-validation.',
    },
    {
      question: 'Explain precision and recall with an example.',
      tips: ['Define both', 'Use a spam or fraud example'],
      modelAnswer:
        'Precision is how many predicted positives are correct; recall is how many actual positives were found. In fraud detection, high recall catches more fraud but may create false alerts, so choose based on the cost of each error.',
    },
    {
      question: 'Write a SQL query to find the second highest salary.',
      tips: ['Mention OFFSET or DENSE_RANK', 'Handle ties'],
      modelAnswer:
        'Use SELECT DISTINCT salary FROM employees ORDER BY salary DESC OFFSET 1 LIMIT 1, or use DENSE_RANK() OVER (ORDER BY salary DESC) and filter rank = 2 so ties are handled cleanly.',
    },
    {
      question: 'What is the difference between a left join and an inner join?',
      tips: ['Rows retained', 'NULL handling'],
      modelAnswer:
        'An inner join keeps only matching rows from both tables. A left join keeps every row from the left table and fills unmatched right columns with NULL, which is useful for finding missing relationships.',
    },
    {
      question: 'How would you explain an A/B test result to a non-technical stakeholder?',
      tips: ['Focus on lift and confidence', 'Mention sample size'],
      modelAnswer:
        'We tested two versions on similar user groups. Version B improved conversion from 10% to 11.2%, a 12% relative lift, and the result is statistically significant, so rolling it out is expected to help while we keep monitoring.',
    },
  ],
  marketing: [
    {
      question: 'How would you plan a social media campaign for a new product with a small budget?',
      tips: ['Define goal and audience', 'Channel mix and measurement'],
      modelAnswer:
        'Define one goal such as sign-ups, identify the core audience, pick two channels where they are active, create a content calendar with clear hooks, seed a small paid test, and double down on the best-performing creative based on CTR and conversions.',
    },
    {
      question: 'What metrics matter for content marketing?',
      tips: ['Funnel metrics', 'Not just vanity metrics'],
      modelAnswer:
        'Track traffic, engagement, scroll depth, conversion rate and cost per lead. Views alone are vanity; tie content to pipeline or sign-ups.',
    },
    {
      question: 'How would you improve a landing page with low conversion?',
      tips: ['Message match', 'Clarity and trust'],
      modelAnswer:
        'Check that the headline matches the ad promise, make the value proposition obvious in five seconds, simplify the form, add social proof and test one change at a time.',
    },
    {
      question: 'Explain SEO basics for a new website.',
      tips: ['On-page, technical and backlinks'],
      modelAnswer:
        'Target relevant keywords in titles and headings, write helpful content, keep pages fast and mobile-friendly, submit a sitemap, and earn quality backlinks over time.',
    },
  ],
  finance: [
    {
      question: 'Explain the three financial statements and how they connect.',
      tips: ['Income statement, balance sheet, cash flow', 'Link net profit and cash'],
      modelAnswer:
        'The income statement shows revenue and expenses over a period, the balance sheet shows assets, liabilities and equity at a point in time, and the cash flow statement reconciles operating, investing and financing cash. Net profit flows to retained earnings and cash.',
    },
    {
      question: 'What is GST and how does input tax credit work?',
      tips: ['Destination-based tax', 'Credit mechanism'],
      modelAnswer:
        'GST is a destination-based indirect tax on supply of goods and services. Businesses collect output GST and claim input tax credit for GST paid on purchases, remitting only the net difference.',
    },
    {
      question: 'How would you analyse whether a company can repay a loan?',
      tips: ['Ratios', 'Cash flow'],
      modelAnswer:
        'Review debt-to-equity, interest coverage, current ratio and operating cash flow trends, check repayment schedule against projected cash flows, and assess industry and management risk.',
    },
    {
      question: 'What is depreciation and why does it matter?',
      tips: ['Accounting allocation', 'Tax and profit impact'],
      modelAnswer:
        'Depreciation allocates the cost of a fixed asset over its useful life. It reduces reported profit while being a non-cash expense, and different tax rules may allow different depreciation rates.',
    },
  ],
  design: [
    {
      question: 'Walk me through your design process for a mobile app screen.',
      tips: ['Research to iteration', 'User testing'],
      modelAnswer:
        'Clarify the user goal, review constraints, sketch flows, build wireframes, turn them into high-fidelity screens with a consistent design system, then test with users and iterate based on task success and feedback.',
    },
    {
      question: 'How do you use feedback from stakeholders without losing user focus?',
      tips: ['Ask about the underlying problem', 'Use evidence'],
      modelAnswer:
        'I ask what user problem the feedback addresses, map it to research findings, and propose options with trade-offs. If opinions conflict, I suggest a small usability test to decide.',
    },
    {
      question: 'What is the difference between UX and UI?',
      tips: ['Structure versus surface', 'How they work together'],
      modelAnswer:
        'UX covers the overall flow, research and usability of the experience. UI covers the visual and interactive layer such as layout, typography, colour and components. Strong products need both.',
    },
    {
      question: 'How do you ensure accessibility in your designs?',
      tips: ['Contrast, touch targets, labels'],
      modelAnswer:
        'Use sufficient colour contrast, readable font sizes, clear focus states, touch targets of at least 44px, descriptive labels and never rely on colour alone to convey meaning.',
    },
  ],
  product: [
    {
      question: 'How would you prioritise a backlog with limited engineering time?',
      tips: ['Impact versus effort', 'Tie to goals'],
      modelAnswer:
        'Clarify the goal and score items by user impact, business value, confidence and effort. Pick the smallest set that moves the key metric, and communicate what is intentionally deferred.',
    },
    {
      question: 'How do you define success for a new feature?',
      tips: ['Metric, target, guardrail'],
      modelAnswer:
        'Define a primary metric tied to user value, a target and timeframe, plus guardrail metrics to catch regressions. For example, activation rate up 5% within a month while support tickets stay flat.',
    },
    {
      question: 'Tell me how you would gather user requirements for a new product.',
      tips: ['Interviews and observation', 'Avoid leading questions'],
      modelAnswer:
        'Run problem interviews with target users, observe their current workflow, look for repeated pain points, and write user stories with clear acceptance criteria before proposing solutions.',
    },
    {
      question: 'How do you work with engineers when scope changes mid-sprint?',
      tips: ['Transparent trade-offs', 'Protect quality'],
      modelAnswer:
        'Bring the new information to the team, explain the business reason, and ask for options on what to swap out. Decide together what to cut so quality and the sprint goal stay realistic.',
    },
  ],
  sales: [
    {
      question: 'How do you handle a prospect who says the price is too high?',
      tips: ['Clarify the objection', 'Value before discount'],
      modelAnswer:
        'Ask what they are comparing against, reinforce the measurable value and ROI, and explore scope options before discounting. If budget is genuinely limited, offer a smaller plan rather than cutting price.',
    },
    {
      question: 'Walk me through your sales pipeline process.',
      tips: ['Prospecting to close', 'CRM discipline'],
      modelAnswer:
        'I prospect based on ideal customer fit, qualify with budget, authority, need and timeline, run discovery demos focused on pain, send clear proposals, and track follow-ups in CRM with next steps dated.',
    },
    {
      question: 'How do you build trust with a new customer?',
      tips: ['Listening', 'Follow-through'],
      modelAnswer:
        'I ask about their goals, listen more than I pitch, set realistic expectations, and do what I promised on time. Consistent follow-up and honest answers build trust faster than discounts.',
    },
    {
      question: 'How do you recover a deal that has gone quiet?',
      tips: ['Diagnose reason', 'New value or next step'],
      modelAnswer:
        'Send a short, specific follow-up referencing their goal, ask if priorities changed, offer a relevant case study, and propose two concrete time slots for the next step.',
    },
  ],
  hr: [
    {
      question: 'How would you screen candidates for a role fairly?',
      tips: ['Structured criteria', 'Bias reduction'],
      modelAnswer:
        'Use the same structured rubric for every candidate based on role requirements, ask consistent behavioural questions, score independently before discussion, and focus on evidence rather than gut feel.',
    },
    {
      question: 'How do you handle an employee grievance?',
      tips: ['Listen, document, confidentiality', 'Policy and follow-up'],
      modelAnswer:
        'Listen without judgement, document facts, explain confidentiality and the process, check company policy, involve the right stakeholders, and follow up with the employee on the outcome and support.',
    },
    {
      question: 'What makes an effective onboarding programme?',
      tips: ['First week clarity', 'Buddy and check-ins'],
      modelAnswer:
        'Cover role expectations, tools, team introductions and culture in the first week, assign a buddy, set 30-60-90 day goals, and schedule regular check-ins to catch gaps early.',
    },
    {
      question: 'How would you improve employee retention?',
      tips: ['Engagement data', 'Growth and recognition'],
      modelAnswer:
        'Use exit and engagement data to find root causes, improve manager feedback and career paths, recognise good work consistently, and act on workload or role-fit issues before they become resignations.',
    },
  ],
};

export function buildMockInterview(input: Record<string, unknown>): MockInterview {
  const role = normalizeText(input?.role);
  if (!role) {
    throw new Error('Role is required');
  }
  const rawMode = normalizeText(input.mode).toLowerCase();
  let mode: MockInterview['mode'] = 'mixed';
  if (rawMode === 'hr') {
    mode = 'hr';
  } else if (rawMode === 'technical') {
    mode = 'technical';
  }
  const count = Math.floor(clamp(Number(input.count) || 8, 3, 15));
  const family = detectRoleFamily(role);
  const technicalBank =
    family === 'general' ? TECHNICAL_QUESTIONS.software : TECHNICAL_QUESTIONS[family];

  const technical: InterviewQuestion[] = technicalBank.map((item, index) => ({
    ...item,
    id: `tech-${index + 1}`,
    type: 'technical',
    question: index === 0 ? `${item.question} (for a ${role})` : item.question,
  }));
  const hr: InterviewQuestion[] = HR_QUESTIONS.map((item, index) => ({
    ...item,
    id: `hr-${index + 1}`,
    type: 'hr',
  }));

  const seed = `${role}|${mode}`;
  const shuffledTech = seededShuffle(technical, `${seed}|tech`);
  const shuffledHr = seededShuffle(hr, `${seed}|hr`);
  const questions: InterviewQuestion[] = [];

  if (mode === 'hr') {
    questions.push(...shuffledHr.slice(0, count));
  } else if (mode === 'technical') {
    questions.push(...shuffledTech.slice(0, count));
    if (questions.length < count) {
      questions.push(...shuffledHr.slice(0, count - questions.length));
    }
  } else {
    const techCount = Math.ceil(count / 2);
    for (let i = 0; i < count; i += 1) {
      if (i % 2 === 0 && questions.filter((q) => q.type === 'technical').length < techCount) {
        const next = shuffledTech.find((q) => !questions.includes(q));
        if (next) questions.push(next);
      } else {
        const next = shuffledHr.find((q) => !questions.includes(q));
        if (next) questions.push(next);
      }
    }
    const used = new Set(questions.map((q) => q.id));
    for (const item of [...shuffledTech, ...shuffledHr]) {
      if (questions.length >= count) break;
      if (!used.has(item.id)) {
        questions.push(item);
        used.add(item.id);
      }
    }
  }

  return {
    role,
    mode,
    family,
    questions,
    preparationTips: [
      'Answer with the STAR method: Situation, Task, Action, Result.',
      'Keep each answer to 60-90 seconds and quantify results where possible.',
      'Prepare two thoughtful questions for the interviewer about the team and role.',
    ],
  };
}
