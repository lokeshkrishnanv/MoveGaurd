/** GET /api/ai-status body: which AI features this deployment has configured. Never includes secrets. */
import { CUE_PACK } from './ai-data.generated.js';
import type { AiConfig } from './env.js';

export interface AiStatusBody {
  gemini: { available: boolean; model: string | null };
  elevenlabs: { available: boolean; voices: { id: string; label: string }[]; cuePack: boolean };
  adaption: { available: boolean; modelLabel: string | null };
}

export function buildStatus(config: AiConfig, cuePackAvailable: boolean = CUE_PACK.available): AiStatusBody {
  const coach = Boolean(config.gemini && config.signingSecret);
  const speech = Boolean(config.elevenlabs && config.signingSecret);
  return {
    gemini: { available: coach, model: coach ? (config.gemini?.model ?? null) : null },
    elevenlabs: {
      available: speech,
      voices: speech ? (config.elevenlabs?.voices ?? []).map((v) => ({ id: v.id, label: v.label })) : [],
      cuePack: cuePackAvailable,
    },
    adaption: { available: config.adaption.available, modelLabel: config.adaption.modelLabel },
  };
}
