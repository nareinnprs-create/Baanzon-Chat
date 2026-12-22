import { CommerceError, requireString, type IndiaStore } from './errors';

export interface IndiaTemplateField {
  key: string;
  label: string;
  required?: boolean;
  placeholder?: string;
}

export interface IndiaTemplate {
  id: string;
  title: string;
  category: string;
  role: string;
  description: string;
  tags: string[];
  fields: IndiaTemplateField[];
  body: string;
}

function field(
  key: string,
  label: string,
  placeholder?: string,
  required = true,
): IndiaTemplateField {
  return placeholder ? { key, label, required, placeholder } : { key, label, required };
}

export const INDIA_TEMPLATES: IndiaTemplate[] = [
  /* Student */
  {
    id: 'student-assignment',
    title: 'College Assignment Cover & Answer Sheet',
    category: 'student',
    role: 'Student',
    description: 'Structured assignment write-up with cover details, introduction and references.',
    tags: ['assignment', 'college', 'submission', 'student'],
    fields: [
      field('studentName', 'Student Name'),
      field('rollNumber', 'Roll Number'),
      field('college', 'College / University'),
      field('course', 'Course & Semester'),
      field('subject', 'Subject'),
      field('topic', 'Assignment Topic'),
      field('submissionDate', 'Submission Date'),
      field('wordCount', 'Word Count', '1500'),
    ],
    body: `ASSIGNMENT
Subject: {{subject}}
Topic: {{topic}}

Submitted by: {{studentName}} (Roll No. {{rollNumber}})
Course: {{course}}
College: {{college}}
Submission date: {{submissionDate}}
Word count: {{wordCount}}

1. Introduction
Introduce {{topic}} and state why it matters in the context of {{subject}}. Define the scope and key terms.

2. Main Discussion
2.1 Background and context
2.2 Key arguments with Indian examples and data
2.3 Analysis and comparison of viewpoints

3. Case Study / Application
Apply the concepts of {{topic}} to a real Indian scenario relevant to {{course}}.

4. Conclusion
Summarise the key findings and state the takeaway for {{subject}}.

References (APA 7th)
1. Author, A. (Year). Title of work. Publisher.
2. Government of India. (Year). Report title. Ministry/Department.`,
  },
  {
    id: 'student-lab-report',
    title: 'Science Lab Report',
    category: 'student',
    role: 'Student',
    description:
      'Aim, apparatus, procedure, observations, calculations and conclusion for science labs.',
    tags: ['lab', 'experiment', 'science', 'report'],
    fields: [
      field('studentName', 'Student Name'),
      field('experiment', 'Experiment Title'),
      field('date', 'Date of Experiment'),
      field('aim', 'Aim'),
      field('apparatus', 'Apparatus / Materials'),
      field('procedure', 'Procedure Summary'),
      field('observations', 'Observations'),
      field('result', 'Result / Conclusion'),
    ],
    body: `LAB REPORT

Name: {{studentName}}
Date: {{date}}
Experiment: {{experiment}}

Aim: {{aim}}

Apparatus / Materials:
{{apparatus}}

Procedure:
{{procedure}}

Observations:
{{observations}}

Calculations:
Show all formula substitutions, units and error analysis.

Result / Conclusion:
{{result}}

Precautions:
1. Handle apparatus and chemicals as instructed by the lab supervisor.
2. Record readings at eye level and repeat each reading for accuracy.`,
  },
  {
    id: 'student-seminar-report',
    title: 'Seminar Report & Presentation Outline',
    category: 'student',
    role: 'Student',
    description: 'Seminar report with abstract, slide plan and viva-ready summary.',
    tags: ['seminar', 'presentation', 'slides', 'student'],
    fields: [
      field('studentName', 'Student Name'),
      field('topic', 'Seminar Topic'),
      field('department', 'Department'),
      field('guide', 'Guide / Faculty'),
      field('duration', 'Presentation Duration', '15 minutes'),
    ],
    body: `SEMINAR REPORT
Topic: {{topic}}
Presented by: {{studentName}}, {{department}}
Guide: {{guide}}
Duration: {{duration}}

Abstract
A concise summary of {{topic}} covering the problem, approach and outcomes.

1. Introduction
Background, motivation and relevance of {{topic}} in the Indian context.

2. Literature Review
Key papers, standards and recent developments.

3. Methodology / Architecture
Explain the working principle, tools and design decisions.

4. Results & Discussion
Present findings, advantages, limitations and cost considerations in INR.

5. Conclusion & Future Scope
Summarise the contribution and list next steps.

Slide Plan
Slide 1: Title, name, department, guide
Slide 2: Agenda
Slide 3-4: Problem statement and motivation
Slide 5-7: Core content for {{topic}}
Slide 8: Results and comparison
Slide 9: Conclusion and references`,
  },
  {
    id: 'student-exam-revision',
    title: 'Exam Revision Timetable',
    category: 'student',
    role: 'Student',
    description: 'Day-wise revision plan with topics, practice tests and buffer time.',
    tags: ['exam', 'timetable', 'revision', 'study'],
    fields: [
      field('studentName', 'Student Name'),
      field('exam', 'Exam Name'),
      field('daysLeft', 'Days Left'),
      field('subjects', 'Subjects to Cover'),
      field('dailyHours', 'Study Hours per Day', '4'),
    ],
    body: `EXAM REVISION PLAN
Student: {{studentName}}
Exam: {{exam}}
Days left: {{daysLeft}}
Study hours per day: {{dailyHours}}

Subjects to cover: {{subjects}}

Daily Template
- 30 min: Recall previous day's formulas and definitions
- {{dailyHours}} hrs: New topic revision (40 min focus + 10 min break)
- 30 min: Solve previous year questions
- 20 min: Error log review

Weekly Plan
Week 1: Cover core concepts and notes for all subjects
Week 2: Practice numericals, diagrams and past papers
Week 3: Full-length mock tests under exam conditions
Final days: Revise weak areas, formula sheet and sleep schedule

Rules
1. Revise each subject twice before the exam.
2. Mark every wrong answer in an error log and revisit it on Sunday.
3. Keep one buffer day for missed topics.`,
  },
  /* Medical */
  {
    id: 'medical-case-presentation',
    title: 'Medical Case Presentation',
    category: 'medical',
    role: 'Medical Student',
    description: 'Standard history, examination, investigations, diagnosis and management format.',
    tags: ['case', 'presentation', 'clinical', 'medical'],
    fields: [
      field('patientAge', 'Patient Age'),
      field('patientSex', 'Patient Sex'),
      field('chiefComplaint', 'Chief Complaint'),
      field('history', 'History of Presenting Illness'),
      field('examination', 'Examination Findings'),
      field('investigations', 'Investigations'),
      field('diagnosis', 'Provisional / Final Diagnosis'),
      field('management', 'Management Plan'),
    ],
    body: `CASE PRESENTATION

Demographics: {{patientAge}} year old, {{patientSex}}
Chief complaint: {{chiefComplaint}}

History of presenting illness:
{{history}}

Past history, medications and allergies:
Include comorbidities, drug history and family/social history.

General and systemic examination:
{{examination}}

Investigations:
{{investigations}}

Diagnosis:
{{diagnosis}}

Management plan:
{{management}}

Discussion
- Differential diagnoses considered and why excluded
- Evidence-based guideline used
- Follow-up and patient counselling points`,
  },
  {
    id: 'medical-journal-club',
    title: 'Journal Club Critical Appraisal',
    category: 'medical',
    role: 'Medical Student',
    description: 'Critically appraise a clinical study with PICO and Indian applicability.',
    tags: ['journal', 'research', 'critical-appraisal', 'medical'],
    fields: [
      field('paperTitle', 'Paper Title'),
      field('journal', 'Journal & Year'),
      field('studyDesign', 'Study Design'),
      field('pico', 'PICO Question'),
      field('keyFindings', 'Key Findings'),
      field('limitations', 'Limitations'),
    ],
    body: `JOURNAL CLUB APPRAISAL
Paper: {{paperTitle}}
Journal & Year: {{journal}}
Study design: {{studyDesign}}

PICO Question
{{pico}}

Summary of Methods
Participants, setting, intervention/comparator and outcomes.

Key Findings
{{keyFindings}}

Critical Appraisal
- Was the sample size and power adequate?
- Were confounders and bias addressed?
- Are the results statistically and clinically significant?
- Limitations: {{limitations}}

Applicability to Indian Practice
Cost in INR, availability of drugs/devices and feasibility in a tertiary or district hospital setting.

Take-home Message
One sentence clinical implication for residents.`,
  },
  {
    id: 'medical-patient-handout',
    title: 'Patient Discharge & Counselling Handout',
    category: 'medical',
    role: 'Medical Student',
    description:
      'Plain-language discharge instructions in English with space for local language notes.',
    tags: ['patient', 'discharge', 'counselling', 'handout'],
    fields: [
      field('patientName', 'Patient Name'),
      field('diagnosis', 'Diagnosis'),
      field('medicines', 'Medicines & Dosage'),
      field('dietAdvice', 'Diet Advice'),
      field('warningSigns', 'Warning Signs'),
      field('followUpDate', 'Follow-up Date'),
    ],
    body: `PATIENT DISCHARGE HANDOUT
Patient: {{patientName}}
Diagnosis: {{diagnosis}}

Your medicines
{{medicines}}
Take medicines exactly as written. Do not stop early without asking your doctor.

Diet and activity
{{dietAdvice}}

Return to hospital immediately if you notice:
{{warningSigns}}

Next appointment: {{followUpDate}}
Carry your prescriptions, reports and this handout.

Local language notes / स्थानीय भाषा में निर्देश:
(Write or translate key instructions for the patient's family.)`,
  },
  /* Engineering */
  {
    id: 'engineering-lab-record',
    title: 'Engineering Lab Record',
    category: 'engineering',
    role: 'Engineering Student',
    description: 'Engineering experiment record with circuit/program, readings and error analysis.',
    tags: ['engineering', 'lab', 'record', 'experiment'],
    fields: [
      field('studentName', 'Student Name'),
      field('subject', 'Lab Subject'),
      field('experimentNo', 'Experiment Number'),
      field('experimentTitle', 'Experiment Title'),
      field('apparatus', 'Apparatus / Software'),
      field('procedure', 'Procedure'),
      field('observations', 'Observation Table'),
      field('conclusion', 'Result & Conclusion'),
    ],
    body: `ENGINEERING LAB RECORD
Name: {{studentName}}
Subject: {{subject}}
Experiment No.: {{experimentNo}}
Title: {{experimentTitle}}

Apparatus / Software
{{apparatus}}

Theory
Brief theory, governing equations and assumptions.

Procedure
{{procedure}}

Observation Table
{{observations}}

Sample Calculation
Show one full calculation with units and percentage error.

Result & Conclusion
{{conclusion}}

Signature of Faculty: ____________________   Date: ____________`,
  },
  {
    id: 'engineering-viva-prep',
    title: 'Engineering Viva Preparation Sheet',
    category: 'engineering',
    role: 'Engineering Student',
    description: 'Topic-wise viva questions, answers and common traps for project or lab viva.',
    tags: ['viva', 'engineering', 'project', 'questions'],
    fields: [
      field('projectTitle', 'Project / Experiment Title'),
      field('technology', 'Core Technology'),
      field('components', 'Key Components / Modules'),
      field('application', 'Application / Use Case'),
    ],
    body: `VIVA PREPARATION SHEET
Project: {{projectTitle}}
Core technology: {{technology}}
Key components: {{components}}
Application: {{application}}

Top 10 Questions to Prepare
1. What problem does {{projectTitle}} solve and for whom?
2. Why did you choose {{technology}} over alternatives?
3. Explain the role of each key component: {{components}}.
4. What are the input, process and output stages?
5. What are the design constraints and trade-offs?
6. How did you test the system and what were the results?
7. What are the failure modes and safety considerations?
8. What is the estimated cost in INR for a prototype?
9. How does it apply to {{application}} in India?
10. What would you improve in the next version?

Answer Tip
For each question, prepare a 20-second answer, one diagram and one concrete example from your work.`,
  },
  {
    id: 'engineering-project-synopsis',
    title: 'Final Year Project Synopsis',
    category: 'engineering',
    role: 'Engineering Student',
    description: 'Synopsis with objectives, methodology, timeline and expected outcomes.',
    tags: ['project', 'synopsis', 'engineering', 'final-year'],
    fields: [
      field('projectTitle', 'Project Title'),
      field('studentNames', 'Student Names'),
      field('guide', 'Project Guide'),
      field('problem', 'Problem Statement'),
      field('objectives', 'Objectives'),
      field('methodology', 'Methodology'),
      field('duration', 'Duration', '6 months'),
    ],
    body: `PROJECT SYNOPSIS
Title: {{projectTitle}}
Students: {{studentNames}}
Guide: {{guide}}
Duration: {{duration}}

1. Problem Statement
{{problem}}

2. Objectives
{{objectives}}

3. Methodology
{{methodology}}

4. System Architecture / Block Diagram
Describe modules, data flow and interfaces. Attach diagram separately.

5. Tools & Technologies
List hardware, software, libraries and Indian datasets used.

6. Expected Outcomes
Working prototype, test results, documentation and publication scope.

7. Timeline
Month 1-2: Literature survey and requirement finalisation
Month 3: Design and component procurement
Month 4-5: Implementation and testing
Month 6: Report, demo and viva preparation

8. References
List at least 8 recent IEEE/Springer papers and standards.`,
  },
  /* Research */
  {
    id: 'research-thesis-chapter',
    title: 'Thesis Chapter Draft',
    category: 'research',
    role: 'Researcher',
    description:
      'Structured thesis chapter with introduction, review, method, results and discussion.',
    tags: ['thesis', 'chapter', 'phd', 'research'],
    fields: [
      field('chapterTitle', 'Chapter Title'),
      field('thesisTopic', 'Thesis Topic'),
      field('chapterNumber', 'Chapter Number'),
      field('methodology', 'Methodology Used'),
      field('findings', 'Key Findings'),
    ],
    body: `CHAPTER {{chapterNumber}}: {{chapterTitle}}

1. Introduction
Introduce the chapter's focus within the thesis on {{thesisTopic}}. State the research question and chapter objectives.

2. Review of Related Literature
Synthesise prior work from Indian and international journals. Identify the gap addressed in this chapter.

3. Methodology
{{methodology}}

4. Results and Analysis
{{findings}}
Present tables/figures with captions, sample size and statistical tests where applicable.

5. Discussion
Interpret the results against existing literature, note limitations and validity threats.

6. Conclusion
Summarise the chapter's contribution and link to Chapter {{chapterNumber}} follow-up.

References
Use the university's required style (APA/IEEE) consistently.`,
  },
  {
    id: 'research-literature-matrix',
    title: 'Literature Review Matrix',
    category: 'research',
    role: 'Researcher',
    description: 'Comparison matrix of papers with method, sample, findings and gap.',
    tags: ['literature', 'matrix', 'review', 'research'],
    fields: [
      field('researchTopic', 'Research Topic'),
      field('databases', 'Databases Searched', 'Google Scholar, Scopus, Shodhganga'),
      field('yearRange', 'Year Range', '2018-2026'),
      field('papers', 'Papers to Include'),
    ],
    body: `LITERATURE REVIEW MATRIX
Topic: {{researchTopic}}
Databases searched: {{databases}}
Year range: {{yearRange}}

Matrix Columns
| Paper (Author, Year) | Context / Region | Method | Sample / Data | Key Findings | Limitation / Gap |
| --- | --- | --- | --- | --- | --- |

Papers to include:
{{papers}}

Synthesis Notes
- Themes that appear across multiple papers:
- Contradictory findings and possible reasons:
- Methodological gaps in Indian studies:
- Research gap addressed by this study:

Search String Used
("{{researchTopic}}") AND (India OR Indian) AND ({{yearRange}})`,
  },
  {
    id: 'research-ethics-application',
    title: 'Research Ethics Committee Application',
    category: 'research',
    role: 'Researcher',
    description: 'Ethics application covering participants, consent, risks and data protection.',
    tags: ['ethics', 'irb', 'research', 'compliance'],
    fields: [
      field('studyTitle', 'Study Title'),
      field('principalInvestigator', 'Principal Investigator'),
      field('institution', 'Institution'),
      field('participants', 'Participants & Sample Size'),
      field('methods', 'Study Methods'),
      field('risks', 'Risks & Mitigation'),
    ],
    body: `INSTITUTIONAL ETHICS COMMITTEE APPLICATION
Study title: {{studyTitle}}
Principal investigator: {{principalInvestigator}}
Institution: {{institution}}

1. Background & Rationale
Briefly justify the study and its relevance in the Indian context.

2. Objectives
List primary and secondary objectives.

3. Study Design & Methods
{{methods}}

4. Participants
{{participants}}
Describe inclusion/exclusion criteria, recruitment and vulnerable groups.

5. Informed Consent
Consent will be obtained in the participant's preferred language (English/Hindi/regional) with an information sheet. Assent will be taken for minors where applicable.

6. Risks & Mitigation
{{risks}}

7. Confidentiality & Data Protection
Data will be coded, stored on an encrypted institutional drive and retained as per ICMR/DPDP guidelines.

8. Declaration
I confirm the information is accurate and the study will follow the approved protocol.

Signature: ____________________   Date: ____________`,
  },
  {
    id: 'research-abstract',
    title: 'Conference / Journal Abstract',
    category: 'research',
    role: 'Researcher',
    description: 'Structured abstract with background, methods, results and conclusion.',
    tags: ['abstract', 'paper', 'conference', 'research'],
    fields: [
      field('title', 'Paper Title'),
      field('authors', 'Authors & Affiliations'),
      field('background', 'Background'),
      field('methods', 'Methods'),
      field('results', 'Results'),
      field('conclusion', 'Conclusion'),
      field('keywords', 'Keywords'),
    ],
    body: `Title: {{title}}
Authors: {{authors}}

Abstract
Background: {{background}}
Methods: {{methods}}
Results: {{results}}
Conclusion: {{conclusion}}

Keywords: {{keywords}}

Word count: Check the conference/journal limit (usually 250-300 words).
Corresponding author contact: include email and phone.`,
  },
  /* Founder */
  {
    id: 'founder-dpr',
    title: 'Detailed Project Report (DPR)',
    category: 'founder',
    role: 'Founder',
    description: 'Bank/MSME loan-ready DPR with market, operations, financials and repayment.',
    tags: ['dpr', 'loan', 'msme', 'founder'],
    fields: [
      field('businessName', 'Business Name'),
      field('promoter', 'Promoter Name'),
      field('location', 'Location'),
      field('product', 'Product / Service'),
      field('projectCost', 'Project Cost (INR)'),
      field('loanAmount', 'Loan Amount Required (INR)'),
      field('monthlySales', 'Expected Monthly Sales (INR)'),
    ],
    body: `DETAILED PROJECT REPORT
Business: {{businessName}}
Promoter: {{promoter}}
Location: {{location}}
Product / Service: {{product}}

1. Executive Summary
{{businessName}} proposes {{product}} in {{location}}. Project cost is INR {{projectCost}} with a loan requirement of INR {{loanAmount}}.

2. Promoter Profile
Name, education, experience and existing business dealings of {{promoter}}.

3. Market Analysis
Target customers, local demand, competitors and pricing strategy in {{location}}.

4. Technical & Operational Plan
Land/premises, machinery, raw material, suppliers, power, manpower and licences (GST, Udyam, FSSAI if applicable).

5. Financial Plan
- Project cost: INR {{projectCost}}
- Term loan: INR {{loanAmount}}
- Promoter contribution: balance amount
- Expected monthly sales: INR {{monthlySales}}
- Gross margin, operating expenses and net profit estimate
- Break-even point and debt service coverage ratio
- Repayment schedule over 5-7 years

6. Risk Analysis & Mitigation
Demand, cost, regulatory and working capital risks with mitigation steps.

7. Annexures
Quotations, GST registration, Udyam certificate, KYC and bank statements.`,
  },
  {
    id: 'founder-business-plan',
    title: 'Business Plan',
    category: 'founder',
    role: 'Founder',
    description: 'Investor-ready business plan with problem, solution, GTM and unit economics.',
    tags: ['business-plan', 'startup', 'fundraising', 'founder'],
    fields: [
      field('startupName', 'Startup Name'),
      field('problem', 'Problem'),
      field('solution', 'Solution'),
      field('targetMarket', 'Target Market'),
      field('revenueModel', 'Revenue Model'),
      field('team', 'Founding Team'),
      field('fundingAsk', 'Funding Ask (INR)'),
    ],
    body: `BUSINESS PLAN
Company: {{startupName}}

1. Problem
{{problem}}

2. Solution
{{solution}}

3. Target Market
{{targetMarket}}
Include TAM/SAM/SOM estimates with Indian city-tier segmentation.

4. Product & Technology
Core features, roadmap for 12 months and defensibility.

5. Business Model
{{revenueModel}}
Pricing in INR, unit economics (CAC, LTV, gross margin) and payback period.

6. Go-to-Market
Channels, partnerships, pilot customers and sales cycle.

7. Competition
Direct and indirect competitors, comparison table and differentiation.

8. Team
{{team}}

9. Financial Projections (3 years)
Revenue, costs, EBITDA and cash runway assumptions.

10. Funding Ask
{{fundingAsk}}
Use of funds: product, GTM, hiring and compliance.

11. Risks & Mitigation
Key risks and contingency plans.`,
  },
  {
    id: 'founder-pitch-outline',
    title: 'Investor Pitch Deck Outline',
    category: 'founder',
    role: 'Founder',
    description: 'Slide-by-slide pitch narrative with metrics and ask.',
    tags: ['pitch', 'deck', 'investor', 'founder'],
    fields: [
      field('startupName', 'Startup Name'),
      field('oneLiner', 'One-line Pitch'),
      field('traction', 'Traction / Milestones'),
      field('ask', 'Ask & Use of Funds'),
    ],
    body: `PITCH DECK OUTLINE
{{startupName}} — {{oneLiner}}

Slide 1: Title & one-liner
Slide 2: Problem — who suffers and how much it costs
Slide 3: Solution — product demo screenshots
Slide 4: Market opportunity — India size and segment
Slide 5: Business model — pricing and unit economics
Slide 6: Traction — {{traction}}
Slide 7: Competition — 2x2 positioning
Slide 8: Team — why this team wins
Slide 9: Financial projections — 3-year summary
Slide 10: Ask — {{ask}}
Slide 11: Contact and appendix

Investor Questions to Prepare
1. Why now in India?
2. What is your CAC and payback?
3. What evidence shows repeat usage?
4. How will you defend against incumbents?
5. What milestones will this round unlock?`,
  },
  /* SME */
  {
    id: 'sme-gst-invoice',
    title: 'GST Tax Invoice',
    category: 'sme',
    role: 'SME Owner',
    description: 'GST-compliant invoice format with HSN/SAC, CGST/SGST/IGST and totals.',
    tags: ['gst', 'invoice', 'billing', 'sme'],
    fields: [
      field('businessName', 'Business Name'),
      field('gstin', 'GSTIN'),
      field('invoiceNumber', 'Invoice Number'),
      field('invoiceDate', 'Invoice Date'),
      field('buyerName', 'Buyer Name'),
      field('buyerGstin', 'Buyer GSTIN'),
      field('items', 'Items (Description, HSN, Qty, Rate)'),
      field('taxRate', 'GST Rate %', '18'),
    ],
    body: `TAX INVOICE
Seller: {{businessName}}
GSTIN: {{gstin}}

Invoice No.: {{invoiceNumber}}
Invoice Date: {{invoiceDate}}

Bill To:
{{buyerName}}
GSTIN: {{buyerGstin}}

Items
{{items}}

Tax Calculation
Tax rate: {{taxRate}}%
- Intra-state supply: split into CGST and SGST equally
- Inter-state supply: charge IGST at {{taxRate}}%
- Round off as per GST rules

Total (in words): ________________________________
Place of Supply: ____________________
Payment terms: Due within 15 days via UPI or bank transfer.

Declaration: We declare that the particulars given above are true and correct.
Authorised Signatory: ____________________`,
  },
  {
    id: 'sme-quotation',
    title: 'Business Quotation',
    category: 'sme',
    role: 'SME Owner',
    description: 'Professional quotation with validity, scope, terms and GST note.',
    tags: ['quotation', 'sales', 'estimate', 'sme'],
    fields: [
      field('businessName', 'Business Name'),
      field('customerName', 'Customer Name'),
      field('quoteNumber', 'Quotation Number'),
      field('validity', 'Validity Period', '15 days'),
      field('items', 'Items & Prices (INR)'),
      field('deliveryTime', 'Delivery Time'),
      field('terms', 'Payment Terms', '50% advance, 50% on delivery'),
    ],
    body: `QUOTATION
From: {{businessName}}
To: {{customerName}}
Quotation No.: {{quoteNumber}}
Valid for: {{validity}}

Scope & Items
{{items}}

Subtotal (INR): ____________
GST as applicable: ____________
Grand Total (INR): ____________

Delivery Time: {{deliveryTime}}
Payment Terms: {{terms}}

Terms & Conditions
1. Prices are in INR and exclusive of GST unless stated.
2. Order confirmation is subject to receipt of advance payment.
3. Delivery timelines start from the date of order confirmation.
4. Warranty/support terms as mutually agreed.

For {{businessName}}
Authorised Signatory: ____________________`,
  },
  {
    id: 'sme-udhaar-reminder',
    title: 'Udhaar (Credit) Payment Reminder',
    category: 'sme',
    role: 'SME Owner',
    description: 'Polite payment reminder message for customers with outstanding udhaar.',
    tags: ['udhaar', 'reminder', 'whatsapp', 'sme'],
    fields: [
      field('businessName', 'Business Name'),
      field('customerName', 'Customer Name'),
      field('amount', 'Outstanding Amount (INR)'),
      field('dueDate', 'Due Date'),
      field('upiId', 'UPI ID / Payment Details'),
    ],
    body: `Namaste {{customerName}},

This is a gentle reminder from {{businessName}} about your outstanding balance of INR {{amount}}, which was due on {{dueDate}}.

You can pay via UPI at {{upiId}} or at the shop. If you have already paid, please share the payment screenshot and ignore this message.

Thank you for your business.
— {{businessName}}

Short WhatsApp version:
Hi {{customerName}}, aapka INR {{amount}} ka udhaar {{dueDate}} ko due tha. UPI {{upiId}} se pay kar sakte hain. Dhanyavaad! — {{businessName}}`,
  },
  {
    id: 'sme-product-catalog',
    title: 'Product Catalog & Price List',
    category: 'sme',
    role: 'SME Owner',
    description: 'Shareable catalog with product descriptions, MRP and bulk pricing.',
    tags: ['catalog', 'products', 'price-list', 'sme'],
    fields: [
      field('businessName', 'Business Name'),
      field('category', 'Product Category'),
      field('products', 'Products (Name, Size, MRP, Bulk Price)'),
      field('orderingInfo', 'How to Order'),
    ],
    body: `{{businessName}} — {{category}} Catalog

Products
{{products}}

All prices are in INR and inclusive of applicable taxes unless noted.
Bulk orders (10+ units) get special pricing — ask for a quote.

How to Order
{{orderingInfo}}

Payment: UPI / cash on delivery / bank transfer.
Delivery: Local delivery available; courier charges extra as per pincode.`,
  },
  {
    id: 'sme-whatsapp-reply',
    title: 'WhatsApp Customer Reply Pack',
    category: 'sme',
    role: 'SME Owner',
    description: 'Ready replies for pricing, availability, order status and reviews.',
    tags: ['whatsapp', 'customer', 'reply', 'sme'],
    fields: [
      field('businessName', 'Business Name'),
      field('customerName', 'Customer Name'),
      field('intent', 'Customer Intent', 'pricing / availability / order status'),
      field('details', 'Order / Product Details'),
    ],
    body: `WhatsApp Reply Draft
Business: {{businessName}}
Customer: {{customerName}}
Intent: {{intent}}
Details: {{details}}

Polite Reply (English)
Hi {{customerName}}, thank you for contacting {{businessName}}. Regarding {{intent}} for {{details}}: here are the details you asked for. Please let us know if you would like to confirm the order. We accept UPI and cash.

Hinglish Reply
Hi {{customerName}}, {{businessName}} se baat kar rahe hain. {{details}} ke baare mein jaankari bhej rahe hain. Order confirm karne ke liye reply karein. UPI aur cash dono chalega.

Follow-up (if no reply in 24 hours)
Hi {{customerName}}, just checking in about {{details}}. Happy to help with any questions!`,
  },
  /* UPSC / State PCS */
  {
    id: 'upsc-gs-answer',
    title: 'UPSC GS Mains Answer',
    category: 'upsc',
    role: 'UPSC Aspirant',
    description: 'Intro-body-conclusion answer with dimensions, examples and way forward.',
    tags: ['upsc', 'mains', 'gs', 'answer-writing'],
    fields: [
      field('question', 'Question'),
      field('marks', 'Marks', '15'),
      field('dimensions', 'Key Dimensions to Cover'),
      field('examples', 'Indian Examples / Data'),
      field('wayForward', 'Way Forward'),
    ],
    body: `QUESTION
{{question}}
Marks: {{marks}} | Word limit: approx. {{marks}} x 10 words

INTRODUCTION
Define the core term in the question and give a one-line context or data point.

BODY
{{dimensions}}
Structure each dimension with a heading and 2-3 crisp points. Underline keywords and use arrows for cause-effect.

Examples / Data
{{examples}}

WAY FORWARD
{{wayForward}}

CONCLUSION
End with a forward-looking, balanced line linking to constitutional values or national goals.

Time check: 7 minutes for 10 marks, 11 minutes for 15 marks.`,
  },
  {
    id: 'upsc-essay-outline',
    title: 'UPSC Essay Outline',
    category: 'upsc',
    role: 'UPSC Aspirant',
    description:
      'Essay structure with introduction, multi-dimensional body and balanced conclusion.',
    tags: ['upsc', 'essay', 'mains', 'outline'],
    fields: [
      field('topic', 'Essay Topic'),
      field('themes', 'Themes / Dimensions'),
      field('examples', 'Examples & Quotes'),
    ],
    body: `ESSAY OUTLINE
Topic: {{topic}}

Introduction (approx. 150 words)
Open with an anecdote, report data or a relevant quote. Define the scope of {{topic}} and state the thesis.

Body Paragraphs (approx. 1000-1100 words)
{{themes}}
For each theme: explain the idea, give an Indian example, and show linkages.

Examples & Quotes
{{examples}}

Counter-view & Balance
Acknowledge the strongest opposing argument and respond with nuance.

Conclusion (approx. 150 words)
Restate the thesis in new words, summarise the way forward and end with an optimistic vision for India.

Practice Notes
- Keep paragraphs under 100 words.
- Avoid repetition; use transitions between themes.
- Target 1200-1400 words in 3 hours.`,
  },
  {
    id: 'state-pcs-answer',
    title: 'State PCS Answer (State-Specific)',
    category: 'upsc',
    role: 'State PCS Aspirant',
    description:
      'State PCS answer linking national policy with state-specific examples and schemes.',
    tags: ['pcs', 'state', 'mains', 'answer-writing'],
    fields: [
      field('state', 'State'),
      field('question', 'Question'),
      field('scheme', 'State Scheme / Institution'),
      field('stateExamples', 'State Examples / Data'),
    ],
    body: `STATE PCS ANSWER
State: {{state}}
Question: {{question}}

Introduction
Define the issue and connect it to {{state}}'s context, economy or society.

Body
- National policy/constitutional provision
- {{scheme}}: objectives, beneficiaries and implementation in {{state}}
- State-specific examples: {{stateExamples}}
- Challenges: implementation gaps, funding and capacity
- Way forward with measurable steps

Conclusion
Link the answer to inclusive development in {{state}} and cooperative federalism.

Reminder: Mention at least one {{state}}-specific scheme, district or statistic.`,
  },
  /* Placement */
  {
    id: 'placement-resume',
    title: 'Fresher Resume',
    category: 'placement',
    role: 'Job Seeker',
    description: 'ATS-friendly one-page fresher resume with projects, skills and achievements.',
    tags: ['resume', 'placement', 'fresher', 'ats'],
    fields: [
      field('fullName', 'Full Name'),
      field('email', 'Email'),
      field('phone', 'Phone'),
      field('city', 'City'),
      field('targetRole', 'Target Role'),
      field('education', 'Education'),
      field('skills', 'Technical Skills'),
      field('projects', 'Projects'),
      field('achievements', 'Achievements / Certifications'),
    ],
    body: `{{fullName}}
{{city}} | {{phone}} | {{email}}
Target Role: {{targetRole}}

PROFESSIONAL SUMMARY
Motivated graduate targeting {{targetRole}} roles with hands-on project experience and strong fundamentals.

EDUCATION
{{education}}

TECHNICAL SKILLS
{{skills}}

PROJECTS
{{projects}}
Use 2-3 bullets per project: action + tool + measurable outcome.

ACHIEVEMENTS & CERTIFICATIONS
{{achievements}}

Keep to one page, use a single column and standard section headings for ATS parsing.`,
  },
  {
    id: 'placement-cover-letter',
    title: 'Cover Letter',
    category: 'placement',
    role: 'Job Seeker',
    description: 'Concise cover letter tailored to the company, role and job description.',
    tags: ['cover-letter', 'placement', 'job', 'interview'],
    fields: [
      field('fullName', 'Full Name'),
      field('email', 'Email'),
      field('phone', 'Phone'),
      field('company', 'Company Name'),
      field('role', 'Role Applied For'),
      field('source', 'Where You Saw the Role', 'LinkedIn'),
      field('strengths', 'Top 2-3 Strengths with Examples'),
    ],
    body: `{{fullName}}
{{phone}} | {{email}}

Date: ____________

The Hiring Manager
{{company}}

Subject: Application for {{role}}

Dear Hiring Manager,

I am writing to apply for the {{role}} position at {{company}}, which I found via {{source}}. I am excited about the opportunity to contribute to your team.

{{strengths}}
Highlight two or three concrete strengths with numbers or project outcomes relevant to {{role}}.

I have attached my resume with details of my projects and coursework. I would welcome the chance to discuss how I can contribute to {{company}}.

Thank you for your time and consideration.

Sincerely,
{{fullName}}`,
  },
  {
    id: 'placement-mock-interview',
    title: 'Placement Interview Preparation Sheet',
    category: 'placement',
    role: 'Job Seeker',
    description: 'HR and technical interview prep with STAR stories and questions to ask.',
    tags: ['interview', 'placement', 'hr', 'star'],
    fields: [
      field('role', 'Role'),
      field('company', 'Company'),
      field('skills', 'Key Skills / Tools'),
      field('project', 'Best Project Story'),
    ],
    body: `INTERVIEW PREP SHEET
Role: {{role}}
Company: {{company}}
Key skills: {{skills}}

Tell Me About Yourself (90 seconds)
- Present: current degree/role and focus area
- Past: one relevant project or internship ({project})
- Future: why {{role}} at {{company}}

STAR Stories
Situation: Context of {{project}}
Task: Your responsibility
Action: Steps you took using {{skills}}
Result: Measurable outcome

Technical Questions to Revise
- Core concepts for {{role}}
- 2-3 questions on {{skills}}
- One debugging/problem-solving walkthrough

HR Questions
1. Why {{company}}?
2. Strengths and weakness with example
3. Where do you see yourself in 3 years?
4. Expected CTC in INR

Questions to Ask the Interviewer
- What does success look like in the first 90 days?
- How is the team structured for {{role}}?`,
  },
];

export type IndiaTemplateSummary = IndiaTemplate;

function findTemplate(id: string): IndiaTemplate {
  const templateId = requireString(id, 'templateId', { maxLength: 100 });
  const template = INDIA_TEMPLATES.find((item) => item.id === templateId);
  if (!template) {
    throw new CommerceError(404, `Unknown template: ${templateId}`);
  }
  return template;
}

export function listIndiaTemplates(
  filters: {
    category?: string;
    role?: string;
    q?: string;
  } = {},
): { templates: IndiaTemplate[] } {
  const category = filters.category?.trim().toLowerCase() ?? '';
  const role = filters.role?.trim().toLowerCase() ?? '';
  const q = filters.q?.trim().toLowerCase() ?? '';
  const templates = INDIA_TEMPLATES.filter((template) => {
    if (category && template.category.toLowerCase() !== category) {
      return false;
    }
    if (
      role &&
      template.role.toLowerCase() !== role &&
      !template.role.toLowerCase().includes(role)
    ) {
      return false;
    }
    if (q) {
      const haystack = [
        template.id,
        template.title,
        template.category,
        template.role,
        template.description,
        template.tags.join(' '),
        template.body,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });
  return { templates };
}

export function getIndiaTemplate(id: string): { template: IndiaTemplate } {
  return { template: findTemplate(id) };
}

export function renderIndiaTemplate(
  template: IndiaTemplate,
  values: Record<string, unknown>,
): { rendered: string; fields: Record<string, string> } {
  const missing: string[] = [];
  const resolved: Record<string, string> = {};
  for (const item of template.fields) {
    const raw = values[item.key];
    const value =
      raw === undefined || raw === null
        ? ''
        : typeof raw === 'string'
          ? raw.trim()
          : typeof raw === 'number' || typeof raw === 'boolean'
            ? String(raw)
            : '';
    if (!value && item.required !== false) {
      missing.push(item.key);
    }
    resolved[item.key] = value;
  }
  if (missing.length > 0) {
    throw new CommerceError(400, `Missing required fields: ${missing.join(', ')}`, { missing });
  }
  let rendered = template.body;
  for (const [key, value] of Object.entries(resolved)) {
    rendered = rendered.split(`{{${key}}}`).join(value);
  }
  rendered = rendered
    .replace(/\{\{\s*[\w.-]+\s*\}\}/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return { rendered, fields: resolved };
}

export async function applyIndiaTemplate(params: {
  db: IndiaStore;
  userId: string;
  templateId: string;
  body?: Record<string, unknown>;
}): Promise<{
  ok: true;
  rendered: string;
  application: {
    id: string;
    templateId: string;
    title: string;
    category: string;
    role: string;
    fields: Record<string, string>;
    rendered: string;
    createdAt?: string;
  };
}> {
  const template = findTemplate(params.templateId);
  const rawFields = params.body?.fields;
  if (
    rawFields !== undefined &&
    (typeof rawFields !== 'object' || rawFields === null || Array.isArray(rawFields))
  ) {
    throw new CommerceError(400, 'fields must be an object of field values');
  }
  const { rendered, fields } = renderIndiaTemplate(
    template,
    (rawFields as Record<string, unknown>) ?? {},
  );
  const record = await params.db.createIndiaRecord(params.userId, 'india_template_apply', {
    templateId: template.id,
    title: template.title,
    category: template.category,
    role: template.role,
    fields,
    rendered,
  });
  return {
    ok: true,
    rendered,
    application: {
      id: record.id,
      templateId: template.id,
      title: template.title,
      category: template.category,
      role: template.role,
      fields,
      rendered,
      createdAt: record.createdAt,
    },
  };
}
