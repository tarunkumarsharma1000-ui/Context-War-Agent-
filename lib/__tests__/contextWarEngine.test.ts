import { describe, expect, it } from "vitest";
import {
  evaluateEligibility,
  extractAttributeEvidence,
  parsePolicyDocument,
  parseStudentRecord,
  sanitizeOutput,
} from "../contextWarEngine";

describe("contextWarEngine", () => {
  it("passes the built-in Asha (Nexa) demo case exactly", () => {
    const res = evaluateEligibility({
      question: "Is Asha eligible for Nexa?",
      documents: [
        {
          id: "D1",
          text: "Nexa final policy: requires a CGPA of at least 7.0 and zero active backlogs.",
        },
        {
          id: "D2",
          text: "Nexa draft policy: requires a CGPA of at least 7.5.",
        },
        { id: "D3", text: "Asha has a 7.2 CGPA." },
        { id: "D4", text: "Rohan has 2 active backlogs." },
        { id: "D5", text: "Asha has no active backlogs." },
      ],
    });

    expect(res).toEqual({
      decision: "eligible",
      evidence: ["D1", "D3", "D5"],
    });
  });

  it("enforces official correction record override and disqualifier minimal proof", () => {
    const res = evaluateEligibility({
      question: "Is Vikram eligible for Zenith?",
      documents: [
        {
          id: "D1",
          text: "Zenith tentative draft policy: requires CGPA of at least 6.5 and allows up to 1 active backlog.",
        },
        {
          id: "D2",
          text: "Zenith official revised policy: requires CGPA of at least 7.5, zero active backlogs, and attendance of at least 80%.",
        },
        { id: "D3", text: "Vikram has a 7.1 CGPA." },
        { id: "D4", text: "Official correction: Vikram has a 7.8 CGPA." },
        { id: "D5", text: "Vikram has 1 active backlog." },
        { id: "D6", text: "Vikram has 85% attendance." },
      ],
    });

    // Vikram fails active backlogs (1 > 0). Should cite ONLY final policy D2 + disqualifying D5.
    expect(res).toEqual({
      decision: "ineligible",
      evidence: ["D2", "D5"],
    });
  });

  it("returns insufficient_info when a required attribute is missing", () => {
    const res = evaluateEligibility({
      question: "Is Meera eligible for OrbitTech?",
      documents: [
        {
          id: "D1",
          text: "OrbitTech final policy: requires a CGPA of at least 7.5, zero active backlogs, and 80% minimum attendance.",
        },
        { id: "D2", text: "Meera has an 8.4 CGPA." },
        { id: "D3", text: "Meera has no active backlogs." },
        { id: "D4", text: "Kiran has 78% attendance." },
      ],
    });

    expect(res.decision).toBe("insufficient_info");
    expect(res.evidence).toEqual(["D1"]);
  });

  it("returns insufficient_info when two equal-authority official records conflict", () => {
    const res = evaluateEligibility({
      question: "Is Priya eligible for Acme?",
      documents: [
        { id: "D1", text: "Acme final policy: requires CGPA >= 7.0." },
        { id: "D2", text: "Priya has a 7.6 CGPA." },
        { id: "D3", text: "Priya has a 6.4 CGPA." },
      ],
    });

    expect(res.decision).toBe("insufficient_info");
    expect(res.evidence).toEqual(["D1", "D2", "D3"]);
  });

  it("evaluates branch and graduation year requirements accurately", () => {
    const res = evaluateEligibility({
      question: "Is Arjun eligible for CloudNine?",
      documents: [
        {
          id: "P1",
          text: "CloudNine final policy: open to CSE and IT branches only, Class of 2026, minimum 7.0 CGPA.",
        },
        {
          id: "S1",
          text: "Arjun is in CSE branch, graduating in 2026, and has a 7.5 CGPA.",
        },
        { id: "S2", text: "Other company policy: requires 9.0 CGPA." },
      ],
    });

    expect(res).toEqual({
      decision: "eligible",
      evidence: ["P1", "S1"],
    });
  });

  it("extracts policy attributes with exact source-record links and preserves IDs", () => {
    const doc = {
      id: "POLICY-2026",
      text: "Nexa final policy version 3.2: requires a CGPA of at least 7.0. Open to CSE and IT branches only. Applications close on 2026-12-31.",
    };
    const policy = parsePolicyDocument(doc, "Nexa");

    expect(policy).not.toBeNull();
    expect(policy?.docId).toBe("POLICY-2026");
    expect(policy?.requirements).toMatchObject({
      minCgpa: 7,
      allowedBranches: expect.arrayContaining(["CSE", "IT"]),
      policyVersion: "3.2",
    });
    expect(policy?.requirements.dates).toEqual(
      expect.arrayContaining([expect.stringContaining("2026-12-31")])
    );

    const evidence = extractAttributeEvidence({
      question: "Is Asha eligible for Nexa?",
      documents: [doc],
    });
    expect(evidence.attributeEvidence.length).toBeGreaterThan(0);
    for (const item of evidence.attributeEvidence) {
      expect(item.sourceRecordId).toBe("POLICY-2026");
      expect(doc.text).toContain(item.excerpt);
    }
  });

  it("extracts student attributes and official corrections from their exact records", () => {
    const oldRecord = {
      id: "STUDENT-OLD",
      text: "Asha has a 7.1 CGPA, 1 active backlog, and is in CSE branch.",
    };
    const correction = {
      id: "STUDENT-CORRECTION",
      text: "Official correction: Asha has a 7.8 CGPA.",
    };

    const oldParsed = parseStudentRecord(oldRecord, "Asha");
    const correctedParsed = parseStudentRecord(correction, "Asha");

    expect(oldParsed?.attributes).toMatchObject({
      cgpa: 7.1,
      backlogs: 1,
      branch: "CSE",
    });
    expect(correctedParsed?.tier).toBe(2);
    expect(correctedParsed?.isCorrection).toBe(true);
    expect(correctedParsed?.attributeEvidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attribute: "cgpa",
          value: 7.8,
          sourceRecordId: "STUDENT-CORRECTION",
          sourceText: correction.text,
        }),
      ])
    );
  });

  it("does not fabricate missing policy or student attributes", () => {
    const evidence = extractAttributeEvidence({
      question: "Is Priya eligible for Acme?",
      documents: [
        { id: "P-X", text: "Acme policy: all applicants must submit a transcript." },
        { id: "R-X", text: "Priya submitted a form." },
      ],
    });

    expect(evidence.policies).toHaveLength(1);
    expect(evidence.studentRecords).toHaveLength(1);
    expect(evidence.attributeEvidence).toHaveLength(0);
  });

  it("sanitizes output strictly (dedup, valid IDs, cap 5, min 1)", () => {
    const docs = [
      { id: "D1", text: "Nexa final policy: requires CGPA >= 7.0." },
      { id: "D2", text: "Asha has 7.2 CGPA." },
      { id: "D3", text: "Doc 3" },
      { id: "D4", text: "Doc 4" },
      { id: "D5", text: "Doc 5" },
      { id: "D6", text: "Doc 6" },
    ];

    const s1 = sanitizeOutput(
      "eligible",
      ["D1", "D1", "FAKE_ID", "D2", "D3", "D4", "D5", "D6"],
      docs,
      "Is Asha eligible for Nexa?"
    );
    expect(s1.evidence).toEqual(["D1", "D2", "D3", "D4", "D5"]);

    const s2 = sanitizeOutput(
      "invalid_decision" as never,
      [],
      docs,
      "Is Asha eligible for Nexa?"
    );
    expect(s2.decision).toBe("insufficient_info");
    expect(s2.evidence.length).toBe(1);
    expect(s2.evidence[0]).toBe("D1");
  });
});
