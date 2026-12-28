#!/usr/bin/env node
/**
 * Ensures dist/cli.js uses strict Unix LF line endings and starts with
 * `#!/usr/bin/env node\n` so `npx @suranyx/ledger-core` works identically on
 * Linux, macOS, and Windows.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(ROOT, "dist", "cli.js");

if (!fs.existsSync(cliPath)) {
  console.error("normalize-cli-lf: dist/cli.js not found");
  process.exit(1);
}

const raw = fs.readFileSync(cliPath, "utf8");
let normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
if (!normalized.startsWith("#!/usr/bin/env node\n")) {
  normalized = `#!/usr/bin/env node\n${normalized.replace(/^#![^\n]*\n?/, "")}`;
}
fs.writeFileSync(cliPath, normalized, { encoding: "utf8" });
try {
  fs.chmodSync(cliPath, 0o755);
} catch {
  // chmod is a no-op on Windows NTFS
}

// Copy compact sanitized sample CSVs into dist/samples/ so cold `npx --sample <name>` works without a git clone.
const BUNDLED_SAMPLE_FILES = ["mercury-usd.csv", "hostile-dde.csv", "stripe-balance-usd.csv"];
const srcSamplesDir = path.join(ROOT, "examples", "samples");
const distSamplesDir = path.join(ROOT, "dist", "samples");
fs.mkdirSync(distSamplesDir, { recursive: true });
for (const fileName of BUNDLED_SAMPLE_FILES) {
  const srcPath = path.join(srcSamplesDir, fileName);
  if (!fs.existsSync(srcPath)) {
    console.error(`normalize-cli-lf: missing bundled sample source: ${srcPath}`);
    process.exit(1);
  }
  const content = fs.readFileSync(srcPath, "utf8").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  fs.writeFileSync(path.join(distSamplesDir, fileName), content, { encoding: "utf8" });
}
