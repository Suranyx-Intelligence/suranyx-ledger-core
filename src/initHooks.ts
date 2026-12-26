/**
 * @suranyx/ledger-core — Non-Destructive Pre-Commit Hook Installer (`init-hooks`)
 *
 * Node.js >=20 only (uses strictly `node:child_process`, `node:fs`, and `node:path`).
 * Never uses shell string interpolation, never clobbers existing hook logic,
 * writes strictly LF-only scripts, and honors custom `core.hooksPath`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const HOOK_MARKER_START = "# suranyx-ledger-core:start";
export const HOOK_MARKER_END = "# suranyx-ledger-core:end";
export const HOOK_BLOCK_CONTENT = `${HOOK_MARKER_START}
npx -y @suranyx/ledger-core scan --staged --strict
${HOOK_MARKER_END}`;

export interface InitHooksOptions {
  readonly targetDir?: string;
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface InitHooksResult {
  readonly targetDir: string;
  readonly repoRoot: string;
  readonly hooksDir: string;
  readonly hookFilePath: string;
  readonly action: "create" | "update" | "unchanged";
  readonly dryRun: boolean;
}

export class InitHooksError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "InitHooksError";
    this.code = code;
  }
}

function toLf(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function resolveGitRepoInfo(cwd: string): { readonly repoRoot: string; readonly hooksDir: string } {
  let gitDirRaw = "";
  let topLevelRaw = "";
  try {
    gitDirRaw = execFileSync("git", ["rev-parse", "--git-dir"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    topLevelRaw = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new InitHooksError(
      "NOT_A_GIT_REPO",
      `Directory is not inside a git repository: "${cwd}". Run "git init" first.`
    );
  }

  let customHooksPath = "";
  try {
    customHooksPath = execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    customHooksPath = "";
  }

  const repoRoot = path.resolve(topLevelRaw);
  const hooksDir = customHooksPath
    ? path.isAbsolute(customHooksPath)
      ? customHooksPath
      : path.resolve(repoRoot, customHooksPath)
    : path.join(path.isAbsolute(gitDirRaw) ? gitDirRaw : path.resolve(cwd, gitDirRaw), "hooks");

  return { repoRoot, hooksDir };
}

function mergeHookContent(existingRaw: string, force: boolean): { readonly next: string; readonly changed: boolean } {
  const existing = toLf(existingRaw);
  const startIdx = existing.indexOf(HOOK_MARKER_START);
  const endIdx = existing.indexOf(HOOK_MARKER_END);

  if ((startIdx >= 0) !== (endIdx >= 0) || (startIdx >= 0 && endIdx < startIdx)) {
    if (!force) {
      throw new InitHooksError(
        "MALFORMED_HOOK_MARKERS",
        "Existing pre-commit hook has mismatched suranyx-ledger-core marker comments. Pass --force to rebuild cleanly."
      );
    }
    const base = existing.trimEnd();
    const next = base ? `${base}\n\n${HOOK_BLOCK_CONTENT}\n` : `#!/bin/sh\nset -e\n\n${HOOK_BLOCK_CONTENT}\n`;
    return { next, changed: next !== existing };
  }

  if (startIdx >= 0 && endIdx >= startIdx) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + HOOK_MARKER_END.length);
    const next = `${before}${HOOK_BLOCK_CONTENT}${after}`;
    return { next, changed: next !== existing };
  }

  const base = existing.trimEnd();
  if (!base) {
    const next = `#!/bin/sh\nset -e\n\n${HOOK_BLOCK_CONTENT}\n`;
    return { next, changed: true };
  }

  const next = `${base}\n\n${HOOK_BLOCK_CONTENT}\n`;
  return { next, changed: true };
}

/**
 * Installs or updates a non-destructive `pre-commit` git hook executing
 * `npx -y @suranyx/ledger-core scan --staged --strict`.
 */
export function initGitHooks(options: InitHooksOptions = {}): InitHooksResult {
  const targetDir = path.resolve(options.targetDir ?? process.cwd());
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new InitHooksError("DIR_NOT_FOUND", `Target directory not found: "${targetDir}".`);
  }

  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const { repoRoot, hooksDir } = resolveGitRepoInfo(targetDir);
  const hookFilePath = path.join(hooksDir, "pre-commit");

  if (!fs.existsSync(hookFilePath)) {
    const content = `#!/bin/sh\nset -e\n\n${HOOK_BLOCK_CONTENT}\n`;
    if (!dryRun) {
      fs.mkdirSync(hooksDir, { recursive: true });
      fs.writeFileSync(hookFilePath, content, { encoding: "utf8", mode: 0o755 });
      try {
        fs.chmodSync(hookFilePath, 0o755);
      } catch {
        // Windows NTFS ignores POSIX executable bits cleanly.
      }
    }
    return {
      targetDir,
      repoRoot,
      hooksDir,
      hookFilePath,
      action: "create",
      dryRun,
    };
  }

  const existing = fs.readFileSync(hookFilePath, "utf8");
  const merged = mergeHookContent(existing, force);
  if (!merged.changed) {
    return {
      targetDir,
      repoRoot,
      hooksDir,
      hookFilePath,
      action: "unchanged",
      dryRun,
    };
  }

  if (!dryRun) {
    fs.writeFileSync(hookFilePath, merged.next, { encoding: "utf8", mode: 0o755 });
    try {
      fs.chmodSync(hookFilePath, 0o755);
    } catch {
      // Windows NTFS ignores POSIX executable bits cleanly.
    }
  }

  return {
    targetDir,
    repoRoot,
    hooksDir,
    hookFilePath,
    action: "update",
    dryRun,
  };
}
