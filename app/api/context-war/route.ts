import { NextRequest, NextResponse } from "next/server";
import {
  evaluateEligibility,
  sanitizeOutput,
  type ContextWarRequest,
  type DocumentItem,
} from "@/lib/contextWarEngine";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }

  const raw = body as Record<string, unknown>;
  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  if (!question) {
    return NextResponse.json(
      { error: "Field 'question' must be a non-empty string." },
      { status: 400 }
    );
  }

  if (!Array.isArray(raw.documents)) {
    return NextResponse.json(
      { error: "Field 'documents' must be an array of { id, text }." },
      { status: 400 }
    );
  }

  const documents: DocumentItem[] = [];
  for (const item of raw.documents) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as Record<string, unknown>).id === "string" &&
      typeof (item as Record<string, unknown>).text === "string"
    ) {
      documents.push({
        id: (item as Record<string, unknown>).id as string,
        text: (item as Record<string, unknown>).text as string,
      });
    } else {
      return NextResponse.json(
        { error: "Each document must have string 'id' and string 'text'." },
        { status: 400 }
      );
    }
  }

  if (documents.length === 0) {
    return NextResponse.json(
      { error: "Field 'documents' must contain at least one document." },
      { status: 400 }
    );
  }

  const payload: ContextWarRequest = {
    caseId: typeof raw.caseId === "string" ? raw.caseId : undefined,
    question,
    documents,
  };

  const result = evaluateEligibility(payload);
  // Mandatory output sanitizer before every response
  const sanitized = sanitizeOutput(
    result.decision,
    result.evidence,
    documents,
    question
  );

  return NextResponse.json({
    decision: sanitized.decision,
    evidence: sanitized.evidence,
  });
}
