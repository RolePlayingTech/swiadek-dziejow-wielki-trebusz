#!/usr/bin/env node
/**
 * Repository secret & credential hygiene scanner (git ls-files).
 * Fails closed if any .env file (other than .env.example) is tracked in Git
 * or if any tracked text file matches known API key / token patterns.
 * NEVER prints matched secret values to stdout or stderr.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".ico",
  ".mp4", ".webm", ".mov", ".mp3", ".wav", ".flac",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".pdf", ".exe", ".msi", ".dll", ".lib", ".winmd", ".pyc", ".zip", ".tar", ".gz",
]);

const SECRET_RULES = [
  { id: "gcp-vertex-express-key", desc: "Google Cloud / Vertex / Gemini AQ. key", regex: /\bAQ\.[0-9A-Za-z._-]{25,}\b/ },
  { id: "gcp-firebase-api-key", desc: "Google Cloud / Firebase AIza key", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { id: "google-oauth-token", desc: "Google OAuth ya29. access token", regex: /\bya29\.[0-9A-Za-z._-]{20,}\b/ },
  { id: "meta-graph-token", desc: "Meta / Facebook Graph EAA access token", regex: /\bEAA[0-9A-Za-z]{25,}\b/ },
  { id: "elevenlabs-api-key", desc: "ElevenLabs sk_ API key", regex: /\bsk_[0-9A-Za-z]{25,}\b/ },
  { id: "openai-or-openrouter-key", desc: "OpenAI / OpenRouter sk- API key", regex: /\bsk-[0-9A-Za-z_-]{25,}\b/ },
  { id: "github-token", desc: "GitHub Personal Access Token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{30,}\b|\bgithub_pat_[0-9A-Za-z_]{40,}\b/ },
  { id: "aws-access-key", desc: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "private-key-pem", desc: "PEM / OpenSSH Private Key block", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/ },
  {
    id: "hardcoded-secret-assignment",
    desc: "Hardcoded API_KEY / ACCESS_TOKEN / SECRET assignment",
    regex: /^\s*(?:export\s+)?(?:GOOGLE_CLOUD_API_KEY|GOOGLE_API_KEY|GEMINI_API_KEY|ELEVENLABS_API_KEY|FB_ACCESS_TOKEN|META_ACCESS_TOKEN|MUMRO_CMS_SECRET|CHALLENGE_HMAC_SECRET|API_KEY|ACCESS_TOKEN|CLIENT_SECRET)\s*=\s*["']?(?!os\.|process\.|\$|""|''|<|YOUR_|twoj_|placeholder|test-only|dev-only)[0-9A-Za-z._-]{20,}["']?/i,
  },
];

const trackedFiles = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

const findings = [];

for (const relPath of trackedFiles) {
  const base = path.basename(relPath);
  if ((base === ".env" || base.startsWith(".env.")) && base !== ".env.example") {
    findings.push({ file: relPath, line: 1, rule: "tracked-dotenv-file", desc: "Tracked .env file in Git index" });
    continue;
  }

  const ext = path.extname(relPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) continue;

  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) continue;
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    continue;
  }
  if (!stat.isFile()) continue;

  const content = fs.readFileSync(fullPath, "utf8");
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of SECRET_RULES) {
      if (rule.regex.test(line)) {
        findings.push({ file: relPath, line: i + 1, rule: rule.id, desc: rule.desc });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`[check-secrets] FAILED (${findings.length} finding(s)):`);
  for (const f of findings) {
    console.error(`  - ${f.file}:${f.line} [${f.rule}] ${f.desc}`);
  }
  process.exit(1);
}

console.log(`[check-secrets] OK (${trackedFiles.length} tracked files verified, 0 secrets).`);
