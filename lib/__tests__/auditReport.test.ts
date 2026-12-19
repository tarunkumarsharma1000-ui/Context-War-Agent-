import { describe, expect, it } from "vitest";
import {
  auditEligibility,
  type ContextWarRequest,
} from "../contextWarEngine";
import {
  createAuditReportData,
  generateAuditReportPdf,
} from "../auditReport";

const eligibleCase: ContextWarRequest = {
  question: "Is Asha eligible for Nexa?",
  documents: [
    {
      id: "POLICY-NX-32",
      text: "Nexa final policy version 3.2: requires a CGPA of at least 7.0 and zero active backlogs.",
    },
    { id: "STUDENT-A1", text: "Asha has a 7.4 CGPA." },
    { id: "STUDENT-A2", text: "Asha has no active backlogs." },
  ],
};

async function getPdfText(input: ContextWarRequest): Promise<string> {
  const result = auditEligibility(input).response;
  const report = createAuditReportData(input, result);
  const pdf = generateAuditReportPdf(report);
  return new TextDecoder().decode(await pdf.arrayBuffer());
}

describe("audit report PDF", () => {
  it("generates a readable PDF with report details and original evidence IDs", async () => {
    const pdfText = await getPdfText(eligibleCase);

    expect(pdfText.startsWith("%PDF-")).toBe(true);
    expect(pdfText).toContain("Placement Eligibility Audit Report");
    expect(pdfText).toContain("ELIGIBLE");
    expect(pdfText).toContain("Asha");
    expect(pdfText).toContain("Nexa");
    expect(pdfText).toContain("POLICY-NX-32");
    expect(pdfText).toContain("version 3.2");
    expect(pdfText).toContain("STUDENT-A1");
    expect(pdfText).toContain("STUDENT-A2");
    expect(pdfText).toContain("MET");
  });

  it("supports ineligible and insufficient_info decisions in generated PDFs", async () => {
    const ineligibleCase: ContextWarRequest = {
      question: "Is Vikram eligible for Zenith?",
      documents: [
        {
          id: "POLICY-Z",
          text: "Zenith final policy version 2.0: requires a CGPA of at least 7.5.",
        },
        { id: "RECORD-V", text: "Vikram has a 7.1 CGPA." },
      ],
    };
    const conflictCase: ContextWarRequest = {
      question: "Is Priya eligible for Acme?",
      documents: [
        { id: "POLICY-A", text: "Acme final policy: requires a CGPA of at least 7.0." },
        { id: "PRIYA-1", text: "Priya has a 7.6 CGPA." },
        { id: "PRIYA-2", text: "Priya has a 6.4 CGPA." },
      ],
    };

    const ineligiblePdf = await getPdfText(ineligibleCase);
    const conflictPdf = await getPdfText(conflictCase);

    expect(ineligiblePdf).toContain("INELIGIBLE");
    expect(ineligiblePdf).toContain("RECORD-V");
    expect(conflictPdf).toContain("INSUFFICIENT INFORMATION");
    expect(conflictPdf).toContain("PRIYA-1");
    expect(conflictPdf).toContain("PRIYA-2");
    expect(conflictPdf).toContain("CONFLICT");
  });

  it("reports missing requirements without inventing student values", async () => {
    const missingCase: ContextWarRequest = {
      question: "Is Meera eligible for OrbitTech?",
      documents: [
        {
          id: "POLICY-O",
          text: "OrbitTech final policy: requires a CGPA of at least 7.5 and zero active backlogs.",
        },
        { id: "MEERA-1", text: "Meera has an 8.4 CGPA." },
      ],
    };
    const pdfText = await getPdfText(missingCase);

    expect(pdfText).toContain("INSUFFICIENT INFORMATION");
    expect(pdfText).toContain("Active backlogs");
    expect(pdfText).toContain("MISSING INFORMATION");
    expect(pdfText).toContain("no matching student value was found");
    expect(pdfText).not.toContain("Observed: 0");
  });

  it("keeps long supporting records readable across multiple PDF pages", async () => {
    const longCase: ContextWarRequest = {
      ...eligibleCase,
      documents: [
        eligibleCase.documents[0],
        {
          id: "STUDENT-LONG",
          text: `Asha has a 7.4 CGPA. ${"Additional verified record detail. ".repeat(180)} FINAL RECORD MARKER.`,
        },
        eligibleCase.documents[2],
      ],
    };
    const pdfText = await getPdfText(longCase);

    expect(pdfText).toContain("FINAL RECORD MARKER");
    expect((pdfText.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });
});
