#!/usr/bin/env node
// PostToolUse hook (docs/decisions.md D25): append one line per Edit/Write to .claude/edit-log.jsonl
// (gitignored). Raw record only; the reasons live in docs/change-ledger.md.
import { readFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const file = input.tool_input?.file_path || input.tool_input?.notebook_path || null;
appendFileSync(path.join(dir, '.claude', 'edit-log.jsonl'), JSON.stringify({
  time: new Date().toISOString(),
  session: input.session_id ?? null,
  tool: input.tool_name ?? null,
  file: file ? path.relative(dir, file) : null,
}) + '\n');
