/**
 * Risk Passport share links (cloud mode only): the owner's choices, what the confirmation lists, the one-time link,
 * status wording and plain-language errors. Pure functions; ShareSection.tsx renders them. Limits come from the API
 * contract (services/data/passportContract.ts), so the page never sends a request the API would reject.
 */
import type { AssessmentSummary, PassportCreate, PassportGrant, PassportInclude, UserProfile } from '@moveguard/core';
import { APP_URL } from '../../config';
import { SAFE_MESSAGES } from '../../services/api/errors';
import {
  SHARE_DAILY_LIMIT,
  SHARE_MAX_ACTIVE,
  SHARE_MAX_ASSESSMENTS,
  SHARE_MAX_DAYS,
  SHARE_MIN_DAYS,
  SHARE_TOKEN_PATTERN,
  labelIssue,
} from '../../services/data/passportContract';
import { ApiError, OfflineError } from '../../services/data/types';
import { userMessage } from '../../services/data/userMessage';
import { linkCodeEnding } from '../clinician/claimToken';
import { plural } from '../dashboard/records';
import { ACTIVITY_LABELS, EXPERIENCE_LABELS } from './ReportView';

// ───────────────────────────── choices ─────────────────────────────

export interface ExpiryOption {
  days: number;
  label: string;
}

/** Every option is within the API's 1 to 90 days. */
export const EXPIRY_OPTIONS: readonly ExpiryOption[] = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
].filter((o) => o.days >= SHARE_MIN_DAYS && o.days <= SHARE_MAX_DAYS);

export const DEFAULT_EXPIRY_DAYS = 7;

export interface ShareDraft {
  assessmentIds: string[];
  include: PassportInclude;
  expiresInDays: number;
  label: string;
}

/** Nothing chosen, no identifying details, no replay and no pain answer: every share starts private. */
export function defaultShareDraft(): ShareDraft {
  return {
    assessmentIds: [],
    include: { displayName: false, activityContexts: false, experienceLevel: false, replay: false, painReported: false },
    expiresInDays: DEFAULT_EXPIRY_DAYS,
    label: '',
  };
}

export interface ShareDraftErrors {
  assessmentIds?: string;
  expiresInDays?: string;
  label?: string;
}

/** Problems to fix before the confirmation opens (an empty object when there are none). */
export function validateShareDraft(draft: ShareDraft, known: ReadonlySet<string>): ShareDraftErrors {
  const errors: ShareDraftErrors = {};
  const ids = draft.assessmentIds.filter((id) => known.has(id));
  if (ids.length === 0) errors.assessmentIds = 'Choose at least one assessment to share.';
  else if (ids.length > SHARE_MAX_ASSESSMENTS) errors.assessmentIds = `Choose at most ${SHARE_MAX_ASSESSMENTS} assessments for one link.`;
  if (!EXPIRY_OPTIONS.some((o) => o.days === draft.expiresInDays)) errors.expiresInDays = 'Choose how long the link works.';
  const label = labelIssue(draft.label);
  if (label) errors.label = label;
  return errors;
}

export const hasErrors = (errors: ShareDraftErrors): boolean => Object.values(errors).some(Boolean);

/** The request for POST /v1/passports: always the chosen assessments only, never "all". */
export function toPassportCreate(draft: ShareDraft): PassportCreate {
  const label = draft.label.trim();
  return {
    scope: 'selected',
    assessmentIds: [...draft.assessmentIds],
    include: {
      displayName: draft.include.displayName === true,
      activityContexts: draft.include.activityContexts === true,
      experienceLevel: draft.include.experienceLevel === true,
      replay: draft.include.replay === true,
      painReported: draft.include.painReported === true,
    },
    expiresInDays: draft.expiresInDays,
    ...(label ? { label } : {}),
  };
}

/** Toggles one assessment, keeping the page's order and never going beyond the API's 10. */
export function toggleShared(summaries: AssessmentSummary[], selected: string[], id: string, on: boolean): string[] {
  const next = new Set(selected);
  if (on && next.size >= SHARE_MAX_ASSESSMENTS && !next.has(id)) return selected;
  if (on) next.add(id);
  else next.delete(id);
  return summaries.filter((s) => next.has(s.id)).map((s) => s.id);
}

// ───────────────────────────── what is shared ─────────────────────────────

export interface SharedDetail {
  label: string;
  value: string;
}

/** The identifying details a share includes, with the values the clinician will see. */
export function sharedDetails(include: PassportInclude, profile: UserProfile | null): SharedDetail[] {
  const out: SharedDetail[] = [];
  if (!profile) return out;
  if (include.displayName && profile.displayName) out.push({ label: 'Name', value: profile.displayName });
  if (include.activityContexts) {
    const activities = profile.activityContexts.map((a) => ACTIVITY_LABELS[a] ?? a);
    out.push({ label: 'Activities', value: activities.length ? activities.join(', ') : 'None saved' });
  }
  if (include.experienceLevel) out.push({ label: 'Experience level', value: EXPERIENCE_LABELS[profile.experienceLevel] ?? profile.experienceLevel });
  return out;
}

/** Short list of the identifying details a link shares, for the list of links. */
export function includedText(include: PassportInclude | undefined): string {
  const parts = [include?.displayName && 'name', include?.activityContexts && 'activities', include?.experienceLevel && 'experience level'].filter(
    (p): p is string => typeof p === 'string',
  );
  if (parts.length === 0) return 'No identifying details';
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What every shared assessment always includes (services/api/app/services/clinician.py `clinician_record`). */
export const SHARED_RESULT_TEXT =
  'Its date and time, result, score and confidence, measurements, tracking quality, movement patterns and explanation, and the comparison with your baseline when that baseline is shared too.';

/** The optional parts of each shared assessment, with the owner's choice in words (never colour or icons alone). */
export function assessmentExtras(include: PassportInclude | undefined): SharedDetail[] {
  return [
    { label: 'Movement replay', value: include?.replay === true ? 'Included. Your tracked skeleton, never video.' : 'Not included' },
    { label: 'Your answer about pain', value: include?.painReported === true ? 'Included' : 'Not included' },
  ];
}

/** Short text for the list of links: whether the replay and the pain answer are shared. */
export function extrasText(include: PassportInclude | undefined): string {
  const replay = include?.replay === true;
  const pain = include?.painReported === true;
  if (replay && pain) return 'Movement replay and pain answer included';
  if (replay) return 'Movement replay included, pain answer not included';
  if (pain) return 'Pain answer included, movement replay not included';
  return 'No movement replay or pain answer';
}

export function scopeText(grant: Pick<PassportGrant, 'scope' | 'assessmentIds'>): string {
  return grant.scope === 'all' ? 'All assessments, including new ones' : plural(grant.assessmentIds.length, 'assessment');
}

/** When a link made now for `days` days stops working (the server counts from its own clock). */
export function expiryFrom(now: Date, days: number): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

// ───────────────────────────── the one-time link ─────────────────────────────

/** `${APP_URL}/shared#<token>`: the token stays in the fragment, so it never reaches server logs. */
export function shareLink(token: string, appUrl: string = APP_URL): string {
  if (!SHARE_TOKEN_PATTERN.test(token)) throw new Error('The share link could not be built.');
  return `${appUrl.replace(/\/+$/, '')}/shared#${token}`;
}

/** The end of the link, which the clinician sees before opening it (features/clinician/claimToken). */
export const linkEnding = (token: string): string => linkCodeEnding(token);

// ───────────────────────────── status ─────────────────────────────

export type LinkState = 'waiting' | 'opened' | 'revoked' | 'expired';

export function linkState(grant: Pick<PassportGrant, 'status' | 'claimed'>): LinkState {
  if (grant.status === 'revoked') return 'revoked';
  if (grant.status === 'expired') return 'expired';
  return grant.claimed ? 'opened' : 'waiting';
}

/** Status in words (never colour alone). */
export const LINK_STATE_TEXT: Readonly<Record<LinkState, string>> = {
  waiting: 'Active, not opened yet',
  opened: 'Active, opened by a clinician',
  revoked: 'Ended, revoked',
  expired: 'Ended, expired',
};

export const isActive = (grant: Pick<PassportGrant, 'status'>): boolean => grant.status === 'active';

export function activeCount(grants: Pick<PassportGrant, 'status'>[]): number {
  return grants.filter(isActive).length;
}

/** What revoking takes away, for the confirmation. */
export function revokeConsequence(grant: Pick<PassportGrant, 'claimed'>): string {
  return grant.claimed
    ? 'The clinician who opened this link loses access straight away: they can no longer see your report or the shared assessments, and the notes they wrote about them are deleted. Reviews and a routine they already gave you stay in your account. This cannot be undone.'
    : 'Nobody has opened this link yet. Once revoked it can never be opened, even by someone who has it. This cannot be undone.';
}

export const REVOKE_ALL_CONSEQUENCE =
  'Every active link stops working at once. Clinicians who opened one lose access straight away: they can no longer see your reports or the shared assessments, and the notes they wrote about them are deleted. Reviews and routines they already gave you stay in your account. This cannot be undone.';

// ───────────────────────────── errors ─────────────────────────────

export type ShareProblem =
  | { kind: 'verify_email' }
  | { kind: 'reauth' }
  | { kind: 'rate_limited'; retryAfterSec?: number }
  | { kind: 'cap' }
  | { kind: 'offline' }
  | { kind: 'timeout' }
  | { kind: 'session' }
  | { kind: 'not_found' }
  | { kind: 'unknown_assessment' }
  | { kind: 'other'; message: string };

export function classifyShareError(err: unknown): ShareProblem {
  if (err instanceof OfflineError) return { kind: err.message === SAFE_MESSAGES.timeout ? 'timeout' : 'offline' };
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'email_verification_required':
        return { kind: 'verify_email' };
      case 'reauth_required':
        return { kind: 'reauth' };
      case 'rate_limited':
        return { kind: 'rate_limited', retryAfterSec: err.retryAfterSec };
      case 'conflict':
        return { kind: 'cap' };
      case 'unauthenticated':
        return { kind: 'session' };
      case 'not_found':
        return { kind: 'not_found' };
      case 'validation_error':
        if (err.details?.some((d) => d.path.startsWith('assessmentIds.'))) return { kind: 'unknown_assessment' };
        break;
    }
  }
  return { kind: 'other', message: userMessage(err) };
}

/** "in about 3 hours" (null when the server gave no time). */
export function waitText(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds < 3600) return `in about ${plural(Math.max(1, Math.ceil(seconds / 60)), 'minute')}`;
  return `in about ${plural(Math.ceil(seconds / 3600), 'hour')}`;
}

export interface ProblemText {
  title: string;
  body: string;
}

/** Why a link was not created, in plain words. Every text says that no link was made (or that none was shown). */
export function createProblemText(problem: ShareProblem): ProblemText {
  switch (problem.kind) {
    case 'verify_email':
      return {
        title: 'Verify your email address first',
        body: 'MoveGuard shares your data only from an account with a verified email address. Open the link in the verification email we sent you, then press Try again. No link was created.',
      };
    case 'reauth':
      return {
        title: 'Sign in again to share',
        body: 'For your security, creating a share link needs a recent sign-in. Enter your password to sign in again. You stay on this page, and the link is then created with the choices you confirmed. No link has been created yet.',
      };
    case 'rate_limited': {
      if (problem.retryAfterSec !== undefined && problem.retryAfterSec <= 120) {
        return { title: 'Too many requests', body: 'Too many requests in a short time. Wait a minute, then try again. No link was created.' };
      }
      const when = waitText(problem.retryAfterSec);
      return {
        title: 'Daily limit reached',
        body: `You can create up to ${SHARE_DAILY_LIMIT} share links a day, and you have reached that limit. No link was created. ${when ? `You can create another ${when}.` : 'Try again later.'}`,
      };
    }
    case 'cap':
      return {
        title: 'Too many active links',
        body: `You already have ${SHARE_MAX_ACTIVE} active share links, the most allowed at one time. Revoke a link you no longer need, then try again. No link was created.`,
      };
    case 'offline':
      return {
        title: 'No connection',
        body: 'The link was not created because MoveGuard could not be reached. Check your connection and try again.',
      };
    case 'timeout':
      return {
        title: 'No answer from MoveGuard',
        body: 'MoveGuard did not answer in time, so no link was shown. If a link was made anyway, nobody has it and it cannot be opened; it appears in your list, where you can revoke it. Check your connection and try again.',
      };
    case 'session':
      return { title: 'Your session has ended', body: 'Sign in again to create a share link. No link was created.' };
    case 'unknown_assessment':
      return {
        title: 'An assessment is no longer available',
        body: 'One of the chosen assessments is no longer in your account. Reload the page and choose again. No link was created.',
      };
    case 'not_found':
    case 'other':
      return {
        title: 'The link was not created',
        body: `${problem.kind === 'other' ? problem.message : SAFE_MESSAGES.not_found} No link was created.`,
      };
  }
}

/** Problems that can be fixed by simply trying again. */
export function canRetryCreate(problem: ShareProblem): boolean {
  return problem.kind === 'offline' || problem.kind === 'timeout' || problem.kind === 'other' || problem.kind === 'not_found';
}

/** Why revoking did not happen (shown in the revoke confirmation, which stays open). */
export function revokeProblemText(problem: ShareProblem, all = false): string {
  const what = all ? 'Your links were not revoked' : 'The link was not revoked';
  const still = all ? 'They still work.' : 'It still works.';
  switch (problem.kind) {
    case 'offline':
      return `${what} because MoveGuard could not be reached. ${still} Check your connection and try again.`;
    case 'timeout':
      return `MoveGuard did not answer in time, so it is not certain that ${all ? 'your links were' : 'the link was'} revoked. Check the list, then try again.`;
    case 'rate_limited':
      return `Too many requests in a short time. ${what}. Wait a minute, then try again.`;
    case 'session':
      return `Your session has ended. ${what}. Sign in again, then try again.`;
    case 'not_found':
      return 'This link no longer exists. Links are removed some time after they end, so nobody can use it.';
    default:
      return `${what}. ${problem.kind === 'other' ? problem.message : 'Please try again.'}`;
  }
}
