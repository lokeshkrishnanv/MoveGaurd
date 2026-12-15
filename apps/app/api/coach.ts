/** POST /api/coach — Vercel Node.js function. Grounded Gemini explanations (mode "explain") and Q&A (mode "ask"). */
import { handleCoach } from './_lib/coach-handler.js';
import { readConfig } from './_lib/env.js';
import { methodNotAllowed } from './_lib/http.js';

export function POST(request: Request): Promise<Response> {
  return handleCoach(request, { config: readConfig(process.env) });
}

export function GET(): Response {
  return methodNotAllowed(['POST']);
}
