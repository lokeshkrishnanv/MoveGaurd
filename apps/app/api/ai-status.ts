/** GET /api/ai-status — Vercel Node.js function (web-standard handler). Reports configured AI features, never secrets. */
import { readConfig } from './_lib/env.js';
import { json, methodNotAllowed } from './_lib/http.js';
import { buildStatus } from './_lib/status.js';

export function GET(): Response {
  return json(buildStatus(readConfig(process.env)));
}

export function POST(): Response {
  return methodNotAllowed(['GET']);
}
