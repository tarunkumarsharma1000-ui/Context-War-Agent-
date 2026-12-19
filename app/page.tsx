"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  LayoutList,
  LoaderCircle,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  auditEligibility,
  type ContextWarRequest,
  type ContextWarResponse,
  type DocumentAnnotation,
  type DocumentItem,
} from "@/lib/contextWarEngine";
import {
  createAuditReportData,
  generateAuditReportPdf,
} from "@/lib/auditReport";
import { PRESET_CASES } from "@/lib/presets";

type InputMode = "simple" | "json";

function formatJson(obj: unknown): string {
  return JSON.stringify(obj, null, 2);
}

function getNextDocId(docs: DocumentItem[]): string {
  let maxNum = 0;
  for (const d of docs) {
    const m = d.id.match(/^D(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `D${maxNum + 1 || docs.length + 1}`;
}

export default function HomePage() {
  const initialPayload = PRESET_CASES["asha-demo"].payload;

  const [mode, setMode] = useState<InputMode>("simple");

  // Simple Mode state
  const [caseId, setCaseId] = useState<string>(initialPayload.caseId ?? "");
  const [question, setQuestion] = useState<string>(initialPayload.question);
  const [documents, setDocuments] = useState<DocumentItem[]>(
    initialPayload.documents
  );

  // JSON Mode state
  const [jsonInput, setJsonInput] = useState<string>(() =>
    formatJson(initialPayload)
  );

  const [inputError, setInputError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  const [lastAuditedPayload, setLastAuditedPayload] =
    useState<ContextWarRequest>(initialPayload);
  const [verdict, setVerdict] = useState<ContextWarResponse>(() => ({
    decision: "eligible",
    evidence: ["D1", "D3", "D5"],
  }));

  // UI-only annotations derived from the audited payload & strict API verdict
  const annotations: DocumentAnnotation[] = useMemo(() => {
    const analysis = auditEligibility(lastAuditedPayload);
    const citedSet = new Set(verdict.evidence);
    return analysis.annotations.map((ann) => ({
      ...ann,
      cited: citedSet.has(ann.docId),
    }));
  }, [lastAuditedPayload, verdict]);

  const annotationMap = useMemo(() => {
    const map = new Map<string, DocumentAnnotation>();
    for (const a of annotations) {
      map.set(a.docId, a);
    }
    return map;
  }, [annotations]);

  const buildSimplePayload = (): ContextWarRequest => ({
    ...(caseId.trim() ? { caseId: caseId.trim() } : {}),
    question: question.trim(),
    documents: documents.map((d) => ({ id: d.id.trim(), text: d.text })),
  });

  const syncSimpleToJson = (payload?: ContextWarRequest) => {
    const target = payload ?? buildSimplePayload();
    setJsonInput(formatJson(target));
  };

  const parseJsonPayload = (rawText: string): ContextWarRequest | null => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      setInputError(
        err instanceof Error
          ? `Invalid JSON: ${err.message}`
          : "Invalid JSON syntax."
      );
      return null;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setInputError("JSON root must be an object with { question, documents }.");
      return null;
    }

    const obj = parsed as Record<string, unknown>;
    if (typeof obj.question !== "string" || !obj.question.trim()) {
      setInputError('Field "question" must be a non-empty string.');
      return null;
    }

    if (!Array.isArray(obj.documents) || obj.documents.length === 0) {
      setInputError(
        'Field "documents" must be a non-empty array of { id, text } objects.'
      );
      return null;
    }

    for (let i = 0; i < obj.documents.length; i++) {
      const doc = obj.documents[i] as Record<string, unknown>;
      if (
        !doc ||
        typeof doc !== "object" ||
        typeof doc.id !== "string" ||
        typeof doc.text !== "string"
      ) {
        setInputError(
          `Document at index ${i} must have string "id" and string "text" fields.`
        );
        return null;
      }
    }

    return {
      caseId: typeof obj.caseId === "string" ? obj.caseId : undefined,
      question: obj.question,
      documents: obj.documents as DocumentItem[],
    };
  };

  const handleModeSwitch = (nextMode: InputMode) => {
    if (nextMode === mode) return;
    setInputError(null);
    setApiError(null);

    if (nextMode === "json") {
      syncSimpleToJson();
      setMode("json");
    } else {
      const parsed = parseJsonPayload(jsonInput);
      if (!parsed) {
        // Keep user in JSON mode so they can fix the syntax error without losing edits
        return;
      }
      setCaseId(parsed.caseId ?? "");
      setQuestion(parsed.question);
      setDocuments(parsed.documents);
      setMode("simple");
    }
  };

  const handleLoadPreset = async (
    key: "asha-demo" | "draft-override" | "missing-info"
  ) => {
    const payload = PRESET_CASES[key].payload;
    setCaseId(payload.caseId ?? "");
    setQuestion(payload.question);
    setDocuments(payload.documents);
    setJsonInput(formatJson(payload));
    setInputError(null);
    setApiError(null);
    setSelectedDocId(null);
    await runAudit(payload);
  };

  const runAudit = async (payload: ContextWarRequest) => {
    setIsLoading(true);
    setApiError(null);
    try {
      const res = await fetch("/api/context-war", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setApiError(data?.error ?? `Request failed with status ${res.status}`);
        return;
      }
      setLastAuditedPayload(payload);
      setVerdict({
        decision: data.decision,
        evidence: data.evidence,
      });
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Failed to reach /api/context-war"
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCheckEligibility = async () => {
    setInputError(null);
    setApiError(null);
    setSelectedDocId(null);

    if (mode === "simple") {
      if (!question.trim()) {
        setInputError("Please enter an eligibility question.");
        return;
      }
      if (documents.length === 0) {
        setInputError("Please add at least one document.");
        return;
      }
      for (let i = 0; i < documents.length; i++) {
        if (!documents[i].id.trim()) {
          setInputError(`Document #${i + 1} needs a Document ID (e.g. D1).`);
          return;
        }
        if (!documents[i].text.trim()) {
          setInputError(
            `Document "${documents[i].id}" cannot be empty. Enter text or remove it.`
          );
          return;
        }
      }
      const payload = buildSimplePayload();
      syncSimpleToJson(payload);
      await runAudit(payload);
    } else {
      const payload = parseJsonPayload(jsonInput);
      if (!payload) return;
      setCaseId(payload.caseId ?? "");
      setQuestion(payload.question);
      setDocuments(payload.documents);
      await runAudit(payload);
    }
  };

  const handleAddDocument = () => {
    const newId = getNextDocId(documents);
    setDocuments((prev) => [...prev, { id: newId, text: "" }]);
  };

  const handleUpdateDocument = (
    index: number,
    field: "id" | "text",
    value: string
  ) => {
    setDocuments((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, [field]: value } : doc))
    );
  };

  const handleRemoveDocument = (index: number) => {
    setDocuments((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(verdict, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadReport = async () => {
    setReportError(null);
    try {
      const report = createAuditReportData(lastAuditedPayload, verdict);
      const pdf = generateAuditReportPdf(report);
      const file = new File([pdf], report.fileName, { type: "application/pdf" });
      const isMobile =
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        window.matchMedia("(pointer: coarse)").matches;

      if (
        isMobile &&
        navigator.share &&
        navigator.canShare?.({ files: [file] })
      ) {
        await navigator.share({ files: [file], title: report.title });
        return;
      }

      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = report.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setReportError(
        err instanceof Error ? err.message : "Could not generate the audit report."
      );
    }
  };

  const handlePillClick = (docId: string) => {
    setSelectedDocId(docId);
    const el = document.getElementById(`doc-card-${docId}`);
    if (el) {
      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      el.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "nearest",
      });
      el.focus({ preventScroll: true });
    }
  };

  const badgeConfig = {
    eligible: {
      label: "ELIGIBLE",
      bg: "bg-emerald-50 border-emerald-200 text-emerald-700",
      icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
    },
    ineligible: {
      label: "INELIGIBLE",
      bg: "bg-rose-50 border-rose-200 text-rose-700",
      icon: <XCircle className="h-5 w-5 text-rose-600" />,
    },
    insufficient_info: {
      label: "INSUFFICIENT INFO",
      bg: "bg-amber-50 border-amber-200 text-amber-800",
      icon: <AlertTriangle className="h-5 w-5 text-amber-600" />,
    },
  }[verdict.decision];
  const decisionSummary = {
    eligible: "The supplied records satisfy the applicable requirements.",
    ineligible: "At least one applicable requirement was not met.",
    insufficient_info:
      "The available policy and student records are not sufficient to confirm eligibility.",
  }[verdict.decision];

  return (
    <div className="auditor-app min-h-screen bg-slate-50 text-slate-900">
      <div className="dashboard-container mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="app-header mb-7 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="brand-lockup">
            <div className="flex items-center gap-3">
              <div className="brand-mark flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 ring-1 ring-blue-100">
                <ShieldCheck className="h-5 w-5 text-blue-700" />
              </div>
              <div>
                <p className="brand-eyebrow">PLACEMENT INTELLIGENCE</p>
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  Context War
                </h1>
              </div>
            </div>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
              Campus Placement Eligibility Auditor
            </p>
            <nav aria-label="Dashboard sections" className="dashboard-nav mt-4 flex flex-wrap gap-2">
              <a href="#case-input">Case input</a>
              <a href="#audit-results">Audit results</a>
              <a href="#document-inspector">Source records</a>
            </nav>
          </div>

          <div className="preset-picker flex flex-wrap items-center gap-2">
            <span className="preset-caption">Try a sample</span>
            {(
              Object.keys(PRESET_CASES) as Array<keyof typeof PRESET_CASES>
            ).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handleLoadPreset(key)}
                disabled={isLoading}
                className="sample-button cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {PRESET_CASES[key].label}
              </button>
            ))}
          </div>
        </header>

        <section className="workspace-intro mb-6" aria-labelledby="workspace-title">
          <div>
            <p className="section-eyebrow">AUDIT WORKSPACE</p>
            <h2 id="workspace-title" className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Make every decision traceable.
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Compare placement policy requirements against student records, then review the evidence behind the result.
            </p>
          </div>
          <div className="workspace-summary" aria-label="Current audit summary">
            <div>
              <span>Records</span>
              <strong>{lastAuditedPayload.documents.length}</strong>
            </div>
            <div>
              <span>Cited</span>
              <strong>{verdict.evidence.length}</strong>
            </div>
            <div>
              <span>Mode</span>
              <strong>{mode === "simple" ? "Simple" : "JSON"}</strong>
            </div>
          </div>
        </section>

        {/* Main Single-Screen Dashboard */}
        <main className="dashboard-grid grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Input Panel (Simple Mode / JSON Mode) */}
          <section id="case-input" aria-labelledby="case-input-title" aria-busy={isLoading} className="dashboard-card input-panel flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <p className="section-eyebrow">01 / PROVIDE CONTEXT</p>
                <h2 id="case-input-title" className="mt-1 text-lg font-bold text-slate-900">
                  Case input
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {mode === "simple"
                    ? "Add an eligibility question and the records that support it."
                    : "Edit the request payload directly as JSON."}
                </p>
              </div>

              {/* Mode Switcher */}
              <div
                role="group"
                aria-label="Input mode"
                className="mode-switch inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
              >
                <button
                  type="button"
                  aria-pressed={mode === "simple"}
                  onClick={() => handleModeSwitch("simple")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    mode === "simple"
                      ? "bg-white text-blue-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  Simple Mode
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "json"}
                  onClick={() => handleModeSwitch("json")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    mode === "json"
                      ? "bg-white text-blue-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  JSON Mode
                </button>
              </div>
            </div>

            {mode === "simple" ? (
              <div className="flex flex-1 flex-col gap-4">
                {/* Question & Optional Case ID */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="field-group sm:col-span-2">
                    <label
                      htmlFor="simple-question"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Eligibility Question
                    </label>
                    <input
                      id="simple-question"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="e.g., Is Asha eligible for Nexa?"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                  <div className="field-group">
                    <label
                      htmlFor="simple-case-id"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Case ID <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="simple-case-id"
                      type="text"
                      value={caseId}
                      onChange={(e) => setCaseId(e.target.value)}
                      placeholder="e.g., case-01"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                </div>

                {/* Document Cards */}
                <div className="records-heading flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Documents ({documents.length})
                  </span>
                  <button
                    id="add-document"
                    type="button"
                    onClick={handleAddDocument}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isLoading}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Document
                  </button>
                </div>

                <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                  {documents.map((doc, idx) => (
                    <div
                      key={idx}
                      className="document-entry rounded-xl border border-slate-200 bg-slate-50/70 p-3 transition focus-within:border-blue-300 focus-within:bg-white"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-slate-500">
                            ID
                          </span>
                          <input
                            type="text"
                            value={doc.id}
                            onChange={(e) =>
                              handleUpdateDocument(idx, "id", e.target.value)
                            }
                            aria-label={`Document ${idx + 1} ID`}
                            className="w-24 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveDocument(idx)}
                          aria-label={`Remove document ${doc.id}`}
                          disabled={documents.length <= 1}
                          title={
                            documents.length <= 1
                              ? "At least one document is required"
                              : "Remove document"
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="sr-only">Remove</span>
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={doc.text}
                        onChange={(e) =>
                          handleUpdateDocument(idx, "text", e.target.value)
                        }
                        placeholder="Enter policy rule or student record in plain English..."
                        aria-label={`Document ${doc.id || idx + 1} text`}
                        className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm leading-6 text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Raw JSON Packet
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    POST /api/context-war
                  </span>
                </div>
                <textarea
                  value={jsonInput}
                  onChange={(e) => setJsonInput(e.target.value)}
                  spellCheck={false}
                  aria-label="Input JSON editor"
                  className="min-h-[420px] flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                />
              </div>
            )}

            {(inputError || apiError) && (
              <div
                role="alert"
                aria-live="assertive"
                className="feedback-error mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              >
                {inputError ?? apiError}
              </div>
            )}

            <div id="audit-progress" aria-live="polite" className="audit-progress mt-4">
              {isLoading ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin text-blue-600" />
                  <span>Reviewing policy and student records...</span>
                </>
              ) : (
                <span>Ready to review {documents.length} source records.</span>
              )}
            </div>

            <button
              id="eligibility-check"
              type="button"
              onClick={handleCheckEligibility}
              disabled={isLoading}
              className="primary-action mt-2 inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
              aria-describedby="audit-progress"
            >
              {isLoading ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              {isLoading ? "Auditing..." : "Check Eligibility"}
            </button>
          </section>

          {/* Right: Verdict + Document Inspector */}
          <div className="results-column flex flex-col gap-6 lg:col-span-6">
            {/* Verdict Panel */}
            <section id="audit-results" aria-labelledby="audit-results-title" aria-live="polite" aria-busy={isLoading} className="dashboard-card results-panel rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-2">
                  <span className="section-eyebrow">
                    02 / AUDIT RESULT
                  </span>
                  <h2 id="audit-results-title" className="text-lg font-bold text-slate-900">
                    Eligibility decision
                  </h2>
                  <div
                    className={`inline-flex w-fit items-center gap-2.5 rounded-xl border px-4 py-2 text-lg font-bold tracking-wide ${badgeConfig.bg}`}
                  >
                    {badgeConfig.icon}
                    <span>{badgeConfig.label}</span>
                  </div>
                  <p className="max-w-md text-sm leading-6 text-slate-600">
                    {decisionSummary}
                  </p>
                </div>

                <div className="result-actions flex flex-wrap gap-2">
                  <button
                    id="download-report"
                    type="button"
                    onClick={handleDownloadReport}
                    className="download-action inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Audit Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 sm:self-center"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Copied JSON</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Response JSON</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {reportError && (
                <p role="alert" aria-live="assertive" className="feedback-error mt-3 text-xs font-medium text-rose-700">
                  Could not download report: {reportError}
                </p>
              )}

              <div className="citation-panel mt-5 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    Supporting evidence
                  </span>
                  <span className="citation-count">
                    {verdict.evidence.length} cited
                  </span>
                </div>
                {verdict.evidence.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {verdict.evidence.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handlePillClick(id)}
                      aria-label={`Jump to cited source record ${id}`}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                        selectedDocId === id
                          ? "border-blue-500 bg-blue-100 text-blue-800 ring-2 ring-blue-500/20"
                          : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                      }`}
                    >
                      {id}
                    </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    No source records were cited for this result.
                  </p>
                )}
                {verdict.evidence.length > 0 && (
                  <p className="mt-2 text-xs text-slate-500">
                    Select a record ID to inspect its original source below.
                  </p>
                )}
              </div>
            </section>

            {/* Document Inspector */}
            <section id="document-inspector" aria-labelledby="document-inspector-title" className="dashboard-card inspector-panel flex-1 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-blue-700" />
                  <div>
                    <p className="section-eyebrow">03 / TRACE THE SOURCES</p>
                    <h2 id="document-inspector-title" className="mt-1 text-lg font-bold text-slate-900">
                      Document inspector
                    </h2>
                  </div>
                </div>
                <span className="record-count">
                  {lastAuditedPayload.documents.length} records
                </span>
              </div>
              <p className="mb-4 text-sm leading-6 text-slate-600">
                Cited records are highlighted. Review each original record and its audit annotation.
              </p>

              <div className="space-y-3">
                {lastAuditedPayload.documents.map((doc) => {
                  const ann = annotationMap.get(doc.id);
                  const isCited = ann?.cited ?? verdict.evidence.includes(doc.id);
                  const isSelected = selectedDocId === doc.id;

                  return (
                    <article
                      key={doc.id}
                      id={`doc-card-${doc.id}`}
                      tabIndex={-1}
                      className={`document-card rounded-xl border p-4 transition ${
                        isCited
                          ? isSelected
                            ? "border-blue-400 bg-blue-50 ring-2 ring-blue-500/15"
                            : "border-blue-200 bg-blue-50/60"
                          : "border-slate-200 bg-slate-50/60"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-1 font-mono text-xs font-bold ${
                              isCited
                                ? "bg-blue-100 text-blue-800"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {doc.id}
                          </span>
                          {isCited ? (
                            <span className="record-status record-status-cited">
                              CITED
                            </span>
                          ) : (
                            <span className="record-status record-status-muted">
                              {ann?.statusLabel ?? "IGNORED"}
                            </span>
                          )}
                        </div>
                        {ann && (
                          <span
                            className={`text-xs leading-5 ${
                              isCited ? "text-blue-800" : "text-slate-500"
                            }`}
                          >
                            {ann.reason}
                          </span>
                        )}
                      </div>
                      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
                        {doc.text}
                      </p>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        </main>
        <footer className="dashboard-footer mt-8 border-t border-blue-100 py-5 text-center text-xs text-slate-500">
          Context War · Campus Placement Eligibility Auditor
        </footer>
      </div>
    </div>
  );
}
