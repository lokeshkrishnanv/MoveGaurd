/**
 * Which earlier turns of an "ask" conversation may reach Gemini. The client sends the history, so it is untrusted:
 *  - a "coach" turn is replayed to Gemini as the model's own earlier answer only when it carries the coachSig that
 *    /api/coach issued for exactly this answer to exactly the question before it; otherwise it is dropped;
 *  - a question the medical pre-screen would decline is dropped together with the answer to it, so medical topics
 *    cannot reach the model through the history either.
 * Questions are the person's own words and are kept; rule 7 of the system prompt treats them as questions only.
 */
import type { ChatTurn } from './coach-input.js';
import { isMedicalQuestion } from './grounding.js';
import { verifyCoachTurn } from './signing.js';

export function trustedHistory(turns: readonly ChatTurn[], secret: string, nowMs: number = Date.now()): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    if (turn.role === 'user') {
      if (isMedicalQuestion(turn.text)) {
        if (turns[i + 1]?.role === 'coach') i += 1;
        continue;
      }
      out.push({ role: 'user', text: turn.text });
      continue;
    }
    const question = turns[i - 1];
    if (question?.role === 'user' && verifyCoachTurn(question.text, turn.text, turn.sig, secret, nowMs)) {
      out.push({ role: 'coach', text: turn.text });
    }
  }
  return out;
}
