#!/usr/bin/env node
process.argv.splice(2, 0, '--codex');
await import('../plugin/server.mjs');
