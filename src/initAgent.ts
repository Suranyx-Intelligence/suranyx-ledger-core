/**
 * @suranyx/ledger-core — Non-Destructive 1-Command AI Agent Setup Wizard (`init-agent`)
 *
 * Node.js >=20 only (uses strictly `node:fs` and `node:path`).
 * Zero runtime dependencies, zero `Math.*`, LF-only output, strict target-directory containment.
 *
 * Supported agent targets: claude, cursor, windsurf, codex, antigravity (or "all").
 */

import fs from "node:fs";
import path from "node:path";

export type AgentTarget = "claude" | "cursor" | "windsurf" | "codex" | "antigravity";

export const ALL_AGENT_TARGETS: readonly AgentTarget[] = [
  "claude",
  "cursor",
  "windsurf",
  "codex",
  "antigravity",
] as const;

export const MCP_SERVER_KEY = "suranyx-ledger-core";
export const MCP_SERVER_ENTRY = {
  command: "npx",
  args: ["-y", "@suranyx/ledger-core", "mcp"],
} as const;

export const MARKER_START = "<!-- suranyx-ledger-core:start -->";
export const MARKER_END = "<!-- suranyx-ledger-core:end -->";

export interface InitAgentOptions {
  readonly targetDir?: string;
  readonly agents?: readonly string[];
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface InitAgentAction {
  readonly agent: AgentTarget;
  readonly filePath: string;
  readonly action: "create" | "update" | "unchanged";
  readonly kind: "mcp-json" | "markdown" | "cursor-rule";
}

export interface InitAgentResult {
  readonly targetDir: string;
  readonly dryRun: boolean;
  readonly agents: readonly AgentTarget[];
  readonly actions: readonly InitAgentAction[];
  readonly createdCount: number;
  readonly updatedCount: number;
  readonly unchangedCount: number;
}

export class InitAgentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "InitAgentError";
    this.code = code;
  }
}

const GUARDRAIL_MARKDOWN_BLOCK = `${MARKER_START}
## Suranyx Financial Engineering Guardrails (\`@suranyx/ledger-core\`)

When writing, reviewing, or explaining financial logic (billing, ledgers, invoices, taxes, FX, payouts, or CSV/OFX exports):

1. **Zero floating-point money math (\`FIN-001\`..\`FIN-003\`).** Never use IEEE-754 \`number\` floats, \`parseFloat()\`, or \`.toFixed()\` for currency totals. Use pure-\`BigInt\` minor units via \`money("$10.00").allocate([1, 1, 1])\` from \`@suranyx/ledger-core/money\`.
2. **Use deterministic MCP tools (10 tools) instead of free-text LLM arithmetic.** Call \`parse_money_exact\`, \`verify_double_entry_journal\`, \`verify_agent_financial_output\`, \`audit_financial_file\`, and \`scan_financial_code\`.
3. **Immutable ledgers & strict SQL types (\`FIN-004\`, \`FIN-005\`, \`FIN-010\`).** Store minor units in \`BIGINT\`, never \`UPDATE\`/\`DELETE\` posted journal entries (append contra reversals), and always scope \`SUM()\` with \`GROUP BY currency\`.
4. **Idempotency & DDE security (\`FIN-006\`, \`FIN-007\`).** Attach deterministic \`idempotencyKey\` values on payment mutations and sanitize CSV text cells via \`sanitizeCsvTextCell()\`.
5. **Verify before finishing:**
   - \`npx -y @suranyx/ledger-core scan . --strict\`
   - \`npx -y @suranyx/ledger-core check <statement.csv|ofx> --strict\`
   - \`npx -y @suranyx/ledger-core studio\` (local workbench, zero telemetry)
${MARKER_END}`;

const CURSOR_RULE_CONTENT = `---
description: Enforce pure-BigInt financial math, immutable ledgers, idempotency, DDE security, and deterministic @suranyx/ledger-core MCP tools.
globs: "**/*.{ts,tsx,js,jsx,mjs,cjs,py,sql}"
alwaysApply: false
---

# Suranyx Financial Engineering Guardrails

- Never compute money with IEEE-754 floats, \`parseFloat()\`, or \`.toFixed()\`. Use \`@suranyx/ledger-core/money\` (\`money("$10.00").allocate([1, 1, 1])\`).
- Route agent-side arithmetic through the \`suranyx-ledger-core\` MCP server (10 deterministic pure-\`BigInt\` tools including \`verify_agent_financial_output\` and \`scan_financial_code\`).
- Keep financial SQL columns \`BIGINT\` minor units, journals append-only (contra reversals only), and \`SUM()\` queries grouped by \`currency\`.
- Always pass deterministic \`idempotencyKey\` on Stripe/Razorpay mutations and sanitize CSV exports against DDE injection.
- Run \`npx -y @suranyx/ledger-core scan . --strict\` before concluding financial code edits.
`;

function toLf(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function isInsideRoot(candidateAbs: string, rootAbs: string): boolean {
  const normRoot = rootAbs.endsWith(path.sep) ? rootAbs : `${rootAbs}${path.sep}`;
  if (process.platform === "win32") {
    return candidateAbs.toLowerCase() === rootAbs.toLowerCase() || candidateAbs.toLowerCase().startsWith(normRoot.toLowerCase());
  }
  return candidateAbs === rootAbs || candidateAbs.startsWith(normRoot);
}

function resolveSafeTarget(rootAbs: string, relPath: string): string {
  const abs = path.resolve(rootAbs, relPath);
  if (!isInsideRoot(abs, rootAbs)) {
    throw new InitAgentError("PATH_ESCAPE", `Target path escapes workspace root: "${relPath}".`);
  }
  return abs;
}

function normalizeAgents(rawAgents?: readonly string[]): AgentTarget[] {
  if (!rawAgents || rawAgents.length === 0) {
    return [...ALL_AGENT_TARGETS];
  }
  const tokens: string[] = [];
  for (const item of rawAgents) {
    for (const part of item.split(",")) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) tokens.push(cleaned);
    }
  }
  if (tokens.length === 0 || tokens.includes("all")) {
    return [...ALL_AGENT_TARGETS];
  }
  const validSet = new Set<string>(ALL_AGENT_TARGETS);
  const resolved: AgentTarget[] = [];
  const seen = new Set<AgentTarget>();
  for (const token of tokens) {
    if (!validSet.has(token)) {
      throw new InitAgentError(
        "UNKNOWN_AGENT",
        `Unknown agent "${token}". Valid options: ${ALL_AGENT_TARGETS.join(", ")}, or all.`
      );
    }
    const typed = token as AgentTarget;
    if (!seen.has(typed)) {
      seen.add(typed);
      resolved.push(typed);
    }
  }
  return resolved;
}

function writeFileLf(absPath: string, content: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, toLf(content), "utf8");
}

function planMcpJson(
  absPath: string,
  relPath: string,
  agent: AgentTarget,
  force: boolean,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    const fresh = `${JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: MCP_SERVER_ENTRY } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent, filePath: relPath, action: "create", kind: "mcp-json" };
  }

  const existingRaw = fs.readFileSync(absPath, "utf8");
  let parsed: Record<string, unknown>;
  try {
    const rawVal: unknown = JSON.parse(existingRaw);
    if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) {
      throw new Error("root must be a JSON object");
    }
    parsed = rawVal as Record<string, unknown>;
  } catch (err) {
    if (!force) {
      throw new InitAgentError(
        "INVALID_EXISTING_JSON",
        `Cannot safely merge malformed JSON at "${relPath}": ${err instanceof Error ? err.message : String(err)}. Pass --force to overwrite.`
      );
    }
    const fresh = `${JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: MCP_SERVER_ENTRY } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent, filePath: relPath, action: "update", kind: "mcp-json" };
  }

  const existingServers =
    parsed.mcpServers && typeof parsed.mcpServers === "object" && !Array.isArray(parsed.mcpServers)
      ? { ...(parsed.mcpServers as Record<string, unknown>) }
      : {};
  const priorEntry = existingServers[MCP_SERVER_KEY];
  const sameEntry =
    JSON.stringify(priorEntry) === JSON.stringify(MCP_SERVER_ENTRY);

  if (sameEntry) {
    return { agent, filePath: relPath, action: "unchanged", kind: "mcp-json" };
  }

  existingServers[MCP_SERVER_KEY] = MCP_SERVER_ENTRY;
  const merged = { ...parsed, mcpServers: existingServers };
  if (!dryRun) writeFileLf(absPath, `${JSON.stringify(merged, null, 2)}\n`);
  return { agent, filePath: relPath, action: "update", kind: "mcp-json" };
}

function planMarkdownBlock(
  absPath: string,
  relPath: string,
  agent: AgentTarget,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    if (!dryRun) writeFileLf(absPath, `${GUARDRAIL_MARKDOWN_BLOCK}\n`);
    return { agent, filePath: relPath, action: "create", kind: "markdown" };
  }

  const existing = toLf(fs.readFileSync(absPath, "utf8"));
  const startIdx = existing.indexOf(MARKER_START);
  const endIdx = existing.indexOf(MARKER_END);

  if (startIdx >= 0 && endIdx > startIdx) {
    const updated =
      existing.slice(0, startIdx) +
      GUARDRAIL_MARKDOWN_BLOCK +
      existing.slice(endIdx + MARKER_END.length);
    if (updated === existing) {
      return { agent, filePath: relPath, action: "unchanged", kind: "markdown" };
    }
    if (!dryRun) writeFileLf(absPath, updated);
    return { agent, filePath: relPath, action: "update", kind: "markdown" };
  }

  const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  const appended = `${existing}${sep}${GUARDRAIL_MARKDOWN_BLOCK}\n`;
  if (!dryRun) writeFileLf(absPath, appended);
  return { agent, filePath: relPath, action: "update", kind: "markdown" };
}

function planCursorRule(
  absPath: string,
  relPath: string,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    if (!dryRun) writeFileLf(absPath, CURSOR_RULE_CONTENT);
    return { agent: "cursor", filePath: relPath, action: "create", kind: "cursor-rule" };
  }
  const existing = toLf(fs.readFileSync(absPath, "utf8"));
  if (existing === CURSOR_RULE_CONTENT) {
    return { agent: "cursor", filePath: relPath, action: "unchanged", kind: "cursor-rule" };
  }
  if (!dryRun) writeFileLf(absPath, CURSOR_RULE_CONTENT);
  return { agent: "cursor", filePath: relPath, action: "update", kind: "cursor-rule" };
}

/**
 * Non-destructively configures Claude Code, Cursor, Windsurf, Codex, and/or Google Antigravity
 * with the `@suranyx/ledger-core` 10-tool MCP server and financial engineering guardrails.
 */
export function initAgentProject(options: InitAgentOptions = {}): InitAgentResult {
  const targetDir = path.resolve(options.targetDir ?? process.cwd());
  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const agents = normalizeAgents(options.agents);

  if (!fs.existsSync(targetDir)) {
    if (dryRun) {
      // Allow dry-run preview against a not-yet-created directory without mutating disk.
    } else {
      throw new InitAgentError("DIR_NOT_FOUND", `Target directory does not exist: ${targetDir}`);
    }
  } else if (!fs.statSync(targetDir).isDirectory()) {
    throw new InitAgentError("NOT_A_DIRECTORY", `Target path is not a directory: ${targetDir}`);
  }

  const actions: InitAgentAction[] = [];

  for (const agent of agents) {
    if (agent === "claude") {
      actions.push(planMcpJson(resolveSafeTarget(targetDir, ".mcp.json"), ".mcp.json", "claude", force, dryRun));
      actions.push(planMarkdownBlock(resolveSafeTarget(targetDir, "CLAUDE.md"), "CLAUDE.md", "claude", dryRun));
    } else if (agent === "cursor") {
      actions.push(planMcpJson(resolveSafeTarget(targetDir, ".cursor/mcp.json"), ".cursor/mcp.json", "cursor", force, dryRun));
      actions.push(
        planCursorRule(
          resolveSafeTarget(targetDir, ".cursor/rules/suranyx-financial-guardrails.mdc"),
          ".cursor/rules/suranyx-financial-guardrails.mdc",
          dryRun
        )
      );
    } else if (agent === "windsurf") {
      actions.push(planMcpJson(resolveSafeTarget(targetDir, ".windsurf/mcp.json"), ".windsurf/mcp.json", "windsurf", force, dryRun));
    } else if (agent === "codex") {
      actions.push(planMarkdownBlock(resolveSafeTarget(targetDir, "AGENTS.md"), "AGENTS.md", "codex", dryRun));
    } else if (agent === "antigravity") {
      actions.push(
        planMcpJson(
          resolveSafeTarget(targetDir, ".antigravity/mcp.json"),
          ".antigravity/mcp.json",
          "antigravity",
          force,
          dryRun
        )
      );
    }
  }

  return {
    targetDir,
    dryRun,
    agents,
    actions,
    createdCount: actions.filter((a) => a.action === "create").length,
    updatedCount: actions.filter((a) => a.action === "update").length,
    unchangedCount: actions.filter((a) => a.action === "unchanged").length,
  };
}
