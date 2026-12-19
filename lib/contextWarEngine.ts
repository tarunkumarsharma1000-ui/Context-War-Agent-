export type Decision = "eligible" | "ineligible" | "insufficient_info";

export interface DocumentItem {
  id: string;
  text: string;
}

export interface ContextWarRequest {
  caseId?: string;
  question: string;
  documents: DocumentItem[];
}

export interface ContextWarResponse {
  decision: Decision;
  evidence: string[];
}

export type StudentAttributeKey =
  | "cgpa"
  | "backlogs"
  | "attendance"
  | "branch"
  | "graduationYear";

export type AttributeKey =
  | StudentAttributeKey
  | "policyVersion"
  | "eligibilityConditions"
  | "date";

export interface AttributeEvidence {
  attribute: AttributeKey;
  value: number | string | string[];
  sourceRecordId: string;
  sourceText: string;
  excerpt: string;
}

export interface PolicyRequirements {
  minCgpa?: number;
  maxBacklogs?: number;
  minAttendance?: number;
  allowedBranches?: string[];
  graduationYear?: number;
  policyVersion?: string;
  eligibilityConditions?: string[];
  dates?: string[];
}

export type AuthorityTier = 0 | 1 | 2; // 0 = draft/tentative, 1 = standard, 2 = final/official/revised/correction

export interface ParsedPolicy {
  docId: string;
  company: string | null;
  tier: AuthorityTier;
  isDraft: boolean;
  isExplicitFinal: boolean;
  isRevised: boolean;
  requirements: PolicyRequirements;
  attributeEvidence: AttributeEvidence[];
  rawText: string;
}

export interface StudentAttributeValue {
  cgpa?: number;
  backlogs?: number;
  attendance?: number;
  branch?: string;
  graduationYear?: number;
}

export interface ParsedStudentRecord {
  docId: string;
  student: string | null;
  tier: AuthorityTier;
  isDraft: boolean;
  isCorrection: boolean;
  attributes: StudentAttributeValue;
  attributeEvidence: AttributeEvidence[];
  rawText: string;
}

export interface DocumentAnnotation {
  docId: string;
  cited: boolean;
  category: "policy" | "record" | "other";
  statusLabel: string;
  reason: string;
}

const VALID_DECISIONS: ReadonlySet<Decision> = new Set([
  "eligible",
  "ineligible",
  "insufficient_info",
]);

const BRANCH_ALIASES: Record<string, string> = {
  cse: "CSE",
  cs: "CSE",
  "computer science": "CSE",
  "computer science and engineering": "CSE",
  it: "IT",
  "information technology": "IT",
  ece: "ECE",
  "electronics and communication": "ECE",
  "electronics": "ECE",
  eee: "EEE",
  "electrical": "EEE",
  "electrical and electronics": "EEE",
  mech: "MECH",
  mechanical: "MECH",
  "mechanical engineering": "MECH",
  civil: "CIVIL",
  "civil engineering": "CIVIL",
  ai: "AI",
  "artificial intelligence": "AI",
  aiml: "AIML",
  "ai/ml": "AIML",
  ds: "DS",
  "data science": "DS",
};

const KNOWN_BRANCH_CODES = new Set(Object.values(BRANCH_ALIASES));

const STOP_WORDS = new Set([
  "is",
  "are",
  "can",
  "does",
  "do",
  "will",
  "the",
  "a",
  "an",
  "for",
  "to",
  "in",
  "of",
  "at",
  "on",
  "by",
  "with",
  "eligible",
  "eligibility",
  "apply",
  "qualify",
  "qualified",
  "meet",
  "meets",
  "criteria",
  "requirement",
  "requirements",
  "policy",
  "policies",
  "draft",
  "final",
  "official",
  "revised",
  "tentative",
  "preliminary",
  "correction",
  "update",
  "updated",
  "record",
  "student",
  "company",
  "drive",
  "campus",
  "placement",
  "placements",
  "role",
  "position",
  "check",
  "audit",
  "whether",
  "if",
  "and",
  "or",
  "has",
  "have",
  "had",
]);

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ");
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function namesMatch(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Allow first-name match if one is a single token and matches the first token of the other
  const aParts = na.split(" ");
  const bParts = nb.split(" ");
  if (aParts.length === 1 && bParts[0] === aParts[0]) return true;
  if (bParts.length === 1 && aParts[0] === bParts[0]) return true;
  return false;
}

/**
 * Extracts target student and company from the user's question.
 */
export function parseQuestionEntities(question: string): {
  student: string | null;
  company: string | null;
} {
  const cleaned = question.replace(/[?!.]+$/g, "").trim();

  // Pattern 1: "Is <Student> eligible for/to <Company>..."
  const p1 = cleaned.match(
    /^(?:is|can|does|will)\s+([A-Z][a-zA-Z0-9'’.-]*(?:\s+[A-Z][a-zA-Z0-9'’.-]*)*)\s+(?:eligible|qualified|allowed|able\s+to\s+apply|meet(?:s)?\s+(?:the\s+)?(?:eligibility|criteria|requirements))\s+(?:for|to|at|in)\s+(?:the\s+)?([A-Z0-9][a-zA-Z0-9&'’.-]*(?:\s+[A-Z0-9][a-zA-Z0-9&'’.-]*)*)/i
  );
  if (p1) {
    return {
      student: cleanEntity(p1[1]),
      company: cleanCompanyTrailing(cleanEntity(p1[2])),
    };
  }

  // Pattern 2: "Check eligibility of <Student> for <Company>"
  const p2 = cleaned.match(
    /eligibility\s+(?:of|for)\s+([A-Z][a-zA-Z0-9'’.-]*(?:\s+[A-Z][a-zA-Z0-9'’.-]*)*)\s+(?:for|to|at|in)\s+(?:the\s+)?([A-Z0-9][a-zA-Z0-9&'’.-]*(?:\s+[A-Z0-9][a-zA-Z0-9&'’.-]*)*)/i
  );
  if (p2) {
    return {
      student: cleanEntity(p2[1]),
      company: cleanCompanyTrailing(cleanEntity(p2[2])),
    };
  }

  // Fallback: extract capitalized tokens
  const matches = cleaned.match(/\b[A-Z][a-zA-Z0-9&'’.-]*\b/g) ?? [];
  const candidates = matches
    .map((m) => m.trim())
    .filter((m) => !STOP_WORDS.has(m.toLowerCase()));

  if (candidates.length >= 2) {
    return {
      student: candidates[0],
      company: cleanCompanyTrailing(candidates[candidates.length - 1]),
    };
  }

  return {
    student: candidates[0] ?? null,
    company: null,
  };
}

function cleanEntity(raw: string): string {
  return raw.replace(/['’]s$/i, "").trim();
}

function cleanCompanyTrailing(raw: string): string {
  return raw
    .replace(
      /\s+(?:drive|placement|placements|campus|recruitment|hiring|role|position|program|20\d{2})$/gi,
      ""
    )
    .replace(/\s+(?:drive|placement|placements|campus|recruitment|hiring|role|position|program|20\d{2})$/gi, "")
    .trim();
}

function isPolicyDocument(text: string): boolean {
  const lower = text.toLowerCase();
  return /\b(policy|policies|criteria|requires|required|minimum|min\b|at\s+least|cutoff|cut-off|eligible\s+branches|open\s+to|maximum\s+\d+|max\s+\d+|at\s+most|must\s+have|allows?\s+up\s+to)\b/i.test(
    lower
  );
}

function determinePolicyAuthority(text: string): {
  tier: AuthorityTier;
  isDraft: boolean;
  isExplicitFinal: boolean;
  isRevised: boolean;
} {
  const lower = text.toLowerCase();
  const isDraft = /\b(draft|tentative|preliminary|proposed|unconfirmed|superseded|deprecated)\b/i.test(
    lower
  );
  const isRevised = /\b(revised|amended|updated|correction|addendum)\b/i.test(lower);
  const isExplicitFinal = /\b(final|official|confirmed|approved|active|revised)\b/i.test(
    lower
  );

  if (isDraft && !isExplicitFinal) {
    return { tier: 0, isDraft: true, isExplicitFinal: false, isRevised: false };
  }
  if (isExplicitFinal) {
    return { tier: 2, isDraft: false, isExplicitFinal: true, isRevised };
  }
  return { tier: 1, isDraft: false, isExplicitFinal: false, isRevised: false };
}

function extractCompanyFromPolicy(text: string, questionCompany: string | null): string | null {
  if (questionCompany) {
    const regex = new RegExp(`\\b${escapeRegex(questionCompany)}\\b`, "i");
    if (regex.test(text)) return questionCompany;
  }

  // e.g. "Nexa final policy:" or "Nexa draft policy:" or "For Nexa," or "Nexa requires"
  const m1 = text.match(
    /^(?:for\s+)?([A-Z0-9][a-zA-Z0-9&'’.-]*(?:\s+[A-Z0-9][a-zA-Z0-9&'’.-]*)?)\s+(?:final|official|revised|draft|tentative|preliminary|campus|placement|recruitment)?\s*(?:policy|criteria|requirements|drive)\b/i
  );
  if (m1 && !STOP_WORDS.has(m1[1].toLowerCase())) {
    return cleanCompanyTrailing(cleanEntity(m1[1]));
  }

  const m2 = text.match(
    /^([A-Z0-9][a-zA-Z0-9&'’.-]*)\s+(?:requires|mandates|specifies)\b/i
  );
  if (m2 && !STOP_WORDS.has(m2[1].toLowerCase())) {
    return cleanEntity(m2[1]);
  }

  return null;
}

function exactSentence(text: string, matchIndex: number, matchLength: number): string {
  if (matchLength > 0) {
    const start = text.lastIndexOf(".", matchIndex) + 1;
    const after = matchIndex + matchLength;
    const endCandidates = [text.indexOf(".", after), text.indexOf(";", after), text.indexOf("\n", after)];
    const endOffsets = endCandidates.filter((index) => index >= 0);
    const end = endOffsets.length > 0 ? Math.min(...endOffsets) : text.length;
    const sentence = text.slice(Math.max(0, start), end).trim();
    if (sentence) return sentence;
  }
  return text.slice(matchIndex, matchIndex + matchLength).trim();
}

function addEvidence(
  evidence: AttributeEvidence[],
  docId: string,
  rawText: string,
  attribute: AttributeKey,
  value: number | string | string[],
  match: RegExpMatchArray | null
): void {
  if (!match) return;
  const matchIndex = match.index ?? rawText.indexOf(match[0]);
  evidence.push({
    attribute,
    value,
    sourceRecordId: docId,
    sourceText: rawText,
    excerpt: exactSentence(rawText, matchIndex, match[0].length),
  });
}

export function parsePolicyDocument(
  doc: DocumentItem,
  questionCompany: string | null
): ParsedPolicy | null {
  if (!isPolicyDocument(doc.text)) return null;

  const auth = determinePolicyAuthority(doc.text);
  const company = extractCompanyFromPolicy(doc.text, questionCompany);
  const requirements: PolicyRequirements = {};
  const attributeEvidence: AttributeEvidence[] = [];
  const text = doc.text;

  // 1. CGPA requirement
  const cgpaPatterns = [
    /(?:cgpa|gpa)\s*(?:of\s*)?(?:at\s+least|>=|≥|minimum(?:\s+of)?|min\.?|above|more\s+than)\s*(\d+(?:\.\d+)?)/i,
    /(?:at\s+least|>=|≥|minimum(?:\s+of)?|min\.?)\s*(\d+(?:\.\d+)?)\s*(?:cgpa|gpa)/i,
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:cgpa|gpa)\s*(?:required|minimum|cutoff|cut-off)?/i,
  ];
  for (const pat of cgpaPatterns) {
    const m = text.match(pat);
    if (m) {
      const val = parseFloat(m[1]);
      if (!Number.isNaN(val) && val > 0 && val <= 10) {
        requirements.minCgpa = val;
        addEvidence(attributeEvidence, doc.id, text, "cgpa", val, m);
        break;
      }
    }
  }

  // 2. Backlogs requirement
  if (
    /\b(?:zero|no|0)\s+(?:active\s+)?backlogs?\b/i.test(text) ||
    /\b(?:active\s+)?backlogs?\s*(?:==|=|:)\s*0\b/i.test(text) ||
    /\bno\s+standing\s+arrears\b/i.test(text)
  ) {
    requirements.maxBacklogs = 0;
    const m = text.match(/\b(?:zero|no|0)\s+(?:active\s+)?backlogs?\b/i);
    addEvidence(attributeEvidence, doc.id, text, "backlogs", 0, m);
  } else {
    const backlogPatterns = [
      /(?:at\s+most|max(?:imum)?|up\s+to|<=|≤|no\s+more\s+than)\s*(\d+)\s+(?:active\s+)?backlogs?/i,
      /(?:active\s+)?backlogs?\s*(?:<=|≤|at\s+most|max(?:imum)?)\s*(\d+)/i,
    ];
    for (const pat of backlogPatterns) {
      const m = text.match(pat);
      if (m) {
        const val = parseInt(m[1], 10);
        if (!Number.isNaN(val) && val >= 0) {
          requirements.maxBacklogs = val;
          addEvidence(attributeEvidence, doc.id, text, "backlogs", val, m);
          break;
        }
      }
    }
  }

  // 3. Attendance requirement
  const attPatterns = [
    /attendance\s*(?:of\s*)?(?:at\s+least|>=|≥|minimum(?:\s+of)?|min\.?)\s*(\d+(?:\.\d+)?)\s*%/i,
    /(?:at\s+least|>=|≥|minimum(?:\s+of)?|min\.?)\s*(\d+(?:\.\d+)?)\s*%\s*attendance/i,
    /(\d+(?:\.\d+)?)\s*%\s*(?:minimum\s+)?attendance/i,
  ];
  for (const pat of attPatterns) {
    const m = text.match(pat);
    if (m) {
      const val = parseFloat(m[1]);
      if (!Number.isNaN(val) && val >= 0 && val <= 100) {
        requirements.minAttendance = val;
        addEvidence(attributeEvidence, doc.id, text, "attendance", val, m);
        break;
      }
    }
  }

  // 4. Branch requirement
  const foundBranches = extractBranchesFromText(text);
  if (
    foundBranches.length > 0 &&
    /\b(branch|branches|only|open\s+to|eligible|department|departments|students\s+from|degree)\b/i.test(
      text
    )
  ) {
    requirements.allowedBranches = foundBranches;
    const m = text.match(/\b(?:CSE|CS|IT|ECE|EEE|MECH|CIVIL|AI|AIML|DS|computer science(?: and engineering)?|information technology|electronics(?: and communication)?|mechanical(?: engineering)?|civil(?: engineering)?|artificial intelligence|data science)\b/i);
    addEvidence(attributeEvidence, doc.id, text, "branch", foundBranches, m);
  }

  // 5. Graduation year requirement
  const gradMatch = text.match(
    /\b(?:class\s+of|batch(?:\s+of)?|graduating(?:\s+in)?|graduation\s+year|passout)\s*:?\s*(20\d{2})\b/i
  ) ?? text.match(/\b(20\d{2})\s+(?:batch|passout|graduates|graduating)\b/i);
  if (gradMatch) {
    requirements.graduationYear = parseInt(gradMatch[1], 10);
    addEvidence(attributeEvidence, doc.id, text, "graduationYear", requirements.graduationYear, gradMatch);
  }

  const versionMatch = text.match(
    /\b(?:policy\s*(?:version|v(?:er)?\.?|rev(?:ision)?\.?)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9.-]*)|(?:version|v(?:er)?\.?)\s*([A-Za-z0-9][A-Za-z0-9.-]*)\s+(?:policy)\b)/i
  );
  if (versionMatch) {
    const version = (versionMatch[1] ?? versionMatch[2]).trim();
    requirements.policyVersion = version;
    addEvidence(attributeEvidence, doc.id, text, "policyVersion", version, versionMatch);
  }

  const dateMatches = Array.from(text.matchAll(
    /\b(?:effective\s+(?:from|date)|deadline|due\s+date|applications?\s+(?:close|by)|valid\s+(?:from|until)|from)\b[^.;\n]*(?:\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,\s*\d{4})?\b)/gi
  ));
  if (dateMatches.length > 0) {
    requirements.dates = dateMatches.map((match) => match[0].trim());
    for (const match of dateMatches) {
      addEvidence(attributeEvidence, doc.id, text, "date", match[0].trim(), match);
    }
  }

  const conditionMatches = Array.from(text.matchAll(
    /[^.;\n]*(?:must\s+have|must\s+be|requires?|minimum|at\s+least|at\s+most|zero|no\s+active|open\s+to|only)[^.;\n]*[.;]?/gi
  ))
    .map((match) => match[0].replace(/[.;]\s*$/, "").trim())
    .filter((value) => value.length > 0);
  if (conditionMatches.length > 0) {
    requirements.eligibilityConditions = Array.from(new Set(conditionMatches));
    for (const match of text.matchAll(/[^.;\n]*(?:must\s+have|must\s+be|requires?|minimum|at\s+least|at\s+most|zero|no\s+active|open\s+to|only)[^.;\n]*[.;]?/gi)) {
      addEvidence(attributeEvidence, doc.id, text, "eligibilityConditions", match[0].replace(/[.;]\s*$/, "").trim(), match);
    }
  }

  return {
    docId: doc.id,
    company,
    tier: auth.tier,
    isDraft: auth.isDraft,
    isExplicitFinal: auth.isExplicitFinal,
    isRevised: auth.isRevised,
    requirements,
    attributeEvidence,
    rawText: text,
  };
}

function extractBranchesFromText(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const [alias, canonical] of Object.entries(BRANCH_ALIASES)) {
    const regex = new RegExp(`\\b${escapeRegex(alias)}\\b`, "i");
    if (regex.test(lower)) {
      found.add(canonical);
    }
  }
  return Array.from(found);
}

function determineRecordAuthority(text: string): {
  tier: AuthorityTier;
  isDraft: boolean;
  isCorrection: boolean;
} {
  const lower = text.toLowerCase();
  const isCorrection =
    /\b(official\s+correction|correction|corrected|rectified|amended|erratum|update|updated|revised)\b/i.test(
      lower
    );
  const isDraft = /\b(draft|tentative|unverified|provisional|estimated|unofficial)\b/i.test(
    lower
  );

  if (isCorrection && !isDraft) {
    return { tier: 2, isDraft: false, isCorrection: true };
  }
  if (isDraft) {
    return { tier: 0, isDraft: true, isCorrection: false };
  }
  return { tier: 1, isDraft: false, isCorrection: false };
}

function extractStudentFromRecord(text: string, questionStudent: string | null): string | null {
  if (questionStudent) {
    const regex = new RegExp(`\\b${escapeRegex(questionStudent)}\\b`, "i");
    if (regex.test(text)) return questionStudent;
  }

  // Strip prefix labels like "Official correction:" or "Update:"
  const stripped = text.replace(
    /^(?:official\s+correction|correction|update|updated\s+record|revised\s+record|student\s+record|transcript)\s*:\s*/i,
    ""
  );

  const m = stripped.match(
    /^([A-Z][a-zA-Z0-9'’.-]*(?:\s+[A-Z][a-zA-Z0-9'’.-]*)?)(?:['’]s)?\s+(?:has|have|holds|scored|got|achieved|is|cgpa|backlogs|attendance|branch|graduating)/i
  );
  if (m && !STOP_WORDS.has(m[1].toLowerCase())) {
    return cleanEntity(m[1]);
  }

  return null;
}

export function parseStudentRecord(
  doc: DocumentItem,
  questionStudent: string | null
): ParsedStudentRecord | null {
  // If it's clearly a policy doc and doesn't mention a student, skip
  if (isPolicyDocument(doc.text) && !extractStudentFromRecord(doc.text, questionStudent)) {
    return null;
  }

  const text = doc.text;
  const student = extractStudentFromRecord(text, questionStudent);
  const auth = determineRecordAuthority(text);
  const attributes: StudentAttributeValue = {};
  const attributeEvidence: AttributeEvidence[] = [];

  // 1. CGPA
  const cgpaPatterns = [
    /(?:has|have|with|scored|got|is)\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*(?:cgpa|gpa)/i,
    /(?:cgpa|gpa)\s*(?:is|of|:|=)\s*(\d+(?:\.\d+)?)/i,
    /(\d+(?:\.\d+)?)\s*(?:cgpa|gpa)\b/i,
  ];
  for (const pat of cgpaPatterns) {
    const m = text.match(pat);
    if (m) {
      const val = parseFloat(m[1]);
      if (!Number.isNaN(val) && val >= 0 && val <= 10) {
        attributes.cgpa = val;
        addEvidence(attributeEvidence, doc.id, text, "cgpa", val, m);
        break;
      }
    }
  }

  // 2. Backlogs
  if (/\b(?:no|zero|0)\s+(?:active\s+)?backlogs?\b/i.test(text)) {
    attributes.backlogs = 0;
    const m = text.match(/\b(?:no|zero|0)\s+(?:active\s+)?backlogs?\b/i);
    addEvidence(attributeEvidence, doc.id, text, "backlogs", 0, m);
  } else {
    const blMatch =
      text.match(/(\d+)\s+(?:active\s+)?backlogs?\b/i) ??
      text.match(/(?:active\s+)?backlogs?\s*(?:is|are|:|=)\s*(\d+)\b/i);
    if (blMatch) {
      const val = parseInt(blMatch[1], 10);
      if (!Number.isNaN(val) && val >= 0) {
        attributes.backlogs = val;
        addEvidence(attributeEvidence, doc.id, text, "backlogs", val, blMatch);
      }
    }
  }

  // 3. Attendance
  const attMatch =
    text.match(/(\d+(?:\.\d+)?)\s*%\s*attendance/i) ??
    text.match(/attendance\s*(?:is|of|:|=)\s*(\d+(?:\.\d+)?)\s*%/i);
  if (attMatch) {
    const val = parseFloat(attMatch[1]);
    if (!Number.isNaN(val) && val >= 0 && val <= 100) {
      attributes.attendance = val;
      addEvidence(attributeEvidence, doc.id, text, "attendance", val, attMatch);
    }
  }

  // 4. Branch
  const branches = extractBranchesFromText(text);
  if (branches.length === 1 && KNOWN_BRANCH_CODES.has(branches[0])) {
    attributes.branch = branches[0];
    const m = text.match(/\b(?:CSE|CS|IT|ECE|EEE|MECH|CIVIL|AI|AIML|DS|computer science(?: and engineering)?|information technology|electronics(?: and communication)?|mechanical(?: engineering)?|civil(?: engineering)?|artificial intelligence|data science)\b/i);
    addEvidence(attributeEvidence, doc.id, text, "branch", branches[0], m);
  }

  // 5. Graduation year
  const gradMatch =
    text.match(/\b(?:class\s+of|batch(?:\s+of)?|graduating(?:\s+in)?|graduation\s+year)\s*:?\s*(20\d{2})\b/i) ??
    text.match(/\b(20\d{2})\s+(?:batch|passout|graduate)\b/i);
  if (gradMatch) {
    attributes.graduationYear = parseInt(gradMatch[1], 10);
    addEvidence(attributeEvidence, doc.id, text, "graduationYear", attributes.graduationYear, gradMatch);
  }

  if (Object.keys(attributes).length === 0 && !student) {
    return null;
  }

  return {
    docId: doc.id,
    student,
    tier: auth.tier,
    isDraft: auth.isDraft,
    isCorrection: auth.isCorrection,
    attributes,
    attributeEvidence,
    rawText: text,
  };
}

/**
 * Mandatory Output Sanitizer (Runs before EVERY response):
 * - Force decision to "eligible" | "ineligible" | "insufficient_info" (default "insufficient_info")
 * - Filter evidence to ONLY IDs that exist in incoming documents array
 * - Deduplicate evidence
 * - Cap evidence at max 5 IDs
 * - Guarantee evidence has at least 1 ID
 */
export function sanitizeOutput(
  decision: Decision,
  evidence: string[],
  documents: DocumentItem[],
  question: string
): ContextWarResponse {
  const safeDecision: Decision = VALID_DECISIONS.has(decision)
    ? decision
    : "insufficient_info";

  const validIds = new Set(documents.map((d) => d.id));
  const filtered = evidence.filter((id) => validIds.has(id));
  const deduped = Array.from(new Set(filtered)).slice(0, 5);

  if (deduped.length === 0 && documents.length > 0) {
    // Fallback to highest-relevance policy or question-matching document ID
    const { student, company } = parseQuestionEntities(question);
    let bestDoc = documents[0];
    let bestScore = -1;

    for (const doc of documents) {
      let score = 0;
      const lower = doc.text.toLowerCase();
      if (company && lower.includes(company.toLowerCase())) score += 3;
      if (student && lower.includes(student.toLowerCase())) score += 2;
      if (isPolicyDocument(doc.text)) score += 2;
      if (/\b(final|official|revised)\b/i.test(lower)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestDoc = doc;
      }
    }
    deduped.push(bestDoc.id);
  }

  return {
    decision: safeDecision,
    evidence: deduped,
  };
}

interface AttributeResolution<T> {
  status: "resolved" | "missing" | "conflict";
  value?: T;
  docId?: string;
  supersededDocIds: string[];
  conflictingDocIds: string[];
}

function resolveStudentAttribute<K extends keyof StudentAttributeValue>(
  records: ParsedStudentRecord[],
  attr: K
): AttributeResolution<NonNullable<StudentAttributeValue[K]>> {
  const withAttr = records.filter((r) => r.attributes[attr] !== undefined && !r.isDraft);
  if (withAttr.length === 0) {
    return { status: "missing", supersededDocIds: [], conflictingDocIds: [] };
  }

  const maxTier = Math.max(...withAttr.map((r) => r.tier)) as AuthorityTier;
  const topRecords = withAttr.filter((r) => r.tier === maxTier);
  const supersededDocIds = withAttr
    .filter((r) => r.tier < maxTier)
    .map((r) => r.docId);

  const distinctValues = new Set(topRecords.map((r) => String(r.attributes[attr])));
  if (distinctValues.size > 1) {
    return {
      status: "conflict",
      supersededDocIds,
      conflictingDocIds: topRecords.map((r) => r.docId),
    };
  }

  return {
    status: "resolved",
    value: topRecords[0].attributes[attr] as NonNullable<StudentAttributeValue[K]>,
    docId: topRecords[0].docId,
    supersededDocIds,
    conflictingDocIds: [],
  };
}

export interface AuditAnalysis {
  response: ContextWarResponse;
  annotations: DocumentAnnotation[];
  report: AuditReportAnalysis;
}

export interface AuditRequirementAnalysis {
  label: string;
  policyRule: string;
  status: "met" | "not_met" | "missing" | "conflict";
  observedValue?: string;
  sourceRecordIds: string[];
}

export interface AuditReportAnalysis {
  studentName?: string;
  company?: string;
  studentDetails: Array<{
    label: string;
    value: string;
    sourceRecordId: string;
  }>;
  policyRecordIds: string[];
  policyVersion?: string;
  requirements: AuditRequirementAnalysis[];
  explanation: string;
  missingInformation: string[];
  conflicts: string[];
}

export function auditEligibility(input: ContextWarRequest): AuditAnalysis {
  const documents = Array.isArray(input.documents) ? input.documents : [];
  const question = typeof input.question === "string" ? input.question : "";
  const { student, company } = parseQuestionEntities(question);

  // 1. Parse all documents
  const parsedPolicies: ParsedPolicy[] = [];
  const parsedRecords: ParsedStudentRecord[] = [];

  for (const doc of documents) {
    const policy = parsePolicyDocument(doc, company);
    if (policy) {
      parsedPolicies.push(policy);
    }
    const record = parseStudentRecord(doc, student);
    if (record) {
      parsedRecords.push(record);
    }
  }

  // 2. Filter policies relevant to the target company
  const relevantPolicies = company
    ? parsedPolicies.filter((p) => namesMatch(p.company, company))
    : parsedPolicies;

  // Select winning policy by authority tier
  const nonDraftPolicies = relevantPolicies.filter((p) => !p.isDraft);
  let activePolicy: ParsedPolicy | null = null;
  let policyConflictDocs: string[] = [];

  if (nonDraftPolicies.length > 0) {
    const maxPolicyTier = Math.max(...nonDraftPolicies.map((p) => p.tier)) as AuthorityTier;
    // If there are revised policies among top tier, prefer revised
    const topTierPolicies = nonDraftPolicies.filter((p) => p.tier === maxPolicyTier);
    const revisedTop = topTierPolicies.filter((p) => p.isRevised);
    const finalists = revisedTop.length > 0 ? revisedTop : topTierPolicies;

    if (finalists.length === 1) {
      activePolicy = finalists[0];
    } else {
      // Check if multiple equal-authority final policies contradict each other
      const serialized = new Set(finalists.map((p) => JSON.stringify(p.requirements)));
      if (serialized.size > 1) {
        policyConflictDocs = finalists.map((p) => p.docId);
      } else {
        activePolicy = finalists[0];
      }
    }
  }

  // 3. Filter student records relevant to target student
  const relevantRecords = student
    ? parsedRecords.filter((r) => namesMatch(r.student, student))
    : parsedRecords;
  const reportRequirements: AuditRequirementAnalysis[] = [];
  const missingInformation: string[] = [];
  const conflicts: string[] = [];

  // 4. Evaluate Decision & Minimal Proof Evidence
  let rawDecision: Decision = "insufficient_info";
  let rawEvidence: string[] = [];

  if (policyConflictDocs.length > 0) {
    rawDecision = "insufficient_info";
    rawEvidence = policyConflictDocs;
    conflicts.push(
      `Conflicting applicable policy requirements in records: ${policyConflictDocs.join(", ")}.`
    );
  } else if (!activePolicy) {
    rawDecision = "insufficient_info";
    if (relevantPolicies.length > 0) {
      rawEvidence = [relevantPolicies[0].docId];
      missingInformation.push(
        `No finalized applicable policy could be selected from records: ${relevantPolicies
          .map((policy) => policy.docId)
          .join(", ")}.`
      );
    } else {
      missingInformation.push(
        "No applicable policy record was identified in the supplied documents."
      );
    }
  } else {
    const req = activePolicy.requirements;
    const requiredAttrs: StudentAttributeKey[] = [];
    if (req.minCgpa !== undefined) requiredAttrs.push("cgpa");
    if (req.maxBacklogs !== undefined) requiredAttrs.push("backlogs");
    if (req.minAttendance !== undefined) requiredAttrs.push("attendance");
    if (req.allowedBranches !== undefined) requiredAttrs.push("branch");
    if (req.graduationYear !== undefined) requiredAttrs.push("graduationYear");

    if (requiredAttrs.length === 0) {
      rawDecision = "insufficient_info";
      rawEvidence = [activePolicy.docId];
      missingInformation.push(
        `Policy record ${activePolicy.docId} did not provide a supported eligibility requirement.`
      );
    } else {
      const disqualifyingRecordIds: string[] = [];
      const supportingRecordIds: string[] = [];
      const conflictRecordIds: string[] = [];
      let hasMissing = false;

      for (const attr of requiredAttrs) {
        const definition = {
          cgpa: {
            label: "CGPA",
            policyRule: `At least ${req.minCgpa}`,
          },
          backlogs: {
            label: "Active backlogs",
            policyRule: `No more than ${req.maxBacklogs}`,
          },
          attendance: {
            label: "Attendance",
            policyRule: `At least ${req.minAttendance}%`,
          },
          branch: {
            label: "Branch",
            policyRule: `One of: ${(req.allowedBranches ?? []).join(", ")}`,
          },
          graduationYear: {
            label: "Graduation year",
            policyRule: `Exactly ${req.graduationYear}`,
          },
        }[attr];
        const res = resolveStudentAttribute(relevantRecords, attr);
        if (res.status === "missing") {
          hasMissing = true;
          reportRequirements.push({
            ...definition,
            status: "missing",
            sourceRecordIds: [],
          });
          missingInformation.push(
            `${definition.label} (${definition.policyRule}) - no matching student value was found.`
          );
          continue;
        }
        if (res.status === "conflict") {
          conflictRecordIds.push(...res.conflictingDocIds);
          reportRequirements.push({
            ...definition,
            status: "conflict",
            sourceRecordIds: res.conflictingDocIds,
          });
          conflicts.push(
            `${definition.label} has conflicting values in records: ${res.conflictingDocIds.join(", ")}.`
          );
          continue;
        }

        const val = res.value;
        const docId = res.docId!;
        const observedValue = String(val);
        let passed = true;

        if (attr === "cgpa" && req.minCgpa !== undefined) {
          passed = (val as number) >= req.minCgpa;
        } else if (attr === "backlogs" && req.maxBacklogs !== undefined) {
          passed = (val as number) <= req.maxBacklogs;
        } else if (attr === "attendance" && req.minAttendance !== undefined) {
          passed = (val as number) >= req.minAttendance;
        } else if (attr === "branch" && req.allowedBranches !== undefined) {
          passed = req.allowedBranches.includes(val as string);
        } else if (attr === "graduationYear" && req.graduationYear !== undefined) {
          passed = (val as number) === req.graduationYear;
        }

        if (!passed) {
          disqualifyingRecordIds.push(docId);
        } else {
          supportingRecordIds.push(docId);
        }
        reportRequirements.push({
          ...definition,
          status: passed ? "met" : "not_met",
          observedValue,
          sourceRecordIds: [docId],
        });
      }

      // Precedence: Disqualifier > Missing/Conflict > Eligible
      if (disqualifyingRecordIds.length > 0) {
        rawDecision = "ineligible";
        rawEvidence = [activePolicy.docId, ...disqualifyingRecordIds];
      } else if (conflictRecordIds.length > 0) {
        rawDecision = "insufficient_info";
        rawEvidence = [activePolicy.docId, ...conflictRecordIds];
      } else if (hasMissing) {
        rawDecision = "insufficient_info";
        rawEvidence = [activePolicy.docId];
      } else {
        rawDecision = "eligible";
        rawEvidence = [activePolicy.docId, ...supportingRecordIds];
      }
    }
  }

  const studentDetailLabels: Array<
    [keyof StudentAttributeValue, string]
  > = [
    ["cgpa", "CGPA"],
    ["backlogs", "Active backlogs"],
    ["attendance", "Attendance"],
    ["branch", "Branch"],
    ["graduationYear", "Graduation year"],
  ];
  const studentDetails = relevantRecords.flatMap((record) =>
    studentDetailLabels.flatMap(([attribute, label]) => {
      const value = record.attributes[attribute];
      return value === undefined
        ? []
        : [
            {
              label,
              value: String(value),
              sourceRecordId: record.docId,
            },
          ];
    })
  );
  const failedRequirements = reportRequirements
    .filter((requirement) => requirement.status === "not_met")
    .map(
      (requirement) =>
        `${requirement.label} was ${requirement.observedValue}; policy requires ${requirement.policyRule}.`
    );
  const explanation =
    responseExplanation(rawDecision, failedRequirements, missingInformation, conflicts);
  const report: AuditReportAnalysis = {
    ...(student ? { studentName: student } : {}),
    ...(company ? { company } : {}),
    studentDetails,
    policyRecordIds: activePolicy
      ? [activePolicy.docId]
      : policyConflictDocs.length > 0
        ? policyConflictDocs
        : [],
    ...(activePolicy?.requirements.policyVersion
      ? { policyVersion: activePolicy.requirements.policyVersion }
      : {}),
    requirements: reportRequirements,
    explanation,
    missingInformation,
    conflicts,
  };

  const response = sanitizeOutput(rawDecision, rawEvidence, documents, question);
  const citedSet = new Set(response.evidence);

  // 5. Build UI-only Document Inspector annotations
  const policyById = new Map(parsedPolicies.map((p) => [p.docId, p]));
  const recordById = new Map(parsedRecords.map((r) => [r.docId, r]));

  const annotations: DocumentAnnotation[] = documents.map((doc) => {
    const isCited = citedSet.has(doc.id);
    const pol = policyById.get(doc.id);
    const rec = recordById.get(doc.id);

    if (pol) {
      if (isCited) {
        return {
          docId: doc.id,
          cited: true,
          category: "policy",
          statusLabel: pol.isDraft ? "DRAFT POLICY (FALLBACK)" : "FINAL POLICY",
          reason:
            response.decision === "insufficient_info" && policyConflictDocs.includes(doc.id)
              ? "Cited due to conflicting equal-authority policy requirements."
              : pol.isDraft
              ? "No finalized policy found; cited as the only relevant draft policy."
              : `Authoritative policy for ${pol.company ?? "target drive"}.`,
        };
      }
      if (company && !namesMatch(pol.company, company)) {
        return {
          docId: doc.id,
          cited: false,
          category: "policy",
          statusLabel: "OTHER COMPANY",
          reason: `Excluded: applies to ${pol.company ?? "another company"}, not ${company}.`,
        };
      }
      if (pol.isDraft) {
        return {
          docId: doc.id,
          cited: false,
          category: "policy",
          statusLabel: "OVERRIDDEN DRAFT",
          reason: "Excluded: draft/tentative policy overridden by final/official policy.",
        };
      }
      return {
        docId: doc.id,
        cited: false,
        category: "policy",
        statusLabel: "SUPERSEDED POLICY",
        reason: "Excluded: superseded by a higher-authority or revised policy.",
      };
    }

    if (rec) {
      if (isCited) {
        return {
          docId: doc.id,
          cited: true,
          category: "record",
          statusLabel: rec.isCorrection ? "OFFICIAL CORRECTION" : "ACTIVE RECORD",
          reason:
            response.decision === "ineligible"
              ? `Disqualifying record for ${rec.student ?? "target student"}.`
              : response.decision === "insufficient_info"
              ? `Conflicting official record for ${rec.student ?? "target student"}.`
              : `Verifies active requirement for ${rec.student ?? "target student"}.`,
        };
      }
      if (student && !namesMatch(rec.student, student)) {
        return {
          docId: doc.id,
          cited: false,
          category: "record",
          statusLabel: "UNRELATED STUDENT",
          reason: `Excluded: belongs to ${rec.student ?? "another student"}, not ${student}.`,
        };
      }
      if (rec.isDraft) {
        return {
          docId: doc.id,
          cited: false,
          category: "record",
          statusLabel: "UNVERIFIED DRAFT",
          reason: "Excluded: tentative/unverified student record.",
        };
      }
      if (response.decision === "ineligible") {
        return {
          docId: doc.id,
          cited: false,
          category: "record",
          statusLabel: "NOT DISQUALIFYING",
          reason: "Excluded for minimal proof: student already failed another requirement.",
        };
      }
      if (response.decision === "insufficient_info") {
        return {
          docId: doc.id,
          cited: false,
          category: "record",
          statusLabel: "NOT NEEDED",
          reason: "Excluded for minimal proof: does not resolve the missing/conflicting requirement.",
        };
      }
      return {
        docId: doc.id,
        cited: false,
        category: "record",
        statusLabel: "SUPERSEDED / REDUNDANT",
        reason: "Excluded: overridden by an official correction or redundant.",
      };
    }

    return {
      docId: doc.id,
      cited: isCited,
      category: "other",
      statusLabel: isCited ? "FALLBACK CITED" : "IRRELEVANT",
      reason: isCited
        ? "Cited as fallback document."
        : "Excluded: no matching policy criteria or student attributes found.",
    };
  });

  return { response, annotations, report };
}

function responseExplanation(
  decision: Decision,
  failedRequirements: string[],
  missingInformation: string[],
  conflicts: string[]
): string {
  if (decision === "eligible") {
    return "All identified eligibility requirements were satisfied by the available records.";
  }
  if (decision === "ineligible") {
    return `The student did not meet the following policy requirement(s): ${failedRequirements.join(" ")}`;
  }
  const reasons = [...conflicts, ...missingInformation];
  return reasons.length > 0
    ? `Eligibility could not be confirmed. ${reasons.join(" ")}`
    : "Eligibility could not be confirmed from the available policy and student records.";
}

export interface ParsedDocumentCollection {
  policies: ParsedPolicy[];
  studentRecords: ParsedStudentRecord[];
  attributeEvidence: AttributeEvidence[];
}

export function extractAttributeEvidence(input: ContextWarRequest): ParsedDocumentCollection {
  const documents = Array.isArray(input.documents) ? input.documents : [];
  const question = typeof input.question === "string" ? input.question : "";
  const { student, company } = parseQuestionEntities(question);
  const policies: ParsedPolicy[] = [];
  const studentRecords: ParsedStudentRecord[] = [];
  const attributeEvidence: AttributeEvidence[] = [];

  for (const doc of documents) {
    const policy = parsePolicyDocument(doc, company);
    if (policy) {
      policies.push(policy);
      attributeEvidence.push(...policy.attributeEvidence);
    }

    const record = parseStudentRecord(doc, student);
    if (record) {
      studentRecords.push(record);
      attributeEvidence.push(...record.attributeEvidence);
    }
  }

  return { policies, studentRecords, attributeEvidence };
}

export function evaluateEligibility(input: ContextWarRequest): ContextWarResponse {
  return auditEligibility(input).response;
}
