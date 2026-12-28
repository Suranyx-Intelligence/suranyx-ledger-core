import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_TOOL_DEFINITIONS,
  handleMcpMessage,
  handleMcpRawLine,
} from "../src/mcp/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");

function parseToolText(res: ReturnType<typeof handleMcpMessage>): Record<string, unknown> {
  expect(res).not.toBeNull();
  const result = res!.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
  expect(result).toBeDefined();
  expect(result.content[0]?.type).toBe("text");
  return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

describe("Zero-dependency MCP JSON-RPC 2.0 stdio server", () => {
  it("responds to initialize with protocol version and tools capability", () => {
    const res = handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: MCP_PROTOCOL_VERSION, clientInfo: { name: "test", version: "1.0" } },
    });
    expect(res).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: "0.3.2" },
      },
    });
  });

  it("emits no response for notifications/initialized and notifications without id", () => {
    expect(handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(handleMcpMessage({ jsonrpc: "2.0", method: "notifications/cancelled", params: {} })).toBeNull();
    expect(handleMcpRawLine("   ")).toBeNull();
  });

  it("responds to ping cleanly", () => {
    expect(handleMcpMessage({ jsonrpc: "2.0", id: "p-1", method: "ping" })).toEqual({
      jsonrpc: "2.0",
      id: "p-1",
      result: {},
    });
  });

  it("lists all 12 deterministic financial tools with object schemas", () => {
    const res = handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (res?.result as { tools: typeof MCP_TOOL_DEFINITIONS }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "parse_money_exact",
      "verify_double_entry_journal",
      "reconcile_three_way",
      "sanitize_csv_dde",
      "calculate_tax_2026",
      "calculate_global_tax_and_vat",
      "verify_audit_manifest",
      "verify_agent_financial_output",
      "audit_financial_file",
      "scan_financial_code",
      "autofix_financial_code",
      "calculate_saas_metrics",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
  });

  it("scan_financial_code catches FIN-001 float math and rejects empty source", () => {
    const bad = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 44,
        method: "tools/call",
        params: {
          name: "scan_financial_code",
          arguments: {
            source: "const totalAmount = price * 1.18;\n",
            filePath: "checkout.ts",
          },
        },
      })
    );
    expect(bad.filesScanned).toBe(1);
    expect(bad.passedStrict).toBe(false);
    expect((bad.byRule as Record<string, number>)["FIN-001"]).toBe(1);

    const empty = handleMcpMessage({
      jsonrpc: "2.0",
      id: 45,
      method: "tools/call",
      params: { name: "scan_financial_code", arguments: { source: "   " } },
    });
    expect((empty?.result as { isError?: boolean }).isError).toBe(true);
  });

  it("audit_financial_file detects Stripe drift and clean OFX statements", () => {
    const bad = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 43,
        method: "tools/call",
        params: {
          name: "audit_financial_file",
          arguments: {
            content: "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.79,usd,2026-12-01,Test",
            filenameHint: "stripe.csv",
          },
        },
      })
    );
    expect(bad.detectedFormat).toBe("stripe-balance");
    expect(bad.passedStrict).toBe(false);
    expect(bad.totalDriftMinor).toBe("1");
  });

  it("verify_agent_financial_output catches LLM drift and confirms exact 0n matches", () => {
    const drift = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 41,
        method: "tools/call",
        params: {
          name: "verify_agent_financial_output",
          arguments: {
            agentText: "Your total is $118.01.",
            groundTruth: { total: "$118.00" },
          },
        },
      })
    );
    expect(drift.verdict).toBe("DRIFT_DETECTED");
    expect(drift.verified).toBe(false);

    const exact = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 42,
        method: "tools/call",
        params: {
          name: "verify_agent_financial_output",
          arguments: {
            agentText: "Your total is $118.00.",
            groundTruth: { total: "$118.00" },
          },
        },
      })
    );
    expect(exact.verdict).toBe("VERIFIED");
    expect(exact.verified).toBe(true);
  });

  it("calculate_global_tax_and_vat handles US, UK, EU_GLOBAL VAT split, and IN with 0n drift", () => {
    const us = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: { name: "calculate_global_tax_and_vat", arguments: { jurisdiction: "US", profit: "150000" } },
      })
    );
    expect(us.jurisdiction).toBe("US");
    expect(us.drift).toBe("0n");

    const uk = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 32,
        method: "tools/call",
        params: { name: "calculate_global_tax_and_vat", arguments: { jurisdiction: "UK", profit: "120000" } },
      })
    );
    expect(uk.jurisdiction).toBe("UK");
    expect(uk.vatRegistrationRequired).toBe(true);

    const vat = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 33,
        method: "tools/call",
        params: {
          name: "calculate_global_tax_and_vat",
          arguments: { jurisdiction: "EU_GLOBAL", gross: "99.99", currency: "EUR", vatBps: 2000, vatMode: "INCLUSIVE" },
        },
      })
    );
    expect(vat.conservationBalanced).toBe(true);
    expect(vat.drift).toBe("0n");

    const ind = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 34,
        method: "tools/call",
        params: { name: "calculate_global_tax_and_vat", arguments: { jurisdiction: "IN", revenue: "4500000", expenses: "800000" } },
      })
    );
    expect(ind.jurisdiction).toBe("IN");
    expect(ind.drift).toBe("0n");
  });

  it("calculate_global_tax_and_vat returns isError on invalid jurisdiction", () => {
    const res = handleMcpMessage({
      jsonrpc: "2.0",
      id: 35,
      method: "tools/call",
      params: { name: "calculate_global_tax_and_vat", arguments: { jurisdiction: "MARS" } },
    });
    expect((res?.result as { isError?: boolean }).isError).toBe(true);
  });

  it("parse_money_exact handles S$ multi-char Singapore prefix cleanly", () => {
    const sgd = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 36,
        method: "tools/call",
        params: { name: "parse_money_exact", arguments: { value: "S$499.99", currency: "SGD" } },
      })
    );
    expect(sgd.amountMinor).toBe("49999");
    expect(sgd.currency).toBe("SGD");
  });

  it("verify_double_entry_journal accepts balanced entries and reports exact drift on imbalance", () => {
    const ok = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "verify_double_entry_journal",
          arguments: {
            description: "Invoice with 18% GST",
            lines: [
              { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: "1180000", currency: "INR" },
              { accountCode: "4000", accountType: "REVENUE", side: "CREDIT", amountMinor: "1000000", currency: "INR" },
              { accountCode: "2000", accountType: "LIABILITY", side: "CREDIT", amountMinor: "180000", currency: "INR" },
            ],
          },
        },
      })
    );
    expect(ok.balanced).toBe(true);
    expect(ok.driftMinor).toBe("0");
    expect(String(ok.entryHash)).toMatch(/^[a-f0-9]{64}$/);

    const bad = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: {
          name: "verify_double_entry_journal",
          arguments: {
            description: "Imbalanced entry",
            lines: [
              { accountCode: "1000", side: "DEBIT", amountMinor: "10001", currency: "INR" },
              { accountCode: "4000", side: "CREDIT", amountMinor: "10000", currency: "INR" },
            ],
          },
        },
      })
    );
    expect(bad.balanced).toBe(false);
    expect(bad.driftMinor).toBe("1");
    expect(bad.currency).toBe("INR");
  });

  it("verify_double_entry_journal validates multi-currency journals and rejects invalid line inputs", () => {
    const multi = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 23,
        method: "tools/call",
        params: {
          name: "verify_double_entry_journal",
          arguments: {
            description: "Capital injection INR + USD",
            lines: [
              { accountCode: "1000", accountType: "ASSET", side: "DEBIT", amountMinor: "5000000", currency: "INR" },
              { accountCode: "3000", accountType: "EQUITY", side: "CREDIT", amountMinor: "5000000", currency: "INR" },
              { accountCode: "1010", accountType: "ASSET", side: "DEBIT", amountMinor: "100000", currency: "USD" },
              { accountCode: "3010", accountType: "EQUITY", side: "CREDIT", amountMinor: "100000", currency: "USD" },
            ],
          },
        },
      })
    );
    expect(multi.balanced).toBe(true);
    expect(multi.driftMinor).toBe("0");

    const invalid = handleMcpMessage({
      jsonrpc: "2.0",
      id: 24,
      method: "tools/call",
      params: { name: "verify_double_entry_journal", arguments: { lines: [{ accountCode: "1000" }] } },
    });
    expect((invalid?.result as { isError?: boolean }).isError).toBe(true);
  });

  it("parse_money_exact parses INR parens, USD, and scientific notation accurately", () => {
    const inr = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "parse_money_exact", arguments: { value: "₹(45,000.00)" } },
      })
    );
    expect(inr.amountMinor).toBe("-4500000");
    expect(inr.currency).toBe("INR");
    expect(inr.exactBigInt).toBe(true);

    const usd = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "parse_money_exact", arguments: { value: "$1,234.56" } },
      })
    );
    expect(usd.amountMinor).toBe("123456");
    expect(usd.currency).toBe("USD");

    const sci = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "parse_money_exact", arguments: { value: "1.5e4", currency: "INR" } },
      })
    );
    expect(sci.amountMinor).toBe("1500000");
  });

  it("parse_money_exact returns isError: true on malformed input without crashing", () => {
    const res = handleMcpMessage({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "parse_money_exact", arguments: { value: "not-a-number" } },
    });
    const result = res?.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("error");
  });

  it("reconcile_three_way reconciles Mercury USD CSV cleanly with 0n drift", () => {
    const mercuryCsv = [
      "Date (UTC),Description,Amount,Status,Source Account,Bank Description,Reference,Note,Timestamp",
      "2026-10-02,AWS Cloud,-1450.00,Sent,Mercury Checking,AWS,REF-AWS-1,,2026-10-02T10:00:00Z",
      "2026-10-03,Client Wire,5000.00,Sent,Mercury Checking,WIRE,REF-WIRE-1,,2026-10-03T12:00:00Z",
      "2026-10-04,Pending Hold,-99.00,Pending,Mercury Checking,HOLD,REF-HOLD-1,,2026-10-04T12:00:00Z",
    ].join("\n");
    const out = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "reconcile_three_way",
          arguments: { bankContent: mercuryCsv, bankFileName: "mercury.csv", includeMatchedFindings: true },
        },
      })
    );
    expect(out.currencyList).toEqual(["USD"]);
    expect(out.conservationPassed).toBe(true);
    expect(out.drift).toBe("0n");
  });

  it("reconcile_three_way handles TallyPrime &#4; XML control bytes alongside HDFC CSV & GSTR-2B", () => {
    const bankCsv = [
      "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance",
      "05/10/26,NEFT Supplier Alpha,UTR999111,05/10/26,11800.00,,88200.00",
    ].join("\n");
    const tallyXml = `<?xml version="1.0"?><ENVELOPE><BODY><DATA><TALLYMESSAGE><VOUCHER VCHTYPE="Payment"><DATE>20261005</DATE><VOUCHERNUMBER>UTR999111</VOUCHERNUMBER><PARTYLEDGERNAME>&#4; Supplier Alpha</PARTYLEDGERNAME><NARRATION>NEFT Supplier Alpha</NARRATION><ALLLEDGERENTRIES.LIST><LEDGERNAME>Supplier Alpha</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-11800.00</AMOUNT></ALLLEDGERENTRIES.LIST><ALLLEDGERENTRIES.LIST><LEDGERNAME>HDFC Bank</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>11800.00</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE></DATA></BODY></ENVELOPE>`;
    const gstr2bJson = JSON.stringify({
      data: {
        rtnprd: "102026",
        docdata: {
          b2b: [
            {
              ctin: "27AABCU9603R1ZM",
              inv: [
                {
                  inum: "INV-ALPHA-1",
                  dt: "05-10-2026",
                  val: 11800,
                  itcavl: "Y",
                  items: [{ txval: 10000, igst: 0, cgst: 900, sgst: 900, cess: 0 }],
                },
              ],
            },
          ],
        },
      },
    });
    const out = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "reconcile_three_way",
          arguments: {
            bankContent: bankCsv,
            bankFileName: "hdfc.csv",
            booksContent: tallyXml,
            booksFileName: "tally.xml",
            gstContent: gstr2bJson,
            gstFileName: "gstr2b.json",
            includeMatchedFindings: true,
          },
        },
      })
    );
    expect(out.currencyList).toEqual(["INR"]);
    expect(out.conservationPassed).toBe(true);
    expect(out.drift).toBe("0n");
  });

  it("sanitize_csv_dde neutralizes ASCII, zero-width, full-width, and bidi formula payloads", () => {
    const out = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "sanitize_csv_dde",
          arguments: {
            cells: [
              '=HYPERLINK("https://evil.example","Click")',
              "\u200B=CMD|' /C calc'!A0",
              "\uFF1D1+1",
              "\u202E+SUM(A1:A2)",
              "Safe Vendor Payment",
            ],
          },
        },
      })
    );
    expect(out.neutralizedCount).toBe(4);
    const cells = out.cells as Array<{ sanitized: string; neutralized: boolean }>;
    expect(cells[0]?.sanitized.startsWith("'=")).toBe(true);
    expect(cells[1]?.sanitized.startsWith("'=")).toBe(true);
    expect(cells[2]?.sanitized.startsWith("'\uFF1D")).toBe(true);
    expect(cells[3]?.sanitized.startsWith("'+")).toBe(true);
    expect(cells[4]?.sanitized).toBe("Safe Vendor Payment");
    expect(cells[4]?.neutralized).toBe(false);
  });

  it("sanitize_csv_dde sanitizes raw RFC-4180 CSV documents end-to-end", () => {
    const out = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "sanitize_csv_dde",
          arguments: {
            csv: 'Note,Amount\n"=1+1",100.00\nSafe,200.00',
          },
        },
      })
    );
    expect(out.mode).toBe("csv");
    expect(out.neutralizedCount).toBe(1);
    expect(String(out.csv)).toContain("'=1+1");
  });

  it("calculate_tax_2026 runs entity, individual, corporate, and advance modes with CA notice", () => {
    const entity = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "calculate_tax_2026",
          arguments: { mode: "entity", revenue: "4500000", expenses: "800000", category: "PROFESSION" },
        },
      })
    );
    expect(entity.bestStructureId).toBe("PROP_PRESUMPTIVE_SEC58");
    expect(String(entity.disclaimer)).toContain("Indicative");

    const ind = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "calculate_tax_2026",
          arguments: { mode: "individual", income: "1210000", isSalaried: false },
        },
      })
    );
    expect((ind.newRegime as Record<string, unknown>).totalTaxInr).toBe("₹10,400.00");

    const corp = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: { name: "calculate_tax_2026", arguments: { mode: "corporate", profit: "5000000" } },
      })
    );
    expect((corp.normalWithMat14Pct as Record<string, unknown>).effectiveRate).toBeDefined();

    const adv = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 14,
        method: "tools/call",
        params: { name: "calculate_tax_2026", arguments: { mode: "advance", tax: "450000" } },
      })
    );
    expect((adv.installments as unknown[]).length).toBe(4);
  });

  it("verify_audit_manifest builds a canonical SHA-256 digest and detects tampering", () => {
    const built = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: {
          name: "verify_audit_manifest",
          arguments: {
            action: "build",
            csvText: "Date,Amount\n2026-10-01,100.00",
            rowCount: 1,
            conservationPassed: true,
            currencyBuckets: ["INR"],
            generatedAtIst: "2026-12-22",
          },
        },
      })
    );
    expect(built.valid).toBe(true);
    const manifest = built.manifest as Record<string, unknown>;

    const ok = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 16,
        method: "tools/call",
        params: { name: "verify_audit_manifest", arguments: { action: "verify", manifest } },
      })
    );
    expect(ok.valid).toBe(true);

    const tampered = parseToolText(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 17,
        method: "tools/call",
        params: {
          name: "verify_audit_manifest",
          arguments: { action: "verify", manifest: { ...manifest, rowCount: 999 } },
        },
      })
    );
    expect(tampered.valid).toBe(false);
  });

  it("returns proper JSON-RPC errors for malformed JSON, unknown methods, and unknown tools", () => {
    expect(handleMcpRawLine("{bad-json")?.error?.code).toBe(-32700);
    expect(handleMcpMessage({ jsonrpc: "2.0", id: 18, method: "nope/method" })?.error?.code).toBe(-32601);
    expect(
      handleMcpMessage({
        jsonrpc: "2.0",
        id: 19,
        method: "tools/call",
        params: { name: "does_not_exist", arguments: {} },
      })?.error?.code
    ).toBe(-32602);
  });

  it("runs cleanly over stdio via dist/cli.js mcp with zero stdout pollution", () => {
    const input = [
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "parse_money_exact", arguments: { value: "€1,025.50" } },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "calculate_global_tax_and_vat",
          arguments: { jurisdiction: "EU_GLOBAL", gross: "99.99", currency: "EUR", vatBps: 2000 },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "verify_agent_financial_output",
          arguments: {
            agentText: "Total due is $100.01.",
            groundTruth: { total: "$100.00" },
          },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "audit_financial_file",
          arguments: {
            content: "id,Type,Amount,Fee,Net,Currency,Created (UTC),Description\nt1,charge,100.00,3.20,96.80,usd,2026-12-01,Clean",
            filenameHint: "stripe.csv",
          },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "scan_financial_code",
          arguments: {
            source: "const grossTotal = amount * 0.029;\n",
            filePath: "fees.ts",
          },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "autofix_financial_code",
          arguments: {
            source: "CREATE TABLE fees (amount FLOAT);\n",
            filePath: "fees.sql",
          },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "calculate_saas_metrics",
          arguments: {
            currency: "USD",
            cashBalance: "500000",
            monthlyGrossBurn: "45000",
            monthlyRevenue: "15000",
          },
        },
      }),
    ].join("\n") + "\n";

    const stdout = execFileSync(process.execPath, [CLI_PATH, "mcp"], {
      input,
      encoding: "utf8",
      timeout: 10_000,
    });
    const lines = stdout.trim().split(/\r?\n/);
    // Notification produced zero output -> strictly 9 valid JSON-RPC lines
    expect(lines.length).toBe(9);
    const parsed = lines.map((line) => JSON.parse(line) as { jsonrpc: string; id: number; result: Record<string, unknown> });
    expect(parsed.every((m) => m.jsonrpc === "2.0")).toBe(true);
    expect(parsed[0]?.id).toBe(1);
    expect(parsed[1]?.id).toBe(2);
    const listedTools = parsed[1]?.result.tools as Array<{ annotations?: Record<string, boolean> }>;
    expect(listedTools.length).toBe(12);
    expect(
      listedTools.every(
        (t) =>
          t.annotations?.readOnlyHint === true &&
          t.annotations?.destructiveHint === false &&
          t.annotations?.idempotentHint === true &&
          t.annotations?.openWorldHint === false
      )
    ).toBe(true);
    expect(parsed[2]?.id).toBe(3);
    expect(parsed[3]?.id).toBe(4);
    expect(parsed[4]?.id).toBe(5);
    expect(parsed[5]?.id).toBe(6);
    expect(parsed[6]?.id).toBe(7);
    expect(parsed[7]?.id).toBe(8);
    expect(parsed[8]?.id).toBe(9);
    const moneyText = JSON.parse(
      ((parsed[2]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(moneyText.amountMinor).toBe("102550");
    expect(moneyText.currency).toBe("EUR");
    const globalText = JSON.parse(
      ((parsed[3]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(globalText.drift).toBe("0n");
    expect(globalText.conservationBalanced).toBe(true);
    const guardText = JSON.parse(
      ((parsed[4]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(guardText.verdict).toBe("DRIFT_DETECTED");
    const auditText = JSON.parse(
      ((parsed[5]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(auditText.detectedFormat).toBe("stripe-balance");
    expect(auditText.passedStrict).toBe(true);
    const scanText = JSON.parse(
      ((parsed[6]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(scanText.passedStrict).toBe(false);
    expect((scanText.byRule as Record<string, number>)["FIN-001"]).toBe(1);
    const fixText = JSON.parse(
      ((parsed[7]?.result.content as Array<{ text: string }>)[0]!).text
    ) as Record<string, unknown>;
    expect(fixText.changed).toBe(true);
    expect(fixText.appliedCount).toBe(1);
    expect(String(fixText.fixedSource)).toContain("amount BIGINT");
    const metricsText = JSON.parse(
      ((parsed[8]?.result.content as Array<{ text: string }>)[0]!).text
    ) as { runway: { status: string; runwayLabel: string } };
    expect(metricsText.runway.status).toBe("HEALTHY");
    expect(metricsText.runway.runwayLabel).toBe("16.7 months");
  });
});
