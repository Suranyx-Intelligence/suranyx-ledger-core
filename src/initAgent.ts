/**
 * @suranyx/ledger-core — Universal 2026 AI Agent Setup Wizard (`init-agent`)
 *
 * Node.js >=20 only (uses strictly `node:fs`, `node:path`, and `node:url`).
 * Zero runtime dependencies, zero `Math.*`, zero `localStorage`, LF-only output,
 * strict target-directory containment.
 *
 * Core agent targets (8): claude, cursor, windsurf, codex, antigravity, opencode, cline, pi.
 * Optional add-on targets: skills (`.agents/skills/<slug>/SKILL.md`), claude-hooks (`.claude/settings.json`).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type AgentTarget =
  | "claude"
  | "cursor"
  | "windsurf"
  | "codex"
  | "antigravity"
  | "opencode"
  | "cline"
  | "pi";

export type AgentAddonTarget = "skills" | "claude-hooks";
export type InitAgentSelectableTarget = AgentTarget | AgentAddonTarget;

export const ALL_AGENT_TARGETS: readonly AgentTarget[] = [
  "claude",
  "cursor",
  "windsurf",
  "codex",
  "antigravity",
  "opencode",
  "cline",
  "pi",
] as const;

export const ALL_VALID_AGENT_TOKENS: readonly InitAgentSelectableTarget[] = [
  ...ALL_AGENT_TARGETS,
  "skills",
  "claude-hooks",
] as const;

export const MCP_SERVER_KEY = "suranyx-ledger-core";
export const MCP_SERVER_ENTRY = {
  command: "npx",
  args: ["-y", "@suranyx/ledger-core", "mcp"],
} as const;

export const OPENCODE_MCP_ENTRY = {
  type: "local",
  command: ["npx", "-y", "@suranyx/ledger-core", "mcp"],
  enabled: true,
} as const;

export const CLAUDE_HOOK_MATCHER = "Write|Edit|MultiEdit";
export const CLAUDE_HOOK_COMMAND = "npx -y @suranyx/ledger-core scan --staged --strict";
export const CLAUDE_POST_TOOL_HOOK_ENTRY = {
  matcher: CLAUDE_HOOK_MATCHER,
  hooks: [
    {
      type: "command",
      command: CLAUDE_HOOK_COMMAND,
    },
  ],
} as const;

export const MARKER_START = "<!-- suranyx-ledger-core:start -->";
export const MARKER_END = "<!-- suranyx-ledger-core:end -->";

export interface InitAgentOptions {
  readonly targetDir?: string;
  readonly agents?: readonly string[];
  readonly withSkills?: boolean;
  readonly withClaudeHooks?: boolean;
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface InitAgentAction {
  readonly agent: InitAgentSelectableTarget;
  readonly filePath: string;
  readonly action: "create" | "update" | "unchanged";
  readonly kind:
    | "mcp-json"
    | "opencode-json"
    | "markdown"
    | "cursor-rule"
    | "cline-rule"
    | "skill-md"
    | "claude-hooks";
}

export interface InitAgentResult {
  readonly targetDir: string;
  readonly dryRun: boolean;
  readonly agents: readonly AgentTarget[];
  readonly withSkills: boolean;
  readonly withClaudeHooks: boolean;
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
2. **Use deterministic MCP tools (11 tools) instead of free-text LLM arithmetic.** Call \`parse_money_exact\`, \`verify_double_entry_journal\`, \`verify_agent_financial_output\`, \`audit_financial_file\`, \`scan_financial_code\`, and \`autofix_financial_code\`.
3. **Immutable ledgers & strict SQL types (\`FIN-004\`, \`FIN-005\`, \`FIN-010\`).** Store minor units in \`BIGINT\`, never \`UPDATE\`/\`DELETE\` posted journal entries (append contra reversals), and always scope \`SUM()\` with \`GROUP BY currency\`.
4. **Idempotency & DDE security (\`FIN-006\`, \`FIN-007\`).** Attach deterministic \`idempotencyKey\` values on payment mutations and sanitize CSV text cells via \`sanitizeCsvTextCell()\`.
5. **Verify before finishing:**
   - \`npx -y @suranyx/ledger-core scan . --strict\`
   - \`npx -y @suranyx/ledger-core scan . --fix-dry-run\`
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
- Route agent-side arithmetic through the \`suranyx-ledger-core\` MCP server (11 deterministic pure-\`BigInt\` tools including \`verify_agent_financial_output\`, \`scan_financial_code\`, and \`autofix_financial_code\`).
- Keep financial SQL columns \`BIGINT\` minor units, journals append-only (contra reversals only), and \`SUM()\` queries grouped by \`currency\`.
- Always pass deterministic \`idempotencyKey\` on Stripe/Razorpay mutations and sanitize CSV exports against DDE injection.
- Run \`npx -y @suranyx/ledger-core scan . --strict\` before concluding financial code edits.
`;

const CLINE_RULE_CONTENT = `# Suranyx Financial Engineering Guardrails

Apply these rules whenever editing billing, payments, ledgers, invoices, tax, FX, or CSV/OFX export code:

- **Zero IEEE-754 money math:** Never use \`parseFloat()\`, \`Number()\`, or \`.toFixed()\` for currency totals. Use pure-\`BigInt\` minor units via \`@suranyx/ledger-core/money\`.
- **11 deterministic MCP tools:** Prefer \`parse_money_exact\`, \`verify_double_entry_journal\`, \`verify_agent_financial_output\`, \`audit_financial_file\`, \`scan_financial_code\`, and \`autofix_financial_code\`.
- **Immutable ledgers & SQL safety:** Use \`BIGINT\` minor-unit columns, append contra reversals instead of \`UPDATE\`/\`DELETE\`, and scope \`SUM()\` with \`GROUP BY currency\`.
- **Payment idempotency & DDE protection:** Pass deterministic \`idempotencyKey\` on mutations and sanitize CSV text cells via \`sanitizeCsvTextCell()\`.
- **Verify edits:** Run \`npx -y @suranyx/ledger-core scan --staged --strict\` (or \`scan . --fix-dry-run\`) before completing financial tasks.
`;

function toLf(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isInsideRoot(candidateAbs: string, rootAbs: string): boolean {
  const normRoot = rootAbs.endsWith(path.sep) ? rootAbs : `${rootAbs}${path.sep}`;
  if (process.platform === "win32") {
    return (
      candidateAbs.toLowerCase() === rootAbs.toLowerCase() ||
      candidateAbs.toLowerCase().startsWith(normRoot.toLowerCase())
    );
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

function resolveBundledSkillsDir(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidate = path.resolve(moduleDir, "..", "skills");
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
    throw new InitAgentError("SKILLS_DIR_MISSING", `Bundled skills directory not found: "${candidate}".`);
  }
  return candidate;
}

function normalizeSelections(
  rawAgents: readonly string[] | undefined,
  withSkillsFlag: boolean | undefined,
  withClaudeHooksFlag: boolean | undefined
): {
  readonly agents: AgentTarget[];
  readonly withSkills: boolean;
  readonly withClaudeHooks: boolean;
} {
  let withSkills = withSkillsFlag === true;
  let withClaudeHooks = withClaudeHooksFlag === true;

  if (!rawAgents || rawAgents.length === 0) {
    return { agents: [...ALL_AGENT_TARGETS], withSkills, withClaudeHooks };
  }

  const tokens: string[] = [];
  for (const item of rawAgents) {
    for (const part of item.split(",")) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) tokens.push(cleaned);
    }
  }

  if (tokens.length === 0) {
    return { agents: [...ALL_AGENT_TARGETS], withSkills, withClaudeHooks };
  }

  const coreSet = new Set<string>(ALL_AGENT_TARGETS);
  const validSet = new Set<string>(ALL_VALID_AGENT_TOKENS);
  let hasAll = false;
  const resolved: AgentTarget[] = [];
  const seen = new Set<AgentTarget>();

  for (const token of tokens) {
    if (token === "all") {
      hasAll = true;
      continue;
    }
    if (!validSet.has(token)) {
      throw new InitAgentError(
        "UNKNOWN_AGENT",
        `Unknown agent "${token}". Valid options: ${ALL_VALID_AGENT_TOKENS.join(", ")}, or all.`
      );
    }
    if (token === "skills") {
      withSkills = true;
      continue;
    }
    if (token === "claude-hooks") {
      withClaudeHooks = true;
      continue;
    }
    if (coreSet.has(token)) {
      const typed = token as AgentTarget;
      if (!seen.has(typed)) {
        seen.add(typed);
        resolved.push(typed);
      }
    }
  }

  return {
    agents: hasAll ? [...ALL_AGENT_TARGETS] : resolved,
    withSkills,
    withClaudeHooks,
  };
}

function writeFileLf(absPath: string, content: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, toLf(content), "utf8");
}

function readJsonObjectOrThrow(absPath: string, relPath: string, force: boolean): Record<string, unknown> | null {
  const existingRaw = fs.readFileSync(absPath, "utf8");
  try {
    const rawVal: unknown = JSON.parse(existingRaw);
    if (!isRecord(rawVal)) {
      throw new Error("root must be a JSON object");
    }
    return rawVal;
  } catch (err) {
    if (!force) {
      throw new InitAgentError(
        "INVALID_EXISTING_JSON",
        `Cannot safely merge malformed JSON at "${relPath}": ${err instanceof Error ? err.message : String(err)}. Pass --force to overwrite.`
      );
    }
    return null;
  }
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

  const parsed = readJsonObjectOrThrow(absPath, relPath, force);
  if (!parsed) {
    const fresh = `${JSON.stringify({ mcpServers: { [MCP_SERVER_KEY]: MCP_SERVER_ENTRY } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent, filePath: relPath, action: "update", kind: "mcp-json" };
  }

  const existingServers = isRecord(parsed.mcpServers) ? { ...parsed.mcpServers } : {};
  if (JSON.stringify(existingServers[MCP_SERVER_KEY]) === JSON.stringify(MCP_SERVER_ENTRY)) {
    return { agent, filePath: relPath, action: "unchanged", kind: "mcp-json" };
  }

  existingServers[MCP_SERVER_KEY] = MCP_SERVER_ENTRY;
  const merged = { ...parsed, mcpServers: existingServers };
  if (!dryRun) writeFileLf(absPath, `${JSON.stringify(merged, null, 2)}\n`);
  return { agent, filePath: relPath, action: "update", kind: "mcp-json" };
}

function planOpenCodeJson(
  absPath: string,
  relPath: string,
  force: boolean,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    const fresh = `${JSON.stringify({ mcp: { [MCP_SERVER_KEY]: OPENCODE_MCP_ENTRY } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent: "opencode", filePath: relPath, action: "create", kind: "opencode-json" };
  }

  const parsed = readJsonObjectOrThrow(absPath, relPath, force);
  if (!parsed) {
    const fresh = `${JSON.stringify({ mcp: { [MCP_SERVER_KEY]: OPENCODE_MCP_ENTRY } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent: "opencode", filePath: relPath, action: "update", kind: "opencode-json" };
  }

  const existingMcp = isRecord(parsed.mcp) ? { ...parsed.mcp } : {};
  if (JSON.stringify(existingMcp[MCP_SERVER_KEY]) === JSON.stringify(OPENCODE_MCP_ENTRY)) {
    return { agent: "opencode", filePath: relPath, action: "unchanged", kind: "opencode-json" };
  }

  existingMcp[MCP_SERVER_KEY] = OPENCODE_MCP_ENTRY;
  const merged = { ...parsed, mcp: existingMcp };
  if (!dryRun) writeFileLf(absPath, `${JSON.stringify(merged, null, 2)}\n`);
  return { agent: "opencode", filePath: relPath, action: "update", kind: "opencode-json" };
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

function planStaticRule(
  absPath: string,
  relPath: string,
  agent: AgentTarget,
  kind: "cursor-rule" | "cline-rule",
  content: string,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    if (!dryRun) writeFileLf(absPath, content);
    return { agent, filePath: relPath, action: "create", kind };
  }
  const existing = toLf(fs.readFileSync(absPath, "utf8"));
  if (existing === content) {
    return { agent, filePath: relPath, action: "unchanged", kind };
  }
  if (!dryRun) writeFileLf(absPath, content);
  return { agent, filePath: relPath, action: "update", kind };
}

function planOfflineSkillsSync(targetDir: string, dryRun: boolean): InitAgentAction[] {
  const skillsRoot = resolveBundledSkillsDir();
  const slugs = fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const results: InitAgentAction[] = [];
  for (const slug of slugs) {
    const srcSkillPath = path.join(skillsRoot, slug, "SKILL.md");
    if (!fs.existsSync(srcSkillPath)) continue;
    const expected = toLf(fs.readFileSync(srcSkillPath, "utf8"));
    const relPath = `.agents/skills/${slug}/SKILL.md`;
    const destAbs = resolveSafeTarget(targetDir, relPath);

    if (!fs.existsSync(destAbs)) {
      if (!dryRun) writeFileLf(destAbs, expected);
      results.push({ agent: "skills", filePath: relPath, action: "create", kind: "skill-md" });
      continue;
    }

    const existingRaw = fs.readFileSync(destAbs);
    const sameBytes = !existingRaw.includes(0x0d) && existingRaw.toString("utf8") === expected;
    if (sameBytes) {
      results.push({ agent: "skills", filePath: relPath, action: "unchanged", kind: "skill-md" });
    } else {
      if (!dryRun) writeFileLf(destAbs, expected);
      results.push({ agent: "skills", filePath: relPath, action: "update", kind: "skill-md" });
    }
  }
  return results;
}

function hasSuranyxClaudeHook(entries: readonly unknown[]): boolean {
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    if (entry.matcher !== CLAUDE_HOOK_MATCHER) continue;
    const hooksList = Array.isArray(entry.hooks) ? entry.hooks : [];
    for (const h of hooksList) {
      if (isRecord(h) && h.type === "command" && h.command === CLAUDE_HOOK_COMMAND) {
        return true;
      }
    }
  }
  return false;
}

function planClaudeHooks(
  absPath: string,
  relPath: string,
  force: boolean,
  dryRun: boolean
): InitAgentAction {
  if (!fs.existsSync(absPath)) {
    const fresh = `${JSON.stringify({ hooks: { PostToolUse: [CLAUDE_POST_TOOL_HOOK_ENTRY] } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent: "claude-hooks", filePath: relPath, action: "create", kind: "claude-hooks" };
  }

  const parsed = readJsonObjectOrThrow(absPath, relPath, force);
  if (!parsed) {
    const fresh = `${JSON.stringify({ hooks: { PostToolUse: [CLAUDE_POST_TOOL_HOOK_ENTRY] } }, null, 2)}\n`;
    if (!dryRun) writeFileLf(absPath, fresh);
    return { agent: "claude-hooks", filePath: relPath, action: "update", kind: "claude-hooks" };
  }

  const existingHooks = isRecord(parsed.hooks) ? { ...parsed.hooks } : {};
  const existingPostToolUse = Array.isArray(existingHooks.PostToolUse)
    ? [...existingHooks.PostToolUse]
    : [];

  if (hasSuranyxClaudeHook(existingPostToolUse)) {
    return { agent: "claude-hooks", filePath: relPath, action: "unchanged", kind: "claude-hooks" };
  }

  existingPostToolUse.push(CLAUDE_POST_TOOL_HOOK_ENTRY);
  existingHooks.PostToolUse = existingPostToolUse;
  const merged = { ...parsed, hooks: existingHooks };
  if (!dryRun) writeFileLf(absPath, `${JSON.stringify(merged, null, 2)}\n`);
  return { agent: "claude-hooks", filePath: relPath, action: "update", kind: "claude-hooks" };
}

/**
 * Non-destructively configures up to 8 coding agents (Claude Code, Cursor, Windsurf,
 * Codex, Google Antigravity, OpenCode, Cline, Pi), optional offline `.agents/skills/`
 * sync, and optional Claude Code `PostToolUse` guardrail hooks.
 */
export function initAgentProject(options: InitAgentOptions = {}): InitAgentResult {
  const targetDir = path.resolve(options.targetDir ?? process.cwd());
  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const { agents, withSkills, withClaudeHooks } = normalizeSelections(
    options.agents,
    options.withSkills,
    options.withClaudeHooks
  );

  if (!fs.existsSync(targetDir)) {
    if (!dryRun) {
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
        planStaticRule(
          resolveSafeTarget(targetDir, ".cursor/rules/suranyx-financial-guardrails.mdc"),
          ".cursor/rules/suranyx-financial-guardrails.mdc",
          "cursor",
          "cursor-rule",
          CURSOR_RULE_CONTENT,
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
    } else if (agent === "opencode") {
      actions.push(planOpenCodeJson(resolveSafeTarget(targetDir, "opencode.json"), "opencode.json", force, dryRun));
    } else if (agent === "cline") {
      actions.push(
        planStaticRule(
          resolveSafeTarget(targetDir, ".clinerules/suranyx-financial-guardrails.md"),
          ".clinerules/suranyx-financial-guardrails.md",
          "cline",
          "cline-rule",
          CLINE_RULE_CONTENT,
          dryRun
        )
      );
    } else if (agent === "pi") {
      actions.push(planMarkdownBlock(resolveSafeTarget(targetDir, ".pi/AGENTS.md"), ".pi/AGENTS.md", "pi", dryRun));
    }
  }

  if (withSkills) {
    actions.push(...planOfflineSkillsSync(targetDir, dryRun));
  }

  if (withClaudeHooks) {
    actions.push(planClaudeHooks(resolveSafeTarget(targetDir, ".claude/settings.json"), ".claude/settings.json", force, dryRun));
  }

  return {
    targetDir,
    dryRun,
    agents,
    withSkills,
    withClaudeHooks,
    actions,
    createdCount: actions.filter((a) => a.action === "create").length,
    updatedCount: actions.filter((a) => a.action === "update").length,
    unchangedCount: actions.filter((a) => a.action === "unchanged").length,
  };
}
