import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/context-war/route";

describe("POST /api/context-war", () => {
  it("returns exact expected JSON for built-in Asha (Nexa) demo case", async () => {
    const req = new NextRequest("http://localhost:3000/api/context-war", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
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
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Object.keys(json).sort()).toEqual(["decision", "evidence"]);
    expect(json).toEqual({
      decision: "eligible",
      evidence: ["D1", "D3", "D5"],
    });
  });

  it("returns 400 on invalid JSON", async () => {
    const req = new NextRequest("http://localhost:3000/api/context-war", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});
