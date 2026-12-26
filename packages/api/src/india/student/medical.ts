import { normalizeText, roundTo, toStringList } from './utils';

export type MedicalProgram = 'MBBS' | 'BDS' | 'Nursing' | 'Pharmacy' | 'AYUSH';

export interface MedicalVivaQuestion {
  id: string;
  question: string;
  answer: string;
  explanation: string;
  keywords: string[];
}

export interface MedicalCase {
  id: string;
  program: MedicalProgram;
  title: string;
  system: string;
  difficulty: 'easy' | 'medium' | 'hard';
  casePresentation: string;
  history: string;
  examination: string;
  investigations: string[];
  differentialDiagnosis: Array<{ diagnosis: string; rationale: string }>;
  management: string[];
  vivaQuestions: MedicalVivaQuestion[];
  learningPoints: string[];
  disclaimers: string[];
}

export const MEDICAL_DISCLAIMERS = [
  'Educational and study use only. This is not a medical diagnosis, prescription or substitute for clinical judgement.',
  'Always consult a qualified, licensed healthcare professional for patient care. Emergency symptoms need immediate in-person evaluation.',
  'Guideline summaries are simplified for exam revision; verify against the latest official edition before clinical use.',
];

const PROGRAM_ALIASES: Record<string, MedicalProgram> = {
  mbbs: 'MBBS',
  md: 'MBBS',
  ms: 'MBBS',
  bds: 'BDS',
  dental: 'BDS',
  nursing: 'Nursing',
  bscnursing: 'Nursing',
  gnm: 'Nursing',
  pharmacy: 'Pharmacy',
  bpharm: 'Pharmacy',
  pharmd: 'Pharmacy',
  ayush: 'AYUSH',
  bams: 'AYUSH',
  bhms: 'AYUSH',
  unani: 'AYUSH',
  siddha: 'AYUSH',
  ayurveda: 'AYUSH',
  homeopathy: 'AYUSH',
};

export function normalizeMedicalProgram(value: unknown): MedicalProgram {
  const key = normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  return PROGRAM_ALIASES[key] ?? 'MBBS';
}

function vq(
  id: string,
  question: string,
  answer: string,
  explanation: string,
  keywords: string[],
): MedicalVivaQuestion {
  return { id, question, answer, explanation, keywords };
}

export const SEEDED_MEDICAL_CASES: MedicalCase[] = [
  {
    id: 'mbbs-acs',
    program: 'MBBS',
    title: 'Acute ST-Elevation Myocardial Infarction',
    system: 'Cardiology',
    difficulty: 'medium',
    casePresentation:
      'A 56-year-old man with type 2 diabetes and hypertension presents with sudden-onset retrosternal crushing chest pain radiating to the left arm and jaw for 45 minutes, associated with sweating and nausea.',
    history:
      'Pain started at rest while watching television, not relieved by rest. No similar episodes before. Smoker (20 pack-years), irregular metformin use. No bleeding history or recent surgery.',
    examination:
      'Anxious, pale, pulse 104/min regular, BP 150/90 mmHg, RR 22/min, SpO2 94% room air. JVP normal, S1 S2 normal, no murmur, dual heart sounds, no basal crepitations. Peripheral pulses palpable.',
    investigations: [
      '12-lead ECG: ST elevation of 3 mm in leads V1-V4 with reciprocal ST depression in inferior leads.',
      'High-sensitivity troponin-I elevated (repeat sample rising).',
      'Fasting glucose 210 mg/dL, HbA1c 8.4%, creatinine 1.0 mg/dL, electrolytes normal.',
      'Chest X-ray: normal cardiac silhouette, no pulmonary edema.',
    ],
    differentialDiagnosis: [
      {
        diagnosis: 'Acute coronary syndrome (STEMI)',
        rationale: 'Typical ischemic chest pain with contiguous ST elevation and rising troponin.',
      },
      {
        diagnosis: 'Acute pericarditis',
        rationale:
          'Would show diffuse concave ST elevation and PR depression with pleuritic pain; not fitting here.',
      },
      {
        diagnosis: 'Aortic dissection',
        rationale:
          'Tearing pain radiating to back with pulse/BP differential; absent here but consider in severe cases.',
      },
      {
        diagnosis: 'GERD / esophageal spasm',
        rationale: 'Burning pain, relation to meals, no ECG or troponin changes.',
      },
    ],
    management: [
      'Activate STEMI pathway and obtain cardiology consult; arrange early reperfusion with primary PCI (preferred if reachable within guideline time) or fibrinolysis if PCI is unavailable and there are no contraindications.',
      'Aspirin 325 mg chewed immediately plus a P2Y12 inhibitor as per local protocol; anticoagulation per reperfusion strategy.',
      'Sublingual nitroglycerin if systolic BP allows; IV opioid for refractory pain; high-flow oxygen only if SpO2 < 90%.',
      'Start high-intensity statin, beta-blocker and ACE inhibitor/ARB early unless contraindicated; control diabetes and BP.',
      'Continuous cardiac monitoring, serial ECG and troponin; watch for arrhythmia, heart failure and mechanical complications.',
      'Cardiac rehabilitation, smoking cessation counselling and secondary prevention before discharge.',
    ],
    vivaQuestions: [
      vq(
        'mbbs-acs-q1',
        'What are the ECG criteria for STEMI in this territory?',
        'New ST elevation at the J-point in at least two contiguous leads (here V1-V4, suggesting anterior wall involvement) meeting age/sex thresholds, or new left bundle branch block with ischemic symptoms.',
        'Contiguous leads localize the infarct: V1-V4 suggest anterior wall (LAD territory).',
        ['contiguous', 'st elevation', 'v1', 'v4', 'anterior'],
      ),
      vq(
        'mbbs-acs-q2',
        'Why is primary PCI preferred over fibrinolysis when available?',
        'Primary PCI gives higher and more reliable infarct artery patency, lower reinfarction and intracranial bleeding risk, and allows immediate risk stratification when it can be delivered within the recommended time window; it is the preferred reperfusion strategy when timely access exists.',
        'Reperfusion choice balances door-to-balloon time, bleeding risk and access to a PCI-capable centre.',
        ['pci', 'patency', 'bleeding', 'time', 'reperfusion'],
      ),
      vq(
        'mbbs-acs-q3',
        'What is the MONA-B approach and why has routine oxygen changed?',
        'Morphine for refractory pain, oxygen only if hypoxic (SpO2 < 90%), nitrates if BP permits, aspirin plus second antiplatelet, and beta-blocker. Routine oxygen in normoxic patients may cause harm through coronary vasoconstriction.',
        'Modern guidelines restrict oxygen to hypoxemic patients.',
        ['morphine', 'oxygen', 'hypoxic', 'aspirin', 'beta blocker'],
      ),
      vq(
        'mbbs-acs-q4',
        'List early complications of STEMI.',
        'Arrhythmias (VT/VF, heart block), cardiogenic shock, acute heart failure/pulmonary edema, papillary muscle rupture with mitral regurgitation, ventricular septal rupture, free wall rupture and pericarditis.',
        'Mechanical complications typically occur days after infarction and present with sudden hemodynamic deterioration.',
        ['arrhythmia', 'shock', 'heart failure', 'rupture', 'pericarditis'],
      ),
    ],
    learningPoints: [
      'Time is myocardium: recognize STEMI and start reperfusion without delay.',
      'Localize infarction from contiguous ECG leads.',
      'Dual antiplatelet therapy and high-intensity statin are core secondary prevention.',
    ],
    disclaimers: MEDICAL_DISCLAIMERS,
  },
  {
    id: 'bds-pulpitis',
    program: 'BDS',
    title: 'Irreversible Pulpitis with Acute Apical Periodontitis',
    system: 'Endodontics',
    difficulty: 'easy',
    casePresentation:
      'A 34-year-old woman reports severe throbbing pain in the lower right first molar for 3 days, worsened by cold water and lying down, with pain lingering after the stimulus. Mild tenderness on biting.',
    history:
      'Deep carious lesion noticed 6 months ago, intermittent sensitivity since then. No swelling, fever or trismus. No diabetes or bleeding disorder.',
    examination:
      'Tooth 46 has a deep occlusal carious cavity with probing into dentin, tender to percussion, cold test produces severe lingering pain. Gingiva pink, no sinus tract, no palpable lymphadenopathy. Neighbouring teeth vital and asymptomatic.',
    investigations: [
      'Intraoral periapical radiograph: deep caries approaching pulp with widened periodontal ligament space at apex of 46, no periapical radiolucency.',
      'Pulp sensibility test: cold and EPT show exaggerated lingering response in 46; adjacent teeth normal.',
      'Routine blood counts within normal limits.',
    ],
    differentialDiagnosis: [
      {
        diagnosis: 'Irreversible pulpitis',
        rationale:
          'Spontaneous lingering pain triggered by cold and lasting after stimulus removal.',
      },
      {
        diagnosis: 'Reversible pulpitis',
        rationale:
          'Pain is brief and stops immediately after stimulus; not consistent with lingering nocturnal pain.',
      },
      {
        diagnosis: 'Acute apical periodontitis',
        rationale: 'Percussion tenderness and widened PDL space suggest apical extension.',
      },
      {
        diagnosis: 'Periodontal abscess',
        rationale: 'Would show deep periodontal pocket, mobility and purulent discharge.',
      },
    ],
    management: [
      'Complete endodontic treatment (pulpectomy and root canal therapy) of tooth 46 under rubber dam isolation with adequate local anesthesia.',
      'Access opening, canal instrumentation and irrigation with sodium hypochlorite; place intracanal medicament and temporary restoration.',
      'Obturation with gutta-percha and sealer, followed by full-coverage cuspal protection restoration.',
      'Analgesics (paracetamol/NSAID as appropriate) and chlorhexidine mouth rinse; antibiotics only if systemic spread or swelling is present.',
      'Post-endodontic periapical radiograph review and oral hygiene reinforcement.',
    ],
    vivaQuestions: [
      vq(
        'bds-pulpitis-q1',
        'How do you clinically differentiate reversible from irreversible pulpitis?',
        'Reversible pulpitis causes sharp brief pain that resolves immediately after stimulus removal, whereas irreversible pulpitis causes spontaneous, lingering or nocturnal pain that persists after the stimulus.',
        'Pain duration after stimulus removal is the key discriminator.',
        ['lingering', 'spontaneous', 'brief', 'stimulus', 'nocturnal'],
      ),
      vq(
        'bds-pulpitis-q2',
        'What are the functions of sodium hypochlorite irrigation in root canal treatment?',
        'It dissolves organic tissue, has broad antimicrobial activity, removes smear layer and debris, and provides lubrication during instrumentation.',
        'Concentration is balanced against tissue toxicity; keep it from reaching periapical tissues.',
        ['dissolves', 'antimicrobial', 'smear layer', 'organic', 'lubricant'],
      ),
      vq(
        'bds-pulpitis-q3',
        'When are antibiotics indicated in endodontic infections?',
        'Only when there is systemic involvement (fever, malaise), spreading cellulitis, trismus or immunocompromise; routine pulpitis and localized apical periodontitis are managed by source control.',
        'Incision/drainage or root canal treatment is the definitive source control.',
        ['systemic', 'fever', 'cellulitis', 'spreading', 'source control'],
      ),
      vq(
        'bds-pulpitis-q4',
        'Why is cuspal coverage advised after root canal treatment of a molar?',
        'Loss of structural tooth substance and access cavity reduces fracture resistance; cuspal coverage protects against occlusal fracture.',
        'Posterior teeth with large cavities are at higher risk of cusp fracture.',
        ['fracture', 'cuspal', 'structure', 'molar', 'restoration'],
      ),
    ],
    learningPoints: [
      'Lingering pain after cold stimulus points to irreversible pulpitis.',
      'Source control with endodontics is primary; antibiotics are not routine.',
      'Periapical radiographs and pulp sensibility tests support the diagnosis.',
    ],
    disclaimers: MEDICAL_DISCLAIMERS,
  },
  {
    id: 'nursing-postop',
    program: 'Nursing',
    title: 'Post-operative Nursing Care After Emergency Appendectomy',
    system: 'Surgical Nursing',
    difficulty: 'easy',
    casePresentation:
      'A 24-year-old man is shifted to the surgical ward 2 hours after emergency laparoscopic appendectomy for acute appendicitis. He is drowsy but arousable, with a dry dressing over the port sites.',
    history:
      'Pain started in the periumbilical region 2 days ago and migrated to the right iliac fossa. No comorbidities. Nil by mouth since midnight; received intraoperative IV antibiotics.',
    examination:
      'Airway patent, RR 18/min, SpO2 98% on room air, pulse 88/min, BP 118/76 mmHg, temperature 37.2 C. Abdomen soft, mild tenderness at port sites, no distension. Dressing dry. Urine output 40 mL in the last hour.',
    investigations: [
      'Pre-operative WBC 13,200/mm3 with neutrophilia; post-operative Hb 12.4 g/dL.',
      'Abdominal ultrasound: inflamed appendix, no collection.',
      'Histopathology of appendix awaited.',
    ],
    differentialDiagnosis: [
      {
        diagnosis: 'Expected post-operative pain',
        rationale:
          'Mild incisional pain relieved by prescribed analgesia without peritoneal signs.',
      },
      {
        diagnosis: 'Post-operative hemorrhage',
        rationale: 'Would present with tachycardia, hypotension, pallor or blood-soaked dressing.',
      },
      {
        diagnosis: 'Surgical site infection',
        rationale: 'Usually appears after 48-72 hours with fever, redness, warmth or discharge.',
      },
      {
        diagnosis: 'Paralytic ileus',
        rationale:
          'Persistent vomiting, absent bowel sounds and distension; monitor as recovery progresses.',
      },
    ],
    management: [
      'Monitor vital signs, level of consciousness, pain score, urine output and dressing status as per post-operative protocol.',
      'Position comfortably, maintain airway safety until fully awake; encourage early mobilization and deep breathing exercises.',
      'Provide prescribed IV fluids and analgesia; transition to oral fluids and diet as bowel sounds return and patient tolerates.',
      'Inspect port sites for bleeding, infection or discharge; keep dressing clean and dry.',
      'Educate on wound care, warning signs (fever, increasing pain, vomiting, discharge) and follow-up.',
    ],
    vivaQuestions: [
      vq(
        'nursing-postop-q1',
        'What are the priority nursing assessments in the first 24 hours after surgery?',
        'Airway and consciousness, vital signs, pain score, wound/dressing, urine output, fluid balance, nausea/vomiting and signs of bleeding or infection.',
        'Systematic ABCDE and post-operative observation detect complications early.',
        ['airway', 'vital signs', 'pain', 'wound', 'urine output', 'bleeding'],
      ),
      vq(
        'nursing-postop-q2',
        'What are the early signs of post-operative hemorrhage?',
        'Tachycardia, falling blood pressure, restlessness, pallor, cool clammy skin, reduced urine output and blood-soaked dressing or drain output.',
        'Compensated shock may show tachycardia before hypotension; act early.',
        ['tachycardia', 'hypotension', 'pallor', 'restlessness', 'dressing', 'urine output'],
      ),
      vq(
        'nursing-postop-q3',
        'Why is early ambulation encouraged after surgery?',
        'It improves circulation, reduces risk of deep vein thrombosis and atelectasis, promotes bowel motility and shortens recovery.',
        'Combine with incentive spirometry and adequate analgesia.',
        ['dvt', 'circulation', 'bowel', 'atelectasis', 'recovery'],
      ),
      vq(
        'nursing-postop-q4',
        'List health education points before discharge.',
        'Wound care and keeping it dry, analgesic schedule, gradual diet advancement, avoiding heavy lifting, warning signs of infection and follow-up appointment.',
        'Clear teach-back improves adherence and early detection of complications.',
        ['wound', 'analgesic', 'diet', 'infection', 'follow up'],
      ),
    ],
    learningPoints: [
      'Post-operative monitoring follows ABCDE with attention to bleeding and pain.',
      'Early mobilization and breathing exercises reduce pulmonary and thrombotic complications.',
      'Teach-back education improves discharge safety.',
    ],
    disclaimers: MEDICAL_DISCLAIMERS,
  },
  {
    id: 'pharmacy-warfarin',
    program: 'Pharmacy',
    title: 'Warfarin–Amiodarone Interaction with Elevated INR',
    system: 'Clinical Pharmacy',
    difficulty: 'medium',
    casePresentation:
      'A 68-year-old woman on warfarin for atrial fibrillation is reviewed after her INR rises to 5.8 (target 2-3). She started amiodarone 10 days ago for recurrent atrial arrhythmia. She reports mild gum bleeding while brushing teeth and two small bruises on the forearm.',
    history:
      'Warfarin dose stable at 5 mg daily for 2 years with INR 2.4 one month ago. No missed doses, no dietary change, no other new medicines. No melena, hematuria or severe headache.',
    examination:
      'Alert, BP 132/78 mmHg, pulse 78/min irregular. Two 2 cm non-tender forearm ecchymoses. No active bleeding, no pallor or jaundice, abdomen soft, no hepatomegaly.',
    investigations: [
      'INR 5.8 (repeat confirms), aPTT mildly prolonged.',
      'Hb 11.8 g/dL (baseline 12.2), platelets 210,000/mm3, renal and liver function tests normal.',
      'No blood in urine or stool on dipstick testing.',
    ],
    differentialDiagnosis: [
      {
        diagnosis: 'Warfarin–amiodarone drug interaction',
        rationale:
          'Amiodarone inhibits CYP2C9 and CYP3A4 and reduces warfarin clearance, raising INR after initiation.',
      },
      {
        diagnosis: 'Warfarin overdose / non-adherence',
        rationale:
          'Possible if dosing error, but history confirms stable dose and recent amiodarone start.',
      },
      {
        diagnosis: 'Vitamin K deficiency or liver disease',
        rationale: 'Would show abnormal liver enzymes or malabsorption; not present here.',
      },
      {
        diagnosis: 'Thrombocytopenia or bleeding disorder',
        rationale: 'Platelet count normal and no prior bleeding history.',
      },
    ],
    management: [
      'Assess bleeding severity; minor bleeding with INR 5-8 usually needs warfarin held and consideration of low-dose oral vitamin K per local protocol, with INR recheck in 24-48 hours.',
      'Do not give fresh frozen plasma or prothrombin complex concentrate unless major bleeding occurs.',
      'Reduce warfarin maintenance dose as advised and monitor INR closely; amiodarone has a long half-life so the interaction persists.',
      'Counsel patient on bleeding warning signs, avoiding NSAIDs/aspirin without advice, consistent vitamin K intake and informing all prescribers about warfarin.',
      'Document interaction, communicate with the prescribing physician and schedule pharmacist-led anticoagulation follow-up.',
    ],
    vivaQuestions: [
      vq(
        'pharmacy-warfarin-q1',
        'Explain the mechanism of the warfarin–amiodarone interaction.',
        'Amiodarone inhibits CYP2C9, CYP3A4 and P-glycoprotein, reducing warfarin metabolism and increasing its plasma concentration and anticoagulant effect, so INR rises.',
        'Warfarin is a narrow therapeutic index drug metabolized mainly by CYP2C9.',
        ['cyp2c9', 'cyp3a4', 'inhibit', 'metabolism', 'inr', 'clearance'],
      ),
      vq(
        'pharmacy-warfarin-q2',
        'How would you manage a patient with INR 5.8 and minor gum bleeding?',
        'Hold warfarin, assess for major bleeding, consider low-dose oral vitamin K per protocol, recheck INR in 24-48 hours and adjust the maintenance dose after discussion with the prescriber.',
        'Minor bleeding without hemodynamic compromise does not require clotting factor concentrates.',
        ['hold', 'vitamin k', 'recheck', 'bleeding', 'dose'],
      ),
      vq(
        'pharmacy-warfarin-q3',
        'Which counselling points reduce bleeding risk with warfarin?',
        'Take at the same time daily, attend INR monitoring, avoid NSAIDs and self-medication, report black stools or unusual bleeding, keep vitamin K-rich foods consistent and inform dentists/doctors.',
        'Consistent intake and drug-interaction awareness are key safety measures.',
        ['inr', 'nsaid', 'bleeding', 'consistent', 'monitoring', 'self medication'],
      ),
      vq(
        'pharmacy-warfarin-q4',
        'Why does the interaction persist after stopping amiodarone?',
        'Amiodarone and its active metabolite have a very long half-life (weeks to months), so enzyme inhibition continues long after the drug is stopped.',
        'Monitor INR for several weeks after amiodarone changes.',
        ['half life', 'long', 'weeks', 'persist', 'metabolite'],
      ),
    ],
    learningPoints: [
      'New amiodarone in a warfarin patient requires proactive INR monitoring and dose review.',
      'Manage elevated INR by bleeding risk: hold warfarin and use vitamin K selectively.',
      'Pharmacist counselling on interactions and warning signs prevents bleeding events.',
    ],
    disclaimers: MEDICAL_DISCLAIMERS,
  },
  {
    id: 'ayush-amlapitta',
    program: 'AYUSH',
    title: 'Amlapitta (Hyperacidity) – Integrative Clinical Case',
    system: 'Ayurveda / Kayachikitsa',
    difficulty: 'easy',
    casePresentation:
      'A 32-year-old office worker complains of burning sensation in the epigastrium and retrosternal region for 2 weeks, worse after spicy late-night meals, with sour belching and mild nausea. Symptoms improve temporarily after antacids.',
    history:
      'Irregular sleep, high stress, 4-5 cups tea daily, frequent outside fried food. No vomiting of blood, black stools, dysphagia, weight loss or NSAID use. No chronic illness.',
    examination:
      'Moderate build, BP 124/80 mmHg, pulse 80/min. Abdomen soft, mild epigastric tenderness without guarding or organomegaly. Tongue mildly coated; no pallor or icterus. Prakriti assessment suggests Pitta-predominant constitution.',
    investigations: [
      'Clinical assessment consistent with Amlapitta; red flags absent.',
      'If symptoms persist or alarm features appear: consider H. pylori testing, upper GI endoscopy and CBC as per conventional guidelines.',
      'Basic metabolic panel normal; no anemia.',
    ],
    differentialDiagnosis: [
      {
        diagnosis: 'Amlapitta (Ayurvedic diagnosis)',
        rationale:
          'Burning epigastric pain, sour belching and Pitta-provoking diet/lifestyle fit the clinical picture.',
      },
      {
        diagnosis: 'GERD / acid peptic disease',
        rationale:
          'Overlapping retrosternal burning and meal relation; evaluate red flags and consider endoscopy if persistent.',
      },
      {
        diagnosis: 'Peptic ulcer disease',
        rationale:
          'May cause gnawing pain; alarm features or H. pylori positive status would need conventional management.',
      },
      {
        diagnosis: 'Functional dyspepsia',
        rationale:
          'Postprandial fullness and epigastric discomfort without structural disease on evaluation.',
      },
    ],
    management: [
      'Assess red flags first (bleeding, dysphagia, unintentional weight loss, persistent vomiting, anemia); refer for conventional evaluation if present.',
      'Ayurvedic management principles: Pitta-pacifying diet and lifestyle, avoid spicy/fried/sour fermented foods, late meals, excess tea and alcohol; practice regular sleep and stress management.',
      'Consider classical formulations such as Avipattikar churna, Sutashekhara rasa or Yashtimadhu-based preparations only under a qualified Ayurvedic physician, respecting dose, duration and contraindications.',
      'Offer integrative counselling: small frequent meals, raising head of bed for night symptoms, smoking/alcohol avoidance and hydration.',
      'Follow up in 2-4 weeks; if no improvement or alarm symptoms arise, refer for conventional gastroenterology assessment.',
    ],
    vivaQuestions: [
      vq(
        'ayush-amlapitta-q1',
        'What is Amlapitta and which dosha is primarily involved?',
        'Amlapitta is an Ayurvedic digestive disorder characterized by increased acidity and sour belching, primarily involving vitiated Pitta (especially Pachaka Pitta) and impaired Agni.',
        'It is often correlated with hyperacidity and acid peptic disorders.',
        ['pitta', 'agni', 'acidity', 'sour', 'digestive'],
      ),
      vq(
        'ayush-amlapitta-q2',
        'Which dietary and lifestyle factors aggravate Amlapitta?',
        'Spicy, fried, sour and fermented foods, late-night meals, excess tea/coffee, alcohol, smoking, irregular sleep and psychological stress aggravate Pitta and Amlapitta.',
        'Nidana parivarjana (avoiding causative factors) is the first management step.',
        ['spicy', 'fried', 'late', 'stress', 'tea', 'alcohol', 'sleep'],
      ),
      vq(
        'ayush-amlapitta-q3',
        'What red flags require referral for conventional evaluation?',
        'Dysphagia, hematemesis, melena, unintentional weight loss, persistent vomiting, anemia or symptoms not responding to initial management.',
        'Red flags may indicate ulcer, malignancy or other serious pathology.',
        ['dysphagia', 'hematemesis', 'melena', 'weight loss', 'anemia', 'vomiting'],
      ),
      vq(
        'ayush-amlapitta-q4',
        'Name two commonly used Ayurvedic formulations for Amlapitta and a caution.',
        'Avipattikar churna and Sutashekhara rasa are commonly used; use only under a qualified physician with attention to dose, pregnancy, renal status and drug interactions.',
        'Self-medication and heavy-metal containing preparations need caution.',
        ['avipattikar', 'sutashekhara', 'physician', 'dose', 'interaction', 'caution'],
      ),
    ],
    learningPoints: [
      'Rule out red flags and serious pathology before attributing symptoms to Amlapitta.',
      'Pitta-pacifying diet, lifestyle and stress management are foundational.',
      'AYUSH formulations should be prescribed by a qualified practitioner with safety monitoring.',
    ],
    disclaimers: MEDICAL_DISCLAIMERS,
  },
];

export interface MedicalReferenceEntry {
  id: string;
  title: string;
  organization: string;
  year: string;
  summary: string;
  keyPoints: string[];
  tags: string[];
}

export const MEDICAL_REFERENCES: MedicalReferenceEntry[] = [
  {
    id: 'icmr-amr-guidelines',
    title: 'National Treatment Guidelines for Antimicrobial Use in Infectious Diseases',
    organization: 'Indian Council of Medical Research (ICMR)',
    year: '2016',
    summary:
      'Framework for rational empiric and targeted antimicrobial therapy in Indian hospitals, emphasizing culture-guided treatment and antimicrobial stewardship.',
    keyPoints: [
      'Obtain cultures before starting antibiotics whenever feasible.',
      'Choose empiric therapy from local antibiograms and national guidance.',
      'Reassess and de-escalate therapy at 48-72 hours based on clinical response and culture.',
    ],
    tags: ['antimicrobial', 'stewardship', 'antibiotics', 'infection', 'icmr'],
  },
  {
    id: 'icmr-diabetes',
    title: 'Guidelines for Management of Type 2 Diabetes Mellitus',
    organization: 'Indian Council of Medical Research (ICMR)',
    year: '2018',
    summary:
      'Indian clinical practice guidance on screening, lifestyle therapy, pharmacotherapy, glycemic targets and complication screening for type 2 diabetes.',
    keyPoints: [
      'Individualize HbA1c targets, generally below 7% for most non-pregnant adults.',
      'Lifestyle modification and metformin remain foundational unless contraindicated.',
      'Screen annually for retinopathy, nephropathy, neuropathy and foot complications.',
    ],
    tags: ['diabetes', 'metformin', 'hba1c', 'endocrine', 'icmr'],
  },
  {
    id: 'ntep-tb',
    title: 'National Tuberculosis Elimination Programme (NTEP) Guidelines / WHO TB Guidelines',
    organization: 'MoHFW India (NTEP) and World Health Organization',
    year: '2022',
    summary:
      'Standardized diagnosis, notification and treatment pathways for drug-susceptible and drug-resistant tuberculosis in India.',
    keyPoints: [
      'Notify every TB case on the Nikshay portal and offer free diagnosis and treatment.',
      'Use microbiological confirmation (sputum smear, CBNAAT/NAAT, culture) where available.',
      'Drug-susceptible pulmonary TB is treated with standard 6-month regimens under adherence support; test for drug resistance in high-risk groups.',
    ],
    tags: ['tuberculosis', 'tb', 'ntep', 'nikshay', 'who', 'infection'],
  },
  {
    id: 'who-hypertension',
    title: 'WHO Guideline for the Pharmacological Treatment of Hypertension in Adults',
    organization: 'World Health Organization (WHO)',
    year: '2021',
    summary:
      'Evidence-based recommendations for diagnosing hypertension and initiating combination pharmacotherapy in adults, with targets tailored to comorbidity.',
    keyPoints: [
      'Confirm diagnosis with repeated properly measured BP readings.',
      'Start lifestyle changes in all patients and pharmacotherapy when BP is elevated or cardiovascular risk is high.',
      'Common first-line classes include thiazide/thiazide-like diuretics, ACE inhibitors/ARBs and calcium channel blockers; often combine early.',
    ],
    tags: ['hypertension', 'blood pressure', 'cardiovascular', 'who'],
  },
  {
    id: 'uip-immunization',
    title: 'Universal Immunization Programme – National Immunization Schedule',
    organization: 'Ministry of Health and Family Welfare (MoHFW), Government of India',
    year: '2024',
    summary:
      'National schedule of vaccines, vitamin A and deworming for infants, children, pregnant women and adolescents across India.',
    keyPoints: [
      'Infants receive BCG, OPV/IPV, pentavalent, rotavirus, PCV, MR and JE vaccines as per state schedule.',
      'Vitamin A supplementation and biannual deworming are part of child health services.',
      'Pregnant women receive Td/TT vaccination; catch-up vaccination is advised for missed doses.',
    ],
    tags: ['immunization', 'vaccine', 'pediatrics', 'schedule', 'mohfw'],
  },
  {
    id: 'who-childhood-diarrhoea',
    title: 'Pocket Book of Hospital Care for Children / Diarrhoea Management',
    organization: 'World Health Organization (WHO)',
    year: '2013',
    summary:
      'Practical guidance for assessing danger signs and treating common childhood illnesses including diarrhoea, pneumonia and fever.',
    keyPoints: [
      'Assess general danger signs first: unable to drink/breastfeed, persistent vomiting, convulsions, lethargy or stridor.',
      'Give low-osmolarity ORS and zinc for acute diarrhoea; continue feeding.',
      'Use antibiotics only for indicated dysentery or cholera; refer severe dehydration for IV fluids.',
    ],
    tags: ['pediatrics', 'diarrhoea', 'ors', 'zinc', 'pneumonia', 'who'],
  },
  {
    id: 'nlem-2022',
    title: 'National List of Essential Medicines (NLEM)',
    organization: 'Ministry of Health and Family Welfare (MoHFW), Government of India',
    year: '2022',
    summary:
      'List of essential medicines that satisfy priority healthcare needs of the Indian population and guide procurement, prescribing and pricing.',
    keyPoints: [
      'Essential medicines are selected by efficacy, safety, comparative cost and public health need.',
      'NLEM supports rational prescribing and availability at primary, secondary and tertiary care levels.',
      'Check generic names, strengths and dosage forms before prescribing or dispensing.',
    ],
    tags: ['pharmacy', 'essential medicines', 'nlem', 'prescribing', 'mohfw'],
  },
  {
    id: 'ayush-guidelines',
    title: 'Ministry of Ayush – AYUSH Health Care and Wellness Centres Operational Guidelines',
    organization: 'Ministry of Ayush, Government of India',
    year: '2019',
    summary:
      'Operational guidance for integrating Ayurveda, Yoga, Unani, Siddha and Homeopathy services with primary healthcare and preventive programmes.',
    keyPoints: [
      'AYUSH services should be delivered by qualified registered practitioners within their scope of practice.',
      'Screen for red flags and refer to conventional care when indicated.',
      'Document formulations, follow pharmacovigilance and counsel patients about interactions.',
    ],
    tags: ['ayush', 'ayurveda', 'integrative', 'wellness', 'referral'],
  },
];

export function listMedicalCases(
  customCases: MedicalCase[] = [],
  filter: { program?: unknown; q?: unknown } = {},
): MedicalCase[] {
  const program = filter.program ? normalizeMedicalProgram(filter.program) : undefined;
  const q = normalizeText(filter.q).toLowerCase();
  const all = [...SEEDED_MEDICAL_CASES, ...(Array.isArray(customCases) ? customCases : [])];
  return all.filter((item) => {
    if (program && item.program !== program) return false;
    if (!q) return true;
    const haystack = [
      item.title,
      item.system,
      item.program,
      item.casePresentation,
      item.history,
      item.examination,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function getSeededMedicalCase(id: string): MedicalCase | null {
  return SEEDED_MEDICAL_CASES.find((item) => item.id === id) ?? null;
}

export function getMedicalCaseById(
  id: string,
  customCases: MedicalCase[] = [],
): MedicalCase | null {
  return (
    SEEDED_MEDICAL_CASES.find((item) => item.id === id) ??
    (Array.isArray(customCases) ? customCases.find((item) => item.id === id) : undefined) ??
    null
  );
}

function parseVivaQuestions(value: unknown, caseId: string): MedicalVivaQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: MedicalVivaQuestion[] = [];
  value.forEach((entry, index) => {
    if (typeof entry === 'string' && entry.trim()) {
      const question = entry.trim();
      out.push({
        id: `${caseId}-q${index + 1}`,
        question,
        answer: `Write a structured answer covering definition, key clinical points and reasoning for: ${question}`,
        explanation: 'Model answer not supplied with the custom case.',
        keywords: question
          .toLowerCase()
          .replace(/[^a-z0-9 ]+/g, ' ')
          .split(/\s+/)
          .filter((word) => word.length > 3)
          .slice(0, 4),
      });
    } else if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const question = normalizeText(record.question);
      if (!question) return;
      const answer = normalizeText(record.answer) || 'Model answer not supplied.';
      out.push({
        id: normalizeText(record.id) || `${caseId}-q${index + 1}`,
        question,
        answer,
        explanation: normalizeText(record.explanation) || 'Refer to standard textbook for details.',
        keywords: toStringList(record.keywords).length
          ? toStringList(record.keywords)
          : answer
              .toLowerCase()
              .replace(/[^a-z0-9 ]+/g, ' ')
              .split(/\s+/)
              .filter((word) => word.length > 4)
              .slice(0, 5),
      });
    }
  });
  return out;
}

export function normalizeMedicalCaseInput(input: Record<string, unknown>): Omit<MedicalCase, 'id'> {
  const title = normalizeText(input?.title);
  if (!title) {
    throw new Error('Case title is required');
  }
  const program = normalizeMedicalProgram(input.program ?? input.course);
  const difficultyRaw = normalizeText(input.difficulty).toLowerCase();
  const difficulty: MedicalCase['difficulty'] =
    difficultyRaw === 'easy' || difficultyRaw === 'hard' ? difficultyRaw : 'medium';

  const casePresentation = normalizeText(
    input.casePresentation ?? input.presentation ?? input.case,
  );
  const history = normalizeText(input.history);
  if (!casePresentation && !history) {
    throw new Error('Case presentation or history is required');
  }

  const rawDifferentials = Array.isArray(input.differentialDiagnosis)
    ? input.differentialDiagnosis
    : [];
  const differentialDiagnosis = rawDifferentials
    .map((entry) => {
      if (typeof entry === 'string') {
        return { diagnosis: entry.trim(), rationale: 'Consider in the clinical differential.' };
      }
      if (entry && typeof entry === 'object') {
        const record = entry as Record<string, unknown>;
        const diagnosis = normalizeText(record.diagnosis ?? record.name);
        if (!diagnosis) return null;
        return {
          diagnosis,
          rationale:
            normalizeText(record.rationale ?? record.reason) ||
            'Consider in the clinical differential.',
        };
      }
      return null;
    })
    .filter((entry): entry is { diagnosis: string; rationale: string } => entry !== null);

  return {
    program,
    title,
    system: normalizeText(input.system ?? input.specialty) || 'General',
    difficulty,
    casePresentation: casePresentation || history,
    history: history || casePresentation,
    examination:
      normalizeText(input.examination) || 'Focused clinical examination findings to be documented.',
    investigations: toStringList(input.investigations),
    differentialDiagnosis,
    management: toStringList(input.management ?? input.plan),
    vivaQuestions: parseVivaQuestions(input.vivaQuestions, 'custom'),
    learningPoints: toStringList(input.learningPoints),
    disclaimers: MEDICAL_DISCLAIMERS,
  };
}

export interface MedicalAttemptResult {
  caseId: string;
  title: string;
  program: MedicalProgram;
  totalQuestions: number;
  attempted: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  grade: 'A' | 'B' | 'C' | 'D';
  passed: boolean;
  feedback: string;
  breakdown: {
    strong: number;
    partial: number;
    missed: number;
    unanswered: number;
    keyPointsMatched: number;
    keyPointsTotal: number;
    keyPointCoveragePercent: number;
  };
  revisionFocus: string[];
  questions: Array<{
    questionId: string;
    question: string;
    answer: string;
    matchedKeywords: string[];
    missingKeywords: string[];
    score: number;
    correct: boolean;
    feedback: string;
    modelAnswer: string;
    explanation: string;
  }>;
  disclaimers: string[];
  gradedAt: string;
}

function normalizeMedicalAnswer(answers: unknown, questionId: string, index: number): string {
  if (Array.isArray(answers)) {
    const entry = answers[index];
    if (typeof entry === 'string') return entry.trim();
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      if (record.questionId && record.questionId !== questionId) return '';
      return normalizeText(record.answer ?? record.response ?? record.text);
    }
    return '';
  }
  if (answers && typeof answers === 'object') {
    const record = answers as Record<string, unknown>;
    const value = record[questionId] ?? record[String(index)];
    return typeof value === 'string' ? value.trim() : '';
  }
  return '';
}

export function gradeMedicalAttempt(
  medicalCase: MedicalCase,
  answers: unknown,
  options: { now?: Date } = {},
): MedicalAttemptResult {
  const questions = medicalCase.vivaQuestions ?? [];
  const results: MedicalAttemptResult['questions'] = [];
  let totalScore = 0;
  let attempted = 0;
  let strong = 0;
  let partial = 0;
  let missed = 0;
  let keyPointsMatched = 0;
  let keyPointsTotal = 0;
  const missingCounts = new Map<string, number>();

  const normalizeForMatch = (value: string): string =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  questions.forEach((question, index) => {
    const answer = normalizeMedicalAnswer(answers, question.id, index);
    const answerLower = normalizeForMatch(answer);
    const keywords =
      question.keywords.length > 0 ? question.keywords : [question.answer.slice(0, 20)];
    const matchedKeywords = keywords.filter((keyword) =>
      answerLower.includes(normalizeForMatch(keyword)),
    );
    const missingKeywords = keywords.filter((keyword) => !matchedKeywords.includes(keyword));
    const score = answer ? roundTo(matchedKeywords.length / Math.max(keywords.length, 1), 2) : 0;
    const correct = score >= 0.5;
    keyPointsMatched += matchedKeywords.length;
    keyPointsTotal += keywords.length;
    for (const keyword of missingKeywords) {
      missingCounts.set(keyword, (missingCounts.get(keyword) ?? 0) + 1);
    }
    if (answer) {
      attempted += 1;
      if (correct) strong += 1;
      else if (score > 0) partial += 1;
      else missed += 1;
    }
    totalScore += score;
    let feedback: string;
    if (!answer) {
      feedback = 'Not attempted. Review the model answer and key points.';
    } else if (correct) {
      feedback = `Good answer: covered ${matchedKeywords.length}/${keywords.length} key points.`;
    } else {
      feedback = `Partial answer: add these key points: ${
        missingKeywords.slice(0, 4).join(', ') || 'review the model answer'
      }.`;
    }
    results.push({
      questionId: question.id,
      question: question.question,
      answer,
      matchedKeywords,
      missingKeywords,
      score,
      correct,
      feedback,
      modelAnswer: question.answer,
      explanation: question.explanation,
    });
  });

  const maxScore = questions.length;
  const percentage = maxScore > 0 ? roundTo((totalScore / maxScore) * 100, 1) : 0;
  let grade: MedicalAttemptResult['grade'] = 'D';
  if (percentage >= 80) {
    grade = 'A';
  } else if (percentage >= 65) {
    grade = 'B';
  } else if (percentage >= 50) {
    grade = 'C';
  }
  const passed = percentage >= 60;
  const revisionFocus = [...missingCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([keyword]) => keyword);

  return {
    caseId: medicalCase.id,
    title: medicalCase.title,
    program: medicalCase.program,
    totalQuestions: maxScore,
    attempted,
    totalScore: roundTo(totalScore, 2),
    maxScore,
    percentage,
    grade,
    passed,
    feedback: passed
      ? 'Solid viva performance. Revise any missed key points before the exam.'
      : 'Needs revision. Read the model answers and explanations, then retry the case.',
    breakdown: {
      strong,
      partial,
      missed,
      unanswered: maxScore - attempted,
      keyPointsMatched,
      keyPointsTotal,
      keyPointCoveragePercent:
        keyPointsTotal > 0 ? roundTo((keyPointsMatched / keyPointsTotal) * 100, 1) : 0,
    },
    revisionFocus,
    questions: results,
    disclaimers: medicalCase.disclaimers?.length ? medicalCase.disclaimers : MEDICAL_DISCLAIMERS,
    gradedAt: (options.now ?? new Date()).toISOString(),
  };
}

export function getMedicalReference(q?: unknown): {
  query: string;
  references: MedicalReferenceEntry[];
  count: number;
  disclaimers: string[];
} {
  const query = normalizeText(q);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1);
  const references =
    tokens.length === 0
      ? MEDICAL_REFERENCES
      : MEDICAL_REFERENCES.filter((entry) => {
          const haystack = [
            entry.title,
            entry.organization,
            entry.summary,
            ...entry.keyPoints,
            ...entry.tags,
          ]
            .join(' ')
            .toLowerCase();
          return tokens.some((token) => haystack.includes(token));
        });
  return {
    query,
    references,
    count: references.length,
    disclaimers: MEDICAL_DISCLAIMERS,
  };
}
