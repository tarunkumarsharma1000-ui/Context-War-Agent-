import type { ContextWarRequest } from "./contextWarEngine";

export const PRESET_CASES: Record<
  "asha-demo" | "draft-override" | "missing-info",
  { label: string; payload: ContextWarRequest }
> = {
  "asha-demo": {
    label: "Load Asha (Nexa) Demo Case",
    payload: {
      caseId: "asha-nexa-demo",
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
        {
          id: "D3",
          text: "Asha has a 7.2 CGPA.",
        },
        {
          id: "D4",
          text: "Rohan has 2 active backlogs.",
        },
        {
          id: "D5",
          text: "Asha has no active backlogs.",
        },
      ],
    },
  },
  "draft-override": {
    label: "Load Draft Override Case",
    payload: {
      caseId: "draft-override-02",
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
        {
          id: "D3",
          text: "Vikram has a 7.1 CGPA.",
        },
        {
          id: "D4",
          text: "Official correction: Vikram has a 7.8 CGPA.",
        },
        {
          id: "D5",
          text: "Vikram has 1 active backlog.",
        },
        {
          id: "D6",
          text: "Vikram has 85% attendance.",
        },
      ],
    },
  },
  "missing-info": {
    label: "Load Missing Info Case",
    payload: {
      caseId: "missing-info-03",
      question: "Is Meera eligible for OrbitTech?",
      documents: [
        {
          id: "D1",
          text: "OrbitTech final policy: requires a CGPA of at least 7.5, zero active backlogs, and 80% minimum attendance.",
        },
        {
          id: "D2",
          text: "Meera has an 8.4 CGPA.",
        },
        {
          id: "D3",
          text: "Meera has no active backlogs.",
        },
        {
          id: "D4",
          text: "Kiran has 78% attendance.",
        },
      ],
    },
  },
};
