/**
 * AI services (Gemini movement coach + ElevenLabs speech) for the app. Implementation of the contract in ./types.
 * The provider keys live only in the Vercel functions under apps/app/api/; this module calls them same-origin.
 */
import { createAiService } from './client';
import type { AiService } from './types';

export * from './types';
export { toCoachInput, COACH_CLIENT_LIMITS } from './coach-input';
export { createAiService, UNREACHABLE_STATUS, type AiServiceOptions } from './client';

let service: AiService | null = null;

/**
 * The functions are deployed only with the hosted app. A page served from this computer (vite dev/preview or the
 * static preview server) has no /api, so the status probe is skipped there instead of logging a 404.
 * Set VITE_AI_LOCAL_FUNCTIONS=true when running the functions locally (for example with `vercel dev`).
 */
export function shouldProbeFunctions(hostname: string, localFunctions = false): boolean {
  if (localFunctions) return true;
  return !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i.test(hostname);
}

/** Shared instance: status is fetched once per page session (an unreachable result is retried after 30 s). */
export function getAiService(): AiService {
  service ??= createAiService({
    probe: shouldProbeFunctions(
      typeof location === 'undefined' ? '' : location.hostname,
      import.meta.env.VITE_AI_LOCAL_FUNCTIONS === 'true',
    ),
  });
  return service;
}
