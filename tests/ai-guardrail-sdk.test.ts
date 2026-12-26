import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  FINANCIAL_TOOL_SCHEMAS,
  executeFinancialTool,
  toAnthropicTools,
  toGeminiTools,
  toOpenAITools,
  toVercelAITools,
  verifyAgentFinancialOutput,
} from "../src/ai/index.js";
import { MCP_TOOL_DEFINITIONS } from "../src/mcp/index.js";
import { money } from "../src/money/index.js";

describe("AI Agent Financial Guardrail Verifier (@suranyx/ledger-core/ai)", () => {
  it("verifies exact structured claims from string, BigInt, and Money inputs", () => {
    const res = verifyAgentFinancialOutput({
      claims: [
        { label: "subtotal", claimed: "$100.00", expected: "$100.00" },
        { label: "tax", claimed: 1800n, expected: 1800n, currency: "USD" },
        { label: "total", claimed: money("$118.00"), expected: money("$118.00") },
      ],
    });
    expect(res.verdict).toBe("VERIFIED");
    expect(res.verified).toBe(true);
    expect(res.verifiedCount).toBe(3);
    expect(res.driftCount).toBe(0);
  });

  it("catches a 1-cent arithmetic hallucination with exact driftMinor", () => {
    const res = verifyAgentFinancialOutput({
      claims: [{ label: "total", claimed: "$118.01", expected: "$118.00" }],
    });
    expect(res.verdict).toBe("DRIFT_DETECTED");
    expect(res.verified).toBe(false);
    expect(res.results[0]?.driftMinor).toBe("1");
  });

  it("honors explicit allowToleranceMinor and rejects negative tolerance", () => {
    expect(
      verifyAgentFinancialOutput({
        claims: [{ label: "total", claimed: "$100.01", expected: "$100.00" }],
        allowToleranceMinor: 1n,
      }).verdict
    ).toBe("VERIFIED");

    expect(
      verifyAgentFinancialOutput({
        claims: [{ label: "total", claimed: "$100.02", expected: "$100.00" }],
        allowToleranceMinor: 1n,
      }).verdict
    ).toBe("DRIFT_DETECTED");

    expect(() => verifyAgentFinancialOutput({ allowToleranceMinor: -1n })).toThrow();
  });

  it("detects CURRENCY_MISMATCH on structured claims", () => {
    const res = verifyAgentFinancialOutput({
      claims: [{ label: "refund", claimed: "S$499.99", expected: "$499.99" }],
    });
    expect(res.verdict).toBe("CURRENCY_MISMATCH");
    expect(res.currencyMismatchCount).toBe(1);
  });

  it("returns REFUSE_TO_GUESS when ground truth is missing or unparseable", () => {
    const missing = verifyAgentFinancialOutput({
      claims: [{ label: "bonus", claimed: "$500.00" }],
    });
    expect(missing.verdict).toBe("REFUSE_TO_GUESS");
    expect(missing.missingGroundTruthCount).toBe(1);

    const badClaim = verifyAgentFinancialOutput({
      claims: [{ label: "bonus", claimed: "about fifty bucks", expected: "$50.00" }],
    });
    expect(badClaim.verdict).toBe("REFUSE_TO_GUESS");

    const badGt = verifyAgentFinancialOutput({
      claims: [{ label: "bonus", claimed: "$50.00", expected: "unknown" }],
    });
    expect(badGt.verdict).toBe("REFUSE_TO_GUESS");
  });

  it("returns REFUSE_TO_GUESS when no claims or prose amounts are supplied", () => {
    const empty = verifyAgentFinancialOutput({ agentText: "Everything looks good!" });
    expect(empty.verdict).toBe("REFUSE_TO_GUESS");
    expect(empty.checkedCount).toBe(0);
  });

  it("catches 1-cent hallucinations inside multi-figure prose", () => {
    const res = verifyAgentFinancialOutput({
      agentText: "Your invoice subtotal is $100.00, tax is $18.00, and total is $118.01.",
      groundTruth: {
        subtotal: "$100.00",
        tax: "$18.00",
        total: "$118.00",
      },
    });
    expect(res.verdict).toBe("DRIFT_DETECTED");
    expect(res.extractedAmountsCount).toBe(3);
    expect(res.verifiedCount).toBe(2);
    expect(res.driftCount).toBe(1);
    const totalRes = res.results.find((r) => r.label === "total");
    expect(totalRes?.driftMinor).toBe("1");
  });

  it("extracts S$499.99 strictly once as SGD (no double match with $)", () => {
    const res = verifyAgentFinancialOutput({
      agentText: "Singapore plan billed S$499.99.",
      groundTruth: { plan: "S$499.99" },
    });
    expect(res.extractedAmountsCount).toBe(1);
    expect(res.verdict).toBe("VERIFIED");
    expect(res.results[0]?.claimedCurrency).toBe("SGD");
  });

  it("extracts USD, INR parens, EUR, GBP, AED, JPY, negative prefix, and ISO suffix", () => {
    const res = verifyAgentFinancialOutput({
      agentText:
        "USD 10.00; ₹(45,000.00); €99.99; £120.00; AED 1,250.00; ¥15,050; -$12.50; 25.00 USD.",
      groundTruth: {
        a: "USD 10.00",
        b: "-₹45,000.00",
        c: "€99.99",
        d: "£120.00",
        e: "AED 1,250.00",
        f: "¥15,050",
        g: "-$12.50",
        h: "$25.00",
      },
    });
    expect(res.extractedAmountsCount).toBe(8);
    expect(res.verdict).toBe("VERIFIED");
  });

  it("detects prose CURRENCY_MISMATCH and empty-groundTruth REFUSE_TO_GUESS", () => {
    const mismatch = verifyAgentFinancialOutput({
      agentText: "Your refund is €50.00.",
      groundTruth: { refund: "$50.00" },
    });
    expect(mismatch.verdict).toBe("CURRENCY_MISMATCH");

    const ungrounded = verifyAgentFinancialOutput({
      agentText: "You will save $4,200.00 this quarter.",
    });
    expect(ungrounded.verdict).toBe("REFUSE_TO_GUESS");
  });

  it("enforces verdict precedence: DRIFT_DETECTED > CURRENCY_MISMATCH > REFUSE_TO_GUESS > VERIFIED", () => {
    const res = verifyAgentFinancialOutput({
      claims: [
        { label: "ok", claimed: "$10.00", expected: "$10.00" },
        { label: "missing", claimed: "$5.00" },
        { label: "cur", claimed: "€10.00", expected: "$10.00" },
        { label: "drift", claimed: "$10.01", expected: "$10.00" },
      ],
    });
    expect(res.verdict).toBe("DRIFT_DETECTED");
    expect(res.verifiedCount).toBe(1);
    expect(res.missingGroundTruthCount).toBe(1);
    expect(res.currencyMismatchCount).toBe(1);
    expect(res.driftCount).toBe(1);

    const noDrift = verifyAgentFinancialOutput({
      claims: [
        { label: "missing", claimed: "$5.00" },
        { label: "cur", claimed: "€10.00", expected: "$10.00" },
      ],
    });
    expect(noDrift.verdict).toBe("CURRENCY_MISMATCH");
  });
});

describe("Zero-dependency multi-provider AI tool adapters (12 tools)", () => {
  it("keeps FINANCIAL_TOOL_SCHEMAS in exact 12-tool parity with MCP_TOOL_DEFINITIONS", () => {
    expect(FINANCIAL_TOOL_SCHEMAS.length).toBe(12);
    expect(FINANCIAL_TOOL_SCHEMAS.map((t) => t.name)).toEqual(
      MCP_TOOL_DEFINITIONS.map((t) => t.name)
    );
  });

  it("compiles all 12 tools cleanly for OpenAI, Anthropic, Gemini, and Vercel AI SDK", async () => {
    const openai = toOpenAITools();
    expect(openai.length).toBe(12);
    expect(openai[0]?.type).toBe("function");
    expect(openai[7]?.function.name).toBe("verify_agent_financial_output");
    expect(openai[8]?.function.name).toBe("audit_financial_file");
    expect(openai[9]?.function.name).toBe("scan_financial_code");
    expect(openai[10]?.function.name).toBe("autofix_financial_code");
    expect(openai[11]?.function.name).toBe("calculate_saas_metrics");

    const anthropic = toAnthropicTools();
    expect(anthropic.length).toBe(12);
    expect(anthropic[0]?.input_schema.type).toBe("object");
    expect(anthropic[8]?.name).toBe("audit_financial_file");
    expect(anthropic[9]?.name).toBe("scan_financial_code");
    expect(anthropic[10]?.name).toBe("autofix_financial_code");
    expect(anthropic[11]?.name).toBe("calculate_saas_metrics");

    const gemini = toGeminiTools();
    expect(gemini.length).toBe(1);
    expect(gemini[0]?.functionDeclarations.length).toBe(12);
    expect(gemini[0]?.functionDeclarations[9]?.name).toBe("scan_financial_code");
    expect(gemini[0]?.functionDeclarations[10]?.name).toBe("autofix_financial_code");
    expect(gemini[0]?.functionDeclarations[11]?.name).toBe("calculate_saas_metrics");

    const vercel = toVercelAITools();
    expect(Object.keys(vercel).length).toBe(12);
    const execOut = await vercel.verify_agent_financial_output!.execute({
      agentText: "Total is $10.01.",
      groundTruth: { total: "$10.00" },
    });
    expect(execOut.ok).toBe(true);
    expect((execOut.data as { verdict: string }).verdict).toBe("DRIFT_DETECTED");

    const auditOut = await vercel.audit_financial_file!.execute({
      content: "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,50.00,1.50,48.50,usd,2026-12-01,Test",
      filenameHint: "stripe.csv",
    });
    expect(auditOut.ok).toBe(true);
    expect((auditOut.data as { passedStrict: boolean }).passedStrict).toBe(true);
    expect(executeFinancialTool("audit_financial_file", { content: "" }).ok).toBe(false);

    const scanBad = await vercel.scan_financial_code!.execute({
      source: "const invoiceTotal = price * 1.18;\n",
      filePath: "billing.ts",
    });
    expect(scanBad.ok).toBe(true);
    expect((scanBad.data as { passedStrict: boolean }).passedStrict).toBe(false);
    expect((scanBad.data as { byRule: Record<string, number> }).byRule["FIN-001"]).toBe(1);

    const scanIgnored = executeFinancialTool("scan_financial_code", {
      source: "const invoiceTotal = price * 1.18;\n",
      filePath: "billing.ts",
      ignoreRules: ["FIN-001"],
    });
    expect(scanIgnored.ok).toBe(true);
    expect((scanIgnored.data as { passedStrict: boolean }).passedStrict).toBe(true);
    expect((scanIgnored.data as { totalFindings: number }).totalFindings).toBe(0);

    expect(executeFinancialTool("scan_financial_code", { source: "" }).ok).toBe(false);
    expect(executeFinancialTool("scan_financial_code", { source: 42 }).ok).toBe(false);

    const fixSql = await vercel.autofix_financial_code!.execute({
      source: "CREATE TABLE t (amount DOUBLE PRECISION NOT NULL, latitude FLOAT);\n",
      filePath: "t.sql",
    });
    expect(fixSql.ok).toBe(true);
    const fixSqlData = fixSql.data as { changed: boolean; appliedCount: number; fixedSource: string; unifiedDiff: string; remainingFindingsCount: number };
    expect(fixSqlData.changed).toBe(true);
    expect(fixSqlData.appliedCount).toBe(1);
    expect(fixSqlData.fixedSource).toContain("amount BIGINT NOT NULL");
    expect(fixSqlData.fixedSource).toContain("latitude FLOAT");
    expect(fixSqlData.unifiedDiff).toContain("--- a/t.sql");
    expect(fixSqlData.remainingFindingsCount).toBe(0);

    const fixTs = executeFinancialTool("autofix_financial_code", {
      source: "const amount = parseFloat(rawAmount);\nconst csvLine = `${note},${amount}`;\nconst out = JSON.stringify({ amountMinor: 1n });\n",
      filePath: "b.ts",
    });
    expect(fixTs.ok).toBe(true);
    expect((fixTs.data as { appliedCount: number }).appliedCount).toBe(3);
    expect((fixTs.data as { remainingFindingsCount: number }).remainingFindingsCount).toBe(0);

    const fixOnly = executeFinancialTool("autofix_financial_code", {
      source: "const amount = parseFloat(rawAmount);\nconst out = JSON.stringify({ amountMinor: 1n });\n",
      filePath: "only.ts",
      onlyRules: ["FIN-008"],
    });
    expect(fixOnly.ok).toBe(true);
    expect((fixOnly.data as { appliedCount: number; manualFindingsCount: number }).appliedCount).toBe(1);
    expect((fixOnly.data as { manualFindingsCount: number }).manualFindingsCount).toBe(1);

    expect(executeFinancialTool("autofix_financial_code", { source: "" }).ok).toBe(false);
    expect(executeFinancialTool("autofix_financial_code", { source: null }).ok).toBe(false);

    const metricsRes = await vercel.calculate_saas_metrics!.execute({
      currency: "USD",
      cashBalance: "500000",
      monthlyGrossBurn: "45000",
      monthlyRevenue: "15000",
      startingMrr: "100000",
      newMrr: "10000",
      expansionMrr: "15000",
      contractionMrr: "2000",
      churnedMrr: "3000",
      subscriptions: [
        { id: "s1", status: "active", amount: "1200.00", billingInterval: "annual" },
        { id: "s2", status: "canceled", amount: "500.00", billingInterval: "monthly" },
      ],
    });
    expect(metricsRes.ok).toBe(true);
    const mData = metricsRes.data as {
      mrr: { mrrMinor: string; excludedCount: number };
      growth: { nrrBps: string; grrBps: string; quickRatioLabel: string };
      runway: { status: string; runwayLabel: string; burnMultipleScaled100: string };
    };
    expect(mData.mrr.mrrMinor).toBe("10000");
    expect(mData.mrr.excludedCount).toBe(1);
    expect(mData.growth.nrrBps).toBe("11000");
    expect(mData.growth.grrBps).toBe("9500");
    expect(mData.growth.quickRatioLabel).toBe("5.00x");
    expect(mData.runway.status).toBe("HEALTHY");
    expect(mData.runway.runwayLabel).toBe("16.7 months");
    expect(mData.runway.burnMultipleScaled100).toBe("150");

    expect(executeFinancialTool("calculate_saas_metrics", {}).ok).toBe(false);
    expect(executeFinancialTool("calculate_saas_metrics", { cashBalance: "1000" }).ok).toBe(false);
    expect(executeFinancialTool("calculate_saas_metrics", { cashBalance: "1000", monthlyGrossBurn: "-5" }).ok).toBe(false);
    expect(executeFinancialTool("calculate_saas_metrics", { currency: "MARS", cashBalance: "1", monthlyGrossBurn: "1" }).ok).toBe(false);
  });

  it("executes all 8 tools in browser-safe mode with SHA-256 parity to node:crypto", () => {
    const p = executeFinancialTool("parse_money_exact", { value: "S$499.99" });
    expect(p.ok).toBe(true);
    expect((p.data as { amountMinor: string; currency: string }).amountMinor).toBe("49999");

    const jOk = executeFinancialTool("verify_double_entry_journal", {
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: "1000", currency: "USD" },
        { accountCode: "4000", side: "CREDIT", amountMinor: "1000", currency: "USD" },
      ],
    });
    expect((jOk.data as { balanced: boolean; entryHash: string }).balanced).toBe(true);
    expect((jOk.data as { entryHash: string }).entryHash).toMatch(/^[a-f0-9]{64}$/);

    const jBad = executeFinancialTool("verify_double_entry_journal", {
      lines: [
        { accountCode: "1000", side: "DEBIT", amountMinor: "1001", currency: "USD" },
        { accountCode: "4000", side: "CREDIT", amountMinor: "1000", currency: "USD" },
      ],
    });
    expect((jBad.data as { balanced: boolean; driftMinor: string }).driftMinor).toBe("1");

    const rec = executeFinancialTool("reconcile_three_way", {
      bankContent: "Date,Amount\n2026-12-01,100.00\n2026-12-02,50.00",
      booksContent: "Date,Amount\n2026-12-01,150.00",
    });
    expect(rec.ok).toBe(true);
    expect((rec.data as { driftMinor: string }).driftMinor).toBe("0");

    const dde = executeFinancialTool("sanitize_csv_dde", { cells: ["=1+1", "Safe"] });
    expect((dde.data as { neutralizedCount: number }).neutralizedCount).toBe(1);

    const taxIn = executeFinancialTool("calculate_tax_2026", {
      mode: "entity",
      revenue: "4500000",
      expenses: "800000",
    });
    expect((taxIn.data as { bestStructureId: string }).bestStructureId).toBe("PROP_PRESUMPTIVE_SEC58");

    const vat = executeFinancialTool("calculate_global_tax_and_vat", {
      jurisdiction: "EU_GLOBAL",
      gross: "99.99",
      currency: "EUR",
      vatBps: 2000,
    });
    expect((vat.data as { drift: string }).drift).toBe("0n");

    const csvText = "Date,Amount\n2026-12-01,100.00";
    const built = executeFinancialTool("verify_audit_manifest", {
      action: "build",
      csvText,
      rowCount: 1,
      conservationPassed: true,
      currencyBuckets: ["USD"],
      generatedAtIst: "2026-12-22",
    });
    const manifest = (built.data as { manifest: Record<string, unknown> }).manifest;
    expect(manifest.csvSha256).toBe(createHash("sha256").update(csvText, "utf8").digest("hex"));

    const verified = executeFinancialTool("verify_audit_manifest", { action: "verify", manifest });
    expect((verified.data as { valid: boolean }).valid).toBe(true);

    const tampered = executeFinancialTool("verify_audit_manifest", {
      action: "verify",
      manifest: { ...manifest, rowCount: 999 },
    });
    expect((tampered.data as { valid: boolean }).valid).toBe(false);

    const guard = executeFinancialTool("verify_agent_financial_output", {
      claims: [{ label: "net", claimed: "$100.00", expected: "$100.00" }],
    });
    expect((guard.data as { verdict: string }).verdict).toBe("VERIFIED");

    expect(executeFinancialTool("nonexistent_tool", {}).ok).toBe(false);
  });

  it("supports injecting Node override handlers cleanly", () => {
    const out = executeFinancialTool(
      "reconcile_three_way",
      { bankContent: "ignored" },
      { reconcileThreeWay: () => ({ custom: true, drift: "0n" }) }
    );
    expect(out).toEqual({ ok: true, data: { custom: true, drift: "0n" } });

    const mfOut = executeFinancialTool(
      "verify_audit_manifest",
      {},
      { verifyAuditManifest: () => ({ customManifest: true }) }
    );
    expect(mfOut).toEqual({ ok: true, data: { customManifest: true } });
  });

  it("handles parse_money_exact European commas, HALF_EVEN rounding, and empty input", () => {
    expect(executeFinancialTool("parse_money_exact", { value: "" }).ok).toBe(false);
    const eu = executeFinancialTool("parse_money_exact", {
      value: "1.234,56",
      currency: "EUR",
      decimalSeparator: ",",
    });
    expect(eu.ok).toBe(true);
    expect((eu.data as { amountMinor: string }).amountMinor).toBe("123456");
    const rounded = executeFinancialTool("parse_money_exact", {
      value: "$10.005",
      subMinorHandling: "HALF_EVEN",
    });
    expect(rounded.ok).toBe(true);
    expect((rounded.data as { amountMinor: string }).amountMinor).toBe("1000");
  });

  it("validates journal errors and multi-currency postings in browser-safe mode", () => {
    expect(executeFinancialTool("verify_double_entry_journal", { lines: [] }).ok).toBe(false);
    expect(
      executeFinancialTool("verify_double_entry_journal", {
        lines: [
          { accountCode: "1000", side: "DEBIT", amountMinor: "not-int", currency: "USD" },
          { accountCode: "4000", side: "CREDIT", amountMinor: "100", currency: "USD" },
        ],
      }).ok
    ).toBe(false);
    const multi = executeFinancialTool("verify_double_entry_journal", {
      lines: [
        { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: "500", currency: "USD" },
        { accountCode: "3000", accountType: "EQUITY", side: "CREDIT", amountMinor: "500", currency: "USD" },
        { accountCode: "1010", accountType: "ASSET", side: "DEBIT", amountMinor: "800", currency: "INR" },
        { accountCode: "3010", accountType: "EQUITY", side: "CREDIT", amountMinor: "800", currency: "INR" },
      ],
    });
    expect((multi.data as { balanced: boolean }).balanced).toBe(true);
  });

  it("covers sanitize_csv_dde CSV+BOM mode and missing-input error", () => {
    expect(executeFinancialTool("sanitize_csv_dde", {}).ok).toBe(false);
    const csv = executeFinancialTool("sanitize_csv_dde", {
      csv: 'Note,Amt\n"=CMD|calc",10.00',
      includeBom: true,
    });
    expect(csv.ok).toBe(true);
    expect((csv.data as { csv: string }).csv.startsWith("\uFEFF")).toBe(true);
    expect((csv.data as { neutralizedCount: number }).neutralizedCount).toBe(1);
  });

  it.each(["individual", "corporate", "advance"] as const)(
    "executes calculate_tax_2026 mode=%s cleanly",
    (mode) => {
      const res = executeFinancialTool("calculate_tax_2026", { mode });
      expect(res.ok).toBe(true);
      expect((res.data as { mode: string }).mode).toBe(mode);
    }
  );

  it("rejects invalid calculate_tax_2026 mode", () => {
    expect(executeFinancialTool("calculate_tax_2026", { mode: "unknown" }).ok).toBe(false);
  });

  it.each(["US", "UK", "IN"] as const)(
    "executes calculate_global_tax_and_vat jurisdiction=%s cleanly",
    (jurisdiction) => {
      const res = executeFinancialTool("calculate_global_tax_and_vat", { jurisdiction });
      expect(res.ok).toBe(true);
      expect((res.data as { drift: string }).drift).toBe("0n");
    }
  );

  it("rejects invalid global tax jurisdiction", () => {
    expect(executeFinancialTool("calculate_global_tax_and_vat", { jurisdiction: "MARS" }).ok).toBe(false);
  });

  it("validates verify_audit_manifest missing csvText and missing manifestDigest errors", () => {
    expect(executeFinancialTool("verify_audit_manifest", { action: "build" }).ok).toBe(false);
    expect(executeFinancialTool("verify_audit_manifest", { action: "verify", manifest: {} }).ok).toBe(false);
  });

  it("validates verify_agent_financial_output tolerance strings, defaultCurrency, and suffix ISO mismatch", () => {
    expect(
      executeFinancialTool("verify_agent_financial_output", { allowToleranceMinor: "bad" }).ok
    ).toBe(false);
    expect(
      executeFinancialTool("verify_agent_financial_output", { allowToleranceMinor: "-1" }).ok
    ).toBe(false);

    const defCur = verifyAgentFinancialOutput({
      defaultCurrency: "USD",
      claims: [{ label: "fee", claimed: 250n }],
      groundTruth: { fee: 250n },
    });
    expect(defCur.verdict).toBe("VERIFIED");

    const suffixMismatch = verifyAgentFinancialOutput({
      agentText: "Amount due: 50.00 EUR",
      groundTruth: { amount: "$50.00" },
    });
    expect(suffixMismatch.verdict).toBe("CURRENCY_MISMATCH");

    const clauseSplit = verifyAgentFinancialOutput({
      agentText: "Subtotal: $10.00\nDiscount: $2.00; Total: $8.00",
      groundTruth: { subtotal: "$10.00", discount: "$2.00", total: "$8.00" },
    });
    expect(clauseSplit.verdict).toBe("VERIFIED");
    expect(clauseSplit.extractedAmountsCount).toBe(3);

    const mixed = verifyAgentFinancialOutput({
      agentText: "Total is $100.00.",
      claims: [{ label: "tax", claimed: "$18.01", expected: "$18.00" }],
      groundTruth: { total: "$100.00" },
    });
    expect(mixed.verdict).toBe("DRIFT_DETECTED");
    expect(mixed.checkedCount).toBe(2);
    expect(mixed.verifiedCount).toBe(1);
    expect(mixed.driftCount).toBe(1);
  });
});
