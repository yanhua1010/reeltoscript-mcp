#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ENDPOINT, startStdioBridge } from '../src/bridge.mjs';

const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  process.stderr.write(`reeltoscript-mcp — stdio bridge for the ReelToScript remote MCP server

Usage:
  reeltoscript-mcp [options]

Environment variables:
  REELTOSCRIPT_API_KEY   Optional for initialize/tools/list; required for tools/call
                         Create one at https://reeltoscript.com/settings/apikeys
  REELTOSCRIPT_MCP_URL   Remote MCP endpoint (default: ${DEFAULT_ENDPOINT})

Options:
  -h, --help             Show this help message
  -v, --version          Show package version
`);
  process.exit(0);
}

if (args.includes('--version') || args.includes('-v')) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const pkgPath = path.resolve(__dirname, '../package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  process.stdout.write(`${pkg.version}\n`);
  process.exit(0);
}

const endpoint = process.env.REELTOSCRIPT_MCP_URL?.trim() || DEFAULT_ENDPOINT;
const apiKey = process.env.REELTOSCRIPT_API_KEY?.trim() || '';

startStdioBridge({ endpoint, apiKey });
