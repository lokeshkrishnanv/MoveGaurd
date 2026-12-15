/** POST /api/tts — Vercel Node.js function. ElevenLabs speech for signed coach text only. */
import { readConfig } from './_lib/env.js';
import { methodNotAllowed } from './_lib/http.js';
import { handleTts } from './_lib/tts-handler.js';

export function POST(request: Request): Promise<Response> {
  return handleTts(request, { config: readConfig(process.env) });
}

export function GET(): Response {
  return methodNotAllowed(['POST']);
}
