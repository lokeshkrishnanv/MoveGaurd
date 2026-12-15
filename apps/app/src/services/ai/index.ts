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

/** Shared instance: status is fetched once per page session (an unreachable result is retried after 30 s). */
export function getAiService(): AiService {
  service ??= createAiService();
  return service;
}
