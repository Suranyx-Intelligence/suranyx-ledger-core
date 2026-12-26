import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  ALL_AGENT_TARGETS,
  CLAUDE_HOOK_COMMAND,
  CLAUDE_HOOK_MATCHER,
  InitAgentError,
  MARKER_END,
  MARKER_START,
  MCP_SERVER_ENTRY,
  MCP_SERVER_KEY,
  OPENCODE_MCP_ENTRY,
  initAgentProject,
} from "../src/initAgent.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT, "dist", "cli.js");

const EXPECTED_SKILLS = [
  "zero-float-financial-math",
  "double-entry-ledger-architecture",
  "ai-agent-financial-guardrails",
  "financial-csv-dde-security",
  "stripe-billing-and-idempotency",
  "multi-currency-fx-and-treasury",
  "global-tax-vat-and-gst-engine",
  "immutable-financial-sql-schema",
  "financial-code-review-and-ci-gates",
  "payment-reconciliation-and-ofx-parsing",
] as const;

const ALL_EXPECTED_FILES = [
  ".mcp.json",
  "CLAUDE.md",
  ".cursor/mcp.json",
  ".cursor/rules/suranyx-financial-guardrails.mdc",
  ".windsurf/mcp.json",
  "AGENTS.md",
  ".antigravity/mcp.json",
  "opencode.json",
  ".clinerules/suranyx-financial-guardrails.md",
  ".pi/AGENTS.md",
] as const;

const tempDirs: string[] = [];

function makeTempDir(prefix = "srx-init-test-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function parseFrontmatter(md: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(md);
  if (!match?.[1]) return {};
  const out: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

function runCli(args: readonly string[], cwd?: string) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: cwd ?? ROOT,
    encoding: "utf8",
    timeout: 15_000,
  });
}

describe("10-Skill Agent Pack (skills/*/SKILL.md)", () => {
  it("contains strictly the 10 expected skill directories", () => {
    const entries = fs
      .readdirSync(path.join(ROOT, "skills"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(entries).toEqual([...EXPECTED_SKILLS].sort());
  });

  it.each(EXPECTED_SKILLS)(
    "validates skills/%s/SKILL.md frontmatter, LF-only, code fence, and zero leaks",
    (slug) => {
      const abs = path.join(ROOT, "skills", slug, "SKILL.md");
      expect(fs.existsSync(abs)).toBe(true);
      const buf = fs.readFileSync(abs);
      expect(buf.includes(0x0d), `${slug} contains CR byte`).toBe(false);
      const text = buf.toString("utf8");
      const fm = parseFrontmatter(text);
      expect(fm.name).toBe(slug);
      expect(fm.license).toBe("MIT");
      expect((fm.description ?? "").length).toBeGreaterThan(20);
      expect(text).toContain("```");
      expect(text).not.toMatch(/@[g]mail\.com/i);
      expect(text).not.toMatch(/[A-Za-z]:[\\/][U]sers[\\/]/i);
      expect(text).not.toMatch(/\bprivate\s+beta\b|\bearly\s+beta\b|\bfree\s+beta\b/i);
    }
  );

  it("documents all 12 MCP tools inside skills/ai-agent-financial-guardrails/SKILL.md", () => {
    const text = fs.readFileSync(
      path.join(ROOT, "skills", "ai-agent-financial-guardrails", "SKILL.md"),
      "utf8"
    );
    expect(text).toContain("12");
    expect(text).toContain("scan_financial_code");
    expect(text).toContain("autofix_financial_code");
    expect(text).toContain("calculate_saas_metrics");
    expect(text).toContain("audit_financial_file");
    expect(text).toContain("verify_agent_financial_output");
    expect(text).toContain("--with-skills --with-claude-hooks");
  });

  it("keeps server.json aligned on 2025-12-11 schema, exact org casing, and 12 tools", () => {
    const sj = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8")) as {
      $schema: string;
      name: string;
      description: string;
    };
    expect(sj.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    expect(sj.name).toBe("io.github.Suranyx-Intelligence/suranyx-ledger-core");
    expect(sj.description).toContain("(12 tools)");
    expect(sj.description.length).toBeLessThanOrEqual(100);
  });
});

describe("initAgentProject() programmatic API (8 agents + skills + claude-hooks)", () => {
  it("supports dryRun on an existing empty directory without writing any file", () => {
    const dir = makeTempDir();
    const res = initAgentProject({ targetDir: dir, dryRun: true });
    expect(res.dryRun).toBe(true);
    expect(res.agents).toEqual(ALL_AGENT_TARGETS);
    expect(res.agents.length).toBe(8);
    expect(res.actions.length).toBe(10);
    expect(res.createdCount).toBe(10);
    expect(res.updatedCount).toBe(0);
    expect(res.unchangedCount).toBe(0);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("supports dryRun on a not-yet-created directory without mutating disk", () => {
    const base = makeTempDir();
    const missing = path.join(base, "future-project");
    const res = initAgentProject({ targetDir: missing, dryRun: true });
    expect(res.createdCount).toBe(10);
    expect(fs.existsSync(missing)).toBe(false);
  });

  it("creates all 10 files with LF-only bytes and exact MCP config for --agents all", () => {
    const dir = makeTempDir();
    const res = initAgentProject({ targetDir: dir });
    expect(res.createdCount).toBe(10);
    expect(res.updatedCount).toBe(0);
    expect(res.unchangedCount).toBe(0);

    for (const rel of ALL_EXPECTED_FILES) {
      const abs = path.join(dir, rel);
      expect(fs.existsSync(abs), `missing ${rel}`).toBe(true);
      const buf = fs.readFileSync(abs);
      expect(buf.includes(0x0d), `${rel} contains CR byte`).toBe(false);
    }

    for (const jsonRel of [".mcp.json", ".cursor/mcp.json", ".windsurf/mcp.json", ".antigravity/mcp.json"]) {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, jsonRel), "utf8")) as {
        mcpServers: Record<string, unknown>;
      };
      expect(parsed.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);
    }

    const opencode = JSON.parse(fs.readFileSync(path.join(dir, "opencode.json"), "utf8")) as {
      mcp: Record<string, unknown>;
    };
    expect(opencode.mcp[MCP_SERVER_KEY]).toEqual(OPENCODE_MCP_ENTRY);

    for (const mdRel of ["CLAUDE.md", "AGENTS.md", ".pi/AGENTS.md"]) {
      const text = fs.readFileSync(path.join(dir, mdRel), "utf8");
      expect(text).toContain(MARKER_START);
      expect(text).toContain(MARKER_END);
      expect(text).toContain("11 tools");
      expect(text).toContain("autofix_financial_code");
    }

    const rule = fs.readFileSync(path.join(dir, ".cursor/rules/suranyx-financial-guardrails.mdc"), "utf8");
    expect(rule).toContain("alwaysApply: false");
    expect(rule).toContain("11 deterministic");

    const clineRule = fs.readFileSync(path.join(dir, ".clinerules/suranyx-financial-guardrails.md"), "utf8");
    expect(clineRule).toContain("11 deterministic");
    expect(clineRule).toContain("autofix_financial_code");
  });

  it("is 100% idempotent on re-run with zero duplicate marker blocks", () => {
    const dir = makeTempDir();
    initAgentProject({ targetDir: dir });
    const second = initAgentProject({ targetDir: dir });
    expect(second.createdCount).toBe(0);
    expect(second.updatedCount).toBe(0);
    expect(second.unchangedCount).toBe(10);

    for (const mdRel of ["CLAUDE.md", "AGENTS.md", ".pi/AGENTS.md"]) {
      const text = fs.readFileSync(path.join(dir, mdRel), "utf8");
      expect(text.split(MARKER_START).length - 1).toBe(1);
      expect(text.split(MARKER_END).length - 1).toBe(1);
    }
  });

  it("preserves pre-existing sibling MCP servers inside .mcp.json and .cursor/mcp.json", () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, ".mcp.json"),
      JSON.stringify({ customFlag: true, mcpServers: { sibling: { command: "echo", args: ["hi"] } } }, null, 2),
      "utf8"
    );
    fs.mkdirSync(path.join(dir, ".cursor"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".cursor/mcp.json"),
      JSON.stringify({ mcpServers: { docs: { command: "npx", args: ["docs-mcp"] } } }, null, 2),
      "utf8"
    );

    const res = initAgentProject({ targetDir: dir, agents: ["claude", "cursor"] });
    expect(res.updatedCount).toBe(2);
    expect(res.createdCount).toBe(2);

    const rootMcp = JSON.parse(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")) as {
      customFlag: boolean;
      mcpServers: Record<string, unknown>;
    };
    expect(rootMcp.customFlag).toBe(true);
    expect(rootMcp.mcpServers.sibling).toEqual({ command: "echo", args: ["hi"] });
    expect(rootMcp.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);

    const cursorMcp = JSON.parse(fs.readFileSync(path.join(dir, ".cursor/mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(cursorMcp.mcpServers.docs).toEqual({ command: "npx", args: ["docs-mcp"] });
    expect(cursorMcp.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);
  });

  it("preserves pre-existing prose in CLAUDE.md and AGENTS.md without trailing newline", () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), "# Team Rules\n\nKeep commits small.", "utf8");
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Repo Guidelines\n", "utf8");

    const res = initAgentProject({ targetDir: dir, agents: ["claude", "codex"] });
    expect(res.updatedCount).toBe(2);

    const claude = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    expect(claude).toContain("# Team Rules\n\nKeep commits small.\n\n" + MARKER_START);

    const agents = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    expect(agents).toContain("# Repo Guidelines\n\n" + MARKER_START);
  });

  it("updates stale content between marker blocks while keeping surrounding prose intact", () => {
    const dir = makeTempDir();
    const stale = `# Header\n\n${MARKER_START}\nOUTDATED\n${MARKER_END}\n\n# Footer\n`;
    fs.writeFileSync(path.join(dir, "CLAUDE.md"), stale, "utf8");

    const res = initAgentProject({ targetDir: dir, agents: ["claude"] });
    const mdAction = res.actions.find((a) => a.filePath === "CLAUDE.md");
    expect(mdAction?.action).toBe("update");

    const updated = fs.readFileSync(path.join(dir, "CLAUDE.md"), "utf8");
    expect(updated).toContain("# Header");
    expect(updated).toContain("# Footer");
    expect(updated).not.toContain("OUTDATED");
    expect(updated).toContain("scan_financial_code");
    expect(updated.split(MARKER_START).length - 1).toBe(1);
  });

  it("refreshes modified .cursor/rules/suranyx-financial-guardrails.mdc cleanly", () => {
    const dir = makeTempDir();
    const rulePath = path.join(dir, ".cursor/rules/suranyx-financial-guardrails.mdc");
    fs.mkdirSync(path.dirname(rulePath), { recursive: true });
    fs.writeFileSync(rulePath, "stale rule\r\n", "utf8");

    const res = initAgentProject({ targetDir: dir, agents: ["cursor"] });
    expect(res.actions.find((a) => a.kind === "cursor-rule")?.action).toBe("update");
    const buf = fs.readFileSync(rulePath);
    expect(buf.includes(0x0d)).toBe(false);
    expect(buf.toString("utf8")).toContain("11 deterministic");
  });

  it("refreshes outdated MCP entry for suranyx-ledger-core while keeping other servers", () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".windsurf"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".windsurf/mcp.json"),
      JSON.stringify({
        mcpServers: {
          other: { command: "node", args: ["other.js"] },
          [MCP_SERVER_KEY]: { command: "node", args: ["old.js"] },
        },
      }),
      "utf8"
    );

    const res = initAgentProject({ targetDir: dir, agents: ["windsurf"] });
    expect(res.updatedCount).toBe(1);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, ".windsurf/mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(parsed.mcpServers.other).toEqual({ command: "node", args: ["other.js"] });
    expect(parsed.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);
  });

  it("handles existing .mcp.json missing mcpServers object or non-object root", () => {
    const dir1 = makeTempDir();
    fs.writeFileSync(path.join(dir1, ".mcp.json"), JSON.stringify({ version: 1 }), "utf8");
    const ok = initAgentProject({ targetDir: dir1, agents: ["claude"] });
    expect(ok.actions.find((a) => a.filePath === ".mcp.json")?.action).toBe("update");
    const p = JSON.parse(fs.readFileSync(path.join(dir1, ".mcp.json"), "utf8")) as {
      version: number;
      mcpServers: Record<string, unknown>;
    };
    expect(p.version).toBe(1);
    expect(p.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);

    const dir2 = makeTempDir();
    fs.writeFileSync(path.join(dir2, ".mcp.json"), "[]", "utf8");
    expect(() => initAgentProject({ targetDir: dir2, agents: ["claude"] })).toThrow(InitAgentError);
  });

  it("throws INVALID_EXISTING_JSON on malformed JSON unless force=true", () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, ".mcp.json"), "{not-valid-json", "utf8");

    expect(() => initAgentProject({ targetDir: dir, agents: ["claude"] })).toThrow(/INVALID|malformed/i);
    try {
      initAgentProject({ targetDir: dir, agents: ["claude"] });
    } catch (err) {
      expect((err as InitAgentError).code).toBe("INVALID_EXISTING_JSON");
    }

    const forced = initAgentProject({ targetDir: dir, agents: ["claude"], force: true });
    expect(forced.actions.find((a) => a.filePath === ".mcp.json")?.action).toBe("update");
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(parsed.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);
  });

  it("scopes strictly to requested comma-separated agents and deduplicates them", () => {
    const dir = makeTempDir();
    const res = initAgentProject({ targetDir: dir, agents: ["claude,cursor", "claude"] });
    expect(res.agents).toEqual(["claude", "cursor"]);
    expect(res.createdCount).toBe(4);
    expect(fs.existsSync(path.join(dir, ".mcp.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, ".cursor/mcp.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, ".windsurf/mcp.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "AGENTS.md"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".antigravity/mcp.json"))).toBe(false);
  });

  it("throws UNKNOWN_AGENT, DIR_NOT_FOUND, and NOT_A_DIRECTORY cleanly", () => {
    const dir = makeTempDir();
    expect(() => initAgentProject({ targetDir: dir, agents: ["vim-bot"] })).toThrow(InitAgentError);

    const missing = path.join(dir, "missing-subdir");
    expect(() => initAgentProject({ targetDir: missing })).toThrow(InitAgentError);

    const filePath = path.join(dir, "plain.txt");
    fs.writeFileSync(filePath, "hello", "utf8");
    expect(() => initAgentProject({ targetDir: filePath })).toThrow(InitAgentError);
  });

  it("does not leak Math.* or localStorage in src/initAgent.ts", () => {
    const src = fs
      .readFileSync(path.join(ROOT, "src", "initAgent.ts"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/\bMath\./);
    expect(src).not.toMatch(/\blocalStorage\b/);
  });

  it("handles --agents all explicitly when combined with other names", () => {
    const dir = makeTempDir();
    const res = initAgentProject({ targetDir: dir, agents: ["claude,all"] });
    expect(res.agents).toEqual(ALL_AGENT_TARGETS);
    expect(res.createdCount).toBe(10);
  });

  it("handles CRLF existing markdown cleanly by normalizing written output to LF-only", () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Windows File\r\nLine two\r\n", "utf8");
    initAgentProject({ targetDir: dir, agents: ["codex"] });
    const buf = fs.readFileSync(path.join(dir, "AGENTS.md"));
    expect(buf.includes(0x0d)).toBe(false);
    expect(buf.toString("utf8")).toContain("# Windows File\nLine two\n\n" + MARKER_START);
  });

  it("supports antigravity target standalone", () => {
    const dir = makeTempDir();
    const res = initAgentProject({ targetDir: dir, agents: ["antigravity"] });
    expect(res.actions).toEqual([
      { agent: "antigravity", filePath: ".antigravity/mcp.json", action: "create", kind: "mcp-json" },
    ]);
    expect(fs.existsSync(path.join(dir, ".antigravity/mcp.json"))).toBe(true);
  });
});

describe("CLI init-agent end-to-end (dist/cli.js)", () => {
  it("supports --dry-run --json without writing files", () => {
    const dir = makeTempDir();
    const res = runCli(["init-agent", dir, "--dry-run", "--json"]);
    expect(res.status, res.stderr || res.stdout).toBe(0);
    expect(res.stderr).toBe("");
    const parsed = JSON.parse(res.stdout) as {
      dryRun: boolean;
      createdCount: number;
      actions: Array<{ filePath: string; action: string }>;
    };
    expect(parsed.dryRun).toBe(true);
    expect(parsed.createdCount).toBe(10);
    expect(parsed.actions.length).toBe(10);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("writes all 10 files in text mode and reports unchanged on second run", () => {
    const dir = makeTempDir();
    const first = runCli(["init-agent", dir]);
    expect(first.status, first.stderr || first.stdout).toBe(0);
    expect(first.stdout).toContain("Suranyx Agent Setup (APPLIED)");
    expect(first.stdout).toContain("Summary: created=10 updated=0 unchanged=0");
    expect(fs.existsSync(path.join(dir, ".mcp.json"))).toBe(true);

    const second = runCli(["init-agent", dir, "--json"]);
    expect(second.status).toBe(0);
    const parsed = JSON.parse(second.stdout) as { unchangedCount: number; createdCount: number; updatedCount: number };
    expect(parsed.unchangedCount).toBe(10);
    expect(parsed.createdCount).toBe(0);
    expect(parsed.updatedCount).toBe(0);
  });

  it("supports --agents claude,cursor scoping cleanly", () => {
    const dir = makeTempDir();
    const res = runCli(["init-agent", dir, "--agents", "claude,cursor", "--json"]);
    expect(res.status, res.stderr || res.stdout).toBe(0);
    const parsed = JSON.parse(res.stdout) as { agents: string[]; createdCount: number };
    expect(parsed.agents).toEqual(["claude", "cursor"]);
    expect(parsed.createdCount).toBe(4);
  });

  it("exits 1 on malformed existing JSON without --force, exits 0 with --force", () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, ".mcp.json"), "{broken", "utf8");

    const fail = runCli(["init-agent", dir, "--agents", "claude"]);
    expect(fail.status).toBe(1);
    expect(fail.stderr).toContain("malformed");

    const ok = runCli(["init-agent", dir, "--agents", "claude", "--force"]);
    expect(ok.status, ok.stderr).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(parsed.mcpServers[MCP_SERVER_KEY]).toEqual(MCP_SERVER_ENTRY);
  });

  it("exits 1 on unknown agent name", () => {
    const dir = makeTempDir();
    const res = runCli(["init-agent", dir, "--agents", "nope-agent"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Unknown agent");
  });

  it("exits 1 when target directory does not exist without --dry-run", () => {
    const base = makeTempDir();
    const res = runCli(["init-agent", path.join(base, "no-such-dir")]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("does not exist");
  });

  it("prints init-agent as first command in --help", () => {
    const res = runCli(["--help"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("init-agent");
    expect(res.stdout).toContain("--agents");
    expect(res.stdout).toContain("--with-skills");
    expect(res.stdout).toContain("--with-claude-hooks");
    expect(res.stdout).toContain("--dry-run");
    expect(res.stdout).toContain("--force");
  });

  it("merges opencode.json preserving $schema, model, instructions & sibling mcp entries", () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, "opencode.json"),
      JSON.stringify(
        {
          $schema: "https://opencode.ai/config.json",
          model: "anthropic/claude-sonnet-4",
          instructions: ["docs/guide.md"],
          mcp: { postgres: { type: "local", command: ["npx", "pg"], enabled: true } },
        },
        null,
        2
      ),
      "utf8"
    );
    const res = initAgentProject({ targetDir: dir, agents: ["opencode"] });
    expect(res.updatedCount).toBe(1);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, "opencode.json"), "utf8")) as {
      $schema: string;
      model: string;
      instructions: string[];
      mcp: Record<string, unknown>;
    };
    expect(parsed.$schema).toBe("https://opencode.ai/config.json");
    expect(parsed.model).toBe("anthropic/claude-sonnet-4");
    expect(parsed.instructions).toEqual(["docs/guide.md"]);
    expect(parsed.mcp.postgres).toBeDefined();
    expect(parsed.mcp[MCP_SERVER_KEY]).toEqual(OPENCODE_MCP_ENTRY);
    expect(initAgentProject({ targetDir: dir, agents: ["opencode"] }).unchangedCount).toBe(1);
  });

  it("fails on corrupt opencode.json without --force and repairs with --force", () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, "opencode.json"), "{bad", "utf8");
    const bad = runCli(["init-agent", dir, "--agents", "opencode"]);
    expect(bad.status).toBe(1);
    const fixed = runCli(["init-agent", dir, "--agents", "opencode", "--force"]);
    expect(fixed.status).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, "opencode.json"), "utf8")) as { mcp: Record<string, unknown> };
    expect(parsed.mcp[MCP_SERVER_KEY]).toEqual(OPENCODE_MCP_ENTRY);
  });

  it("preserves existing .pi/AGENTS.md prose without duplicating marker blocks", () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".pi"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".pi/AGENTS.md"), "# Pi Workspace Notes\nDo not drop this line.", "utf8");
    expect(initAgentProject({ targetDir: dir, agents: ["pi"] }).updatedCount).toBe(1);
    expect(initAgentProject({ targetDir: dir, agents: ["pi"] }).unchangedCount).toBe(1);
    const txt = fs.readFileSync(path.join(dir, ".pi/AGENTS.md"), "utf8");
    expect(txt).toContain("Do not drop this line.");
    expect(txt.split(MARKER_START).length - 1).toBe(1);
  });

  it("syncs all 10 LF-only MIT skills into .agents/skills/ via --with-skills and --agents skills", () => {
    const dir = makeTempDir();
    const dry = JSON.parse(runCli(["init-agent", dir, "--agents", "skills", "--dry-run", "--json"]).stdout) as {
      createdCount: number;
      withSkills: boolean;
    };
    expect(dry.withSkills).toBe(true);
    expect(dry.createdCount).toBe(10);
    expect(fs.existsSync(path.join(dir, ".agents"))).toBe(false);

    const apply = JSON.parse(runCli(["init-agent", dir, "--agents", "all", "--with-skills", "--json"]).stdout) as {
      createdCount: number;
    };
    expect(apply.createdCount).toBe(20);
    for (const slug of EXPECTED_SKILLS) {
      const dest = path.join(dir, ".agents/skills", slug, "SKILL.md");
      const src = path.join(ROOT, "skills", slug, "SKILL.md");
      expect(fs.existsSync(dest), slug).toBe(true);
      const buf = fs.readFileSync(dest);
      expect(buf.includes(0x0d), slug).toBe(false);
      expect(buf.toString("utf8")).toBe(fs.readFileSync(src, "utf8").replace(/\r\n/g, "\n"));
    }

    const rerun = JSON.parse(runCli(["init-agent", dir, "--agents", "all", "--with-skills", "--json"]).stdout) as {
      unchangedCount: number;
    };
    expect(rerun.unchangedCount).toBe(20);
  });

  it("merges Claude Code PostToolUse hook non-destructively via --with-claude-hooks and deduplicates re-runs", () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".claude/settings.json"),
      JSON.stringify(
        {
          permissions: { allow: ["Read"] },
          env: { NODE_ENV: "development" },
          hooks: {
            PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo pre" }] }],
            PostToolUse: [{ matcher: "Write", hooks: [{ type: "command", command: "echo sibling" }] }],
          },
        },
        null,
        2
      ),
      "utf8"
    );

    const first = JSON.parse(runCli(["init-agent", dir, "--agents", "claude-hooks", "--json"]).stdout) as {
      updatedCount: number;
      withClaudeHooks: boolean;
    };
    expect(first.withClaudeHooks).toBe(true);
    expect(first.updatedCount).toBe(1);

    const parsed = JSON.parse(fs.readFileSync(path.join(dir, ".claude/settings.json"), "utf8")) as {
      permissions: { allow: string[] };
      env: Record<string, string>;
      hooks: { PreToolUse: unknown[]; PostToolUse: Array<{ matcher: string; hooks: Array<{ type: string; command: string }> }> };
    };
    expect(parsed.permissions.allow).toEqual(["Read"]);
    expect(parsed.env.NODE_ENV).toBe("development");
    expect(parsed.hooks.PreToolUse.length).toBe(1);
    expect(parsed.hooks.PostToolUse.length).toBe(2);
    expect(parsed.hooks.PostToolUse[1]?.matcher).toBe(CLAUDE_HOOK_MATCHER);
    expect(parsed.hooks.PostToolUse[1]?.hooks[0]?.command).toBe(CLAUDE_HOOK_COMMAND);

    const second = JSON.parse(runCli(["init-agent", dir, "--agents", "claude-hooks", "--json"]).stdout) as {
      unchangedCount: number;
    };
    expect(second.unchangedCount).toBe(1);
    const parsed2 = JSON.parse(fs.readFileSync(path.join(dir, ".claude/settings.json"), "utf8")) as {
      hooks: { PostToolUse: unknown[] };
    };
    expect(parsed2.hooks.PostToolUse.length).toBe(2);
  });

  it("fails on corrupt .claude/settings.json without --force and repairs with --force", () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".claude/settings.json"), "{corrupt", "utf8");
    expect(runCli(["init-agent", dir, "--with-claude-hooks"]).status).toBe(1);
    const repaired = runCli(["init-agent", dir, "--agents", "claude-hooks", "--force"]);
    expect(repaired.status).toBe(0);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, ".claude/settings.json"), "utf8")) as {
      hooks: { PostToolUse: unknown[] };
    };
    expect(parsed.hooks.PostToolUse.length).toBe(1);
  });

  it("supports --agents all --with-skills --with-claude-hooks producing 21 LF-only files", () => {
    const dir = makeTempDir();
    const res = JSON.parse(
      runCli(["init-agent", dir, "--agents", "all", "--with-skills", "--with-claude-hooks", "--json"]).stdout
    ) as { createdCount: number; actions: Array<{ filePath: string }> };
    expect(res.createdCount).toBe(21);
    for (const a of res.actions) {
      expect(fs.readFileSync(path.join(dir, a.filePath)).includes(0x0d), a.filePath).toBe(false);
    }
    const rerun = JSON.parse(
      runCli(["init-agent", dir, "--agents", "all", "--with-skills", "--with-claude-hooks", "--json"]).stdout
    ) as { unchangedCount: number };
    expect(rerun.unchangedCount).toBe(21);
  });
});
