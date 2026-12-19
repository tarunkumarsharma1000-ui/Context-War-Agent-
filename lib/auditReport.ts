import { jsPDF } from "jspdf";
import {
  auditEligibility,
  type ContextWarRequest,
  type ContextWarResponse,
  type Decision,
} from "@/lib/contextWarEngine";

const PROJECT_NAME = "Context War — Campus Placement Eligibility Auditor";
const REPORT_TITLE = "Placement Eligibility Audit Report";

export interface AuditReportData {
  projectName: string;
  title: string;
  decision: Decision;
  question: string;
  studentName?: string;
  company?: string;
  studentDetails: Array<{
    label: string;
    value: string;
    sourceRecordId: string;
  }>;
  policyRecordIds: string[];
  policyVersion?: string;
  requirements: ReturnType<typeof auditEligibility>["report"]["requirements"];
  supportingEvidence: Array<{ recordId: string; text: string }>;
  explanation: string;
  missingInformation: string[];
  conflicts: string[];
  fileName: string;
}

export function createAuditReportData(
  input: ContextWarRequest,
  result: ContextWarResponse
): AuditReportData {
  const analysis = auditEligibility(input);
  const safeEvidenceIds = new Set(result.evidence);
  const subject = analysis.report.studentName ?? input.caseId ?? "audit";
  const fileName = `${subject}-eligibility-audit-report`
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

  return {
    projectName: PROJECT_NAME,
    title: REPORT_TITLE,
    decision: result.decision,
    question: input.question,
    ...(analysis.report.studentName
      ? { studentName: analysis.report.studentName }
      : {}),
    ...(analysis.report.company ? { company: analysis.report.company } : {}),
    studentDetails: analysis.report.studentDetails,
    policyRecordIds: analysis.report.policyRecordIds,
    ...(analysis.report.policyVersion
      ? { policyVersion: analysis.report.policyVersion }
      : {}),
    requirements: analysis.report.requirements,
    supportingEvidence: input.documents
      .filter((document) => safeEvidenceIds.has(document.id))
      .map((document) => ({ recordId: document.id, text: document.text })),
    explanation: analysis.report.explanation,
    missingInformation: analysis.report.missingInformation,
    conflicts: analysis.report.conflicts,
    fileName: `${fileName || "audit"}.pdf`,
  };
}

export function generateAuditReportPdf(report: AuditReportData): Blob {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 20;

  pdf.setProperties({
    title: report.title,
    subject: report.projectName,
    author: report.projectName,
  });

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - 18) {
      pdf.addPage();
      y = 20;
    }
  };

  const addParagraph = (
    text: string,
    options: { fontSize?: number; color?: [number, number, number] } = {}
  ) => {
    const fontSize = options.fontSize ?? 10;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(fontSize);
    pdf.setTextColor(...(options.color ?? [51, 65, 85]));
    const lines = pdf.splitTextToSize(text, contentWidth);
    const lineHeight = fontSize * 0.48;
    let lineIndex = 0;
    while (lineIndex < lines.length) {
      const availableLines = Math.floor(
        (pageHeight - 18 - y - 2) / lineHeight
      );
      if (availableLines < 1) {
        pdf.addPage();
        y = 20;
        continue;
      }
      const pageLines = lines.slice(lineIndex, lineIndex + availableLines);
      pdf.text(pageLines, margin, y);
      lineIndex += pageLines.length;
      y += pageLines.length * lineHeight + 2;
      if (lineIndex < lines.length) {
        pdf.addPage();
        y = 20;
      }
    }
  };

  const addSection = (title: string) => {
    ensureSpace(14);
    y += 3;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    pdf.text(title.toUpperCase(), margin, y);
    y += 3;
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 6;
  };

  pdf.setFillColor(6, 95, 70);
  pdf.rect(0, 0, pageWidth, 43, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(209, 250, 229);
  pdf.text(report.projectName, margin, 15);
  pdf.setFontSize(20);
  pdf.setTextColor(255, 255, 255);
  pdf.text(report.title, margin, 27);
  y = 53;

  addSection("Audit question");
  addParagraph(report.question);

  addSection("Final eligibility verdict");
  const verdictLabels: Record<Decision, string> = {
    eligible: "ELIGIBLE",
    ineligible: "INELIGIBLE",
    insufficient_info: "INSUFFICIENT INFORMATION",
  };
  const verdictColors: Record<Decision, [number, number, number]> = {
    eligible: [4, 120, 87],
    ineligible: [190, 24, 93],
    insufficient_info: [180, 83, 9],
  };
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.setTextColor(...verdictColors[report.decision]);
  pdf.text(verdictLabels[report.decision], margin, y);
  y += 9;

  addSection("Student and placement details");
  if (report.studentName) addParagraph(`Student: ${report.studentName}`);
  if (report.company) addParagraph(`Company / drive: ${report.company}`);
  if (report.studentDetails.length > 0) {
    for (const detail of report.studentDetails) {
      const value =
        detail.label === "Attendance" ? `${detail.value}%` : detail.value;
      addParagraph(`${detail.label}: ${value}  |  Source record: ${detail.sourceRecordId}`);
    }
  } else if (!report.studentName && !report.company) {
    addParagraph("No student or company details were identified in the supplied information.");
  }

  addSection("Applicable policy");
  if (report.policyRecordIds.length > 0) {
    addParagraph(`Policy record(s): ${report.policyRecordIds.join(", ")}`);
  } else {
    addParagraph("No applicable policy record was identified.");
  }
  addParagraph(
    `Policy version: ${report.policyVersion ?? "Not identified in the supplied policy record."}`
  );

  addSection("Requirement-by-requirement breakdown");
  if (report.requirements.length === 0) {
    addParagraph("No individual requirement outcomes were available to report.");
  }
  for (const requirement of report.requirements) {
    const statusLabels = {
      met: "MET",
      not_met: "NOT MET",
      missing: "MISSING INFORMATION",
      conflict: "CONFLICT",
    };
    const observed = requirement.observedValue
      ? ` Observed: ${requirement.observedValue}.`
      : "";
    const sourceIds =
      requirement.sourceRecordIds.length > 0
        ? ` Evidence record(s): ${requirement.sourceRecordIds.join(", ")}.`
        : "";
    addParagraph(
      `${requirement.label} - ${statusLabels[requirement.status]}. Policy: ${requirement.policyRule}.${observed}${sourceIds}`,
      { fontSize: 9 }
    );
  }

  addSection("Decision explanation");
  addParagraph(report.explanation);

  addSection("Missing information");
  if (report.missingInformation.length === 0) {
    addParagraph("None identified by the audit.");
  } else {
    for (const item of report.missingInformation) addParagraph(`- ${item}`);
  }

  addSection("Detected conflicts");
  if (report.conflicts.length === 0) {
    addParagraph("None identified by the audit.");
  } else {
    for (const item of report.conflicts) addParagraph(`- ${item}`);
  }

  addSection("Supporting evidence");
  if (report.supportingEvidence.length === 0) {
    addParagraph("No supporting evidence records were cited by the audit.");
  } else {
    for (const evidence of report.supportingEvidence) {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.setTextColor(4, 120, 87);
      ensureSpace(8);
      pdf.text(`Record ID: ${evidence.recordId}`, margin, y);
      y += 5;
      addParagraph(evidence.text, { fontSize: 9 });
      y += 2;
    }
  }

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(report.projectName, margin, pageHeight - 7);
    pdf.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 7, {
      align: "right",
    });
  }

  return pdf.output("blob");
}
