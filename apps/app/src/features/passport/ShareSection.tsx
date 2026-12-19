/**
 * Share with a clinician (cloud mode only; nothing at all is rendered in device-only mode).
 *
 * The owner chooses up to 10 assessments, the identifying details to include, whether each assessment's movement
 * replay and pain answer are shared (all off by default), how long the link works and a private label. A
 * confirmation lists exactly what will be shared before anything is sent. The one-time link is shown once, with a
 * Copy button and its expiry; the token lives only in the dialog's state and is gone when it closes. Links are
 * listed page by page with their status in words (and when a clinician opened them), and can be revoked one by one
 * or all at once. Nothing is shown as done before the API confirms it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AssessmentSummary, PassportCreate, PassportGrant, PassportInclude, UserProfile } from '@moveguard/core';
import { Button, Checkbox, ConfirmDialog, CopyButton, Dialog, LiveRegion, Select, ShareIcon, TextField, TrashIcon } from '@moveguard/ui';
import { useAuth } from '../../services/auth';
import { useRepository, type Repository } from '../../services/data';
import {
  SHARE_LABEL_MAX,
  SHARE_MAX_ACTIVE,
  SHARE_MAX_ASSESSMENTS,
  SHARE_MAX_KEPT,
  SHARE_RETENTION_DAYS,
  withoutToken,
} from '../../services/data/passportContract';
import { userMessage } from '../../services/data/userMessage';
import { formatDate, formatDateTime, isRetake, plural, typeLabel } from '../dashboard/records';
import { ACTIVITY_LABELS, EXPERIENCE_LABELS } from './ReportView';
import {
  EXPIRY_OPTIONS,
  LINK_STATE_TEXT,
  REVOKE_ALL_CONSEQUENCE,
  SHARED_RESULT_TEXT,
  activeCount,
  assessmentExtras,
  canRetryCreate,
  classifyShareError,
  createProblemText,
  defaultShareDraft,
  expiryFrom,
  extrasText,
  hasErrors,
  includedText,
  isActive,
  linkEnding,
  linkState,
  revokeConsequence,
  revokeProblemText,
  scopeText,
  shareLink,
  sharedDetails,
  toPassportCreate,
  toggleShared,
  validateShareDraft,
  type ShareDraft,
  type ShareDraftErrors,
  type ShareProblem,
} from './shareModel';

export interface ShareSectionProps {
  /** The owner's assessments, newest first; null when they could not be loaded (links can still be listed and revoked). */
  summaries: AssessmentSummary[] | null;
}

/** Renders only in cloud mode: device-only mode has no accounts, so there is nothing to show (no teaser). */
export function ShareSection({ summaries }: ShareSectionProps) {
  const repo = useRepository();
  if (repo.mode !== 'cloud') return null;
  return <CloudShareSection repo={repo} summaries={summaries} />;
}

// ───────────────────────────── links list ─────────────────────────────

type LinksState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: PassportGrant[]; nextCursor: string | null; loadingMore: boolean; moreError: string | null };

function mergeById(first: PassportGrant[], second: PassportGrant[]): PassportGrant[] {
  const seen = new Set(first.map((g) => g.id));
  return [...first, ...second.filter((g) => !seen.has(g.id))];
}

/** The owner's links, newest first, from the paginated API. Every change applies only what the API returned. */
function useShareLinks(repo: Repository) {
  const [state, setState] = useState<LinksState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(true);
  /** Bumped by every confirmed change, so a background reload that started earlier cannot undo it. */
  const version = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    repo.listPassports().then(
      (page) => active && setState({ kind: 'ready', items: page.items, nextCursor: page.nextCursor, loadingMore: false, moreError: null }),
      (err: unknown) => active && setState({ kind: 'error', message: userMessage(err, 'Your share links could not be loaded.') }),
    );
    return () => {
      active = false;
    };
  }, [repo, attempt]);

  const retry = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  /** Reloads the first page in the background; on failure, or after a newer change, the list stays as it is. */
  const refresh = useCallback(() => {
    const startedAt = version.current;
    repo.listPassports().then(
      (page) => {
        if (!mounted.current || version.current !== startedAt) return;
        setState({ kind: 'ready', items: page.items, nextCursor: page.nextCursor, loadingMore: false, moreError: null });
      },
      () => undefined,
    );
  }, [repo]);

  const loadMore = useCallback(async () => {
    if (state.kind !== 'ready' || !state.nextCursor || state.loadingMore) return;
    const cursor = state.nextCursor;
    setState({ ...state, loadingMore: true, moreError: null });
    try {
      const page = await repo.listPassports({ cursor });
      if (!mounted.current) return;
      setState((s) => (s.kind === 'ready' ? { ...s, items: mergeById(s.items, page.items), nextCursor: page.nextCursor, loadingMore: false } : s));
    } catch (err) {
      if (!mounted.current) return;
      setState((s) => (s.kind === 'ready' ? { ...s, loadingMore: false, moreError: userMessage(err, 'More links could not be loaded.') } : s));
    }
  }, [repo, state]);

  const add = useCallback((grant: PassportGrant) => {
    version.current += 1;
    setState((s) => (s.kind === 'ready' ? { ...s, items: mergeById([grant], s.items) } : s));
  }, []);

  const replace = useCallback((grant: PassportGrant) => {
    version.current += 1;
    setState((s) => (s.kind === 'ready' ? { ...s, items: s.items.map((g) => (g.id === grant.id ? grant : g)) } : s));
  }, []);

  const markAllRevoked = useCallback(() => {
    version.current += 1;
    setState((s) => (s.kind === 'ready' ? { ...s, items: s.items.map((g) => (isActive(g) ? { ...g, status: 'revoked' as const } : g)) } : s));
  }, []);

  return { state, retry, refresh, loadMore, add, replace, markAllRevoked };
}

// ───────────────────────────── section ─────────────────────────────

function CloudShareSection({ repo, summaries }: { repo: Repository; summaries: AssessmentSummary[] | null }) {
  const auth = useAuth();
  const profile = auth.me?.profile ?? null;
  const links = useShareLinks(repo);
  const [announcement, setAnnouncement] = useState({ text: '', key: 0 });
  const [revoking, setRevoking] = useState<PassportGrant | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [focusList, setFocusList] = useState(false);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);

  // After a revoke the pressed button is gone (the link is no longer active), so the closing dialog cannot give focus
  // back to it: focus moves to the list heading instead (this effect runs after the dialog's own focus handling).
  useEffect(() => {
    if (!focusList) return;
    listHeadingRef.current?.focus();
    setFocusList(false);
  }, [focusList]);

  const announce = (text: string) => setAnnouncement((a) => ({ text, key: a.key + 1 }));
  const ready = links.state.kind === 'ready' ? links.state : null;
  const items = ready?.items ?? [];
  const active = activeCount(items);
  const showRevokeAll = links.state.kind === 'error' || active > 0 || Boolean(ready?.nextCursor);

  const onCreated = (grant: PassportGrant) => {
    links.add(grant);
    links.refresh(); // creating a link can remove older ended links on the server
  };

  const revokeOne = async () => {
    const target = revoking;
    if (!target) return;
    try {
      const updated = await repo.revokePassport(target.id);
      links.replace(updated);
      setRevoking(null);
      setFocusList(true);
      announce('Link revoked. Nobody can use it any more.');
    } catch (err) {
      const problem = classifyShareError(err);
      if (problem.kind === 'not_found' || problem.kind === 'timeout') links.refresh();
      throw new Error(revokeProblemText(problem));
    }
  };

  const revokeEverything = async () => {
    try {
      const { revoked } = await repo.revokeAllPassports();
      links.markAllRevoked();
      setRevokingAll(false);
      setFocusList(true);
      announce(revoked === 0 ? 'No links were active, so nothing changed.' : `${plural(revoked, 'link')} revoked. Nobody can use them any more.`);
      links.refresh();
    } catch (err) {
      const problem = classifyShareError(err);
      if (problem.kind === 'timeout') links.refresh();
      throw new Error(revokeProblemText(problem, true));
    }
  };

  return (
    <section className="rec-share" aria-labelledby="pp-share-title">
      <header className="rec-share__header">
        <h2 id="pp-share-title" className="mg-headline">
          Share with a clinician
        </h2>
        <p className="mg-muted rec-share__intro">
          Create a private link for a clinician who uses MoveGuard. The first verified clinician who opens it can see the
          assessments you choose until the link expires or you revoke it. You confirm exactly what is shared before the
          link is made.
        </p>
      </header>

      <div className="rec-share__grid">
        {summaries && summaries.length > 0 ? (
          <ShareForm summaries={summaries} profile={profile} activeLinks={active} onCreated={onCreated} />
        ) : (
          summaries && (
            <p className="mg-body-s mg-muted">Once you have recorded an assessment, you can share it with a clinician here.</p>
          )
        )}

        <section className="rec-share__links" aria-labelledby="pp-links-title">
          <div className="rec-share__links-head">
            <h3 id="pp-links-title" ref={listHeadingRef} tabIndex={-1} className="mg-title rec-share__focus-target">
              Your share links
            </h3>
            {ready && (
              <p className="mg-body-s mg-muted">
                Active: {active} of {SHARE_MAX_ACTIVE}
              </p>
            )}
            {showRevokeAll && (
              <Button variant="danger" size="sm" iconStart={<TrashIcon size={16} />} onClick={() => setRevokingAll(true)}>
                Revoke all links
              </Button>
            )}
          </div>

          {links.state.kind === 'loading' && (
            <p className="mg-body-s mg-muted" role="status">
              Loading your share links
            </p>
          )}
          {links.state.kind === 'error' && (
            <div className="rec-share__error">
              <p className="app-field-error" role="alert">
                {links.state.message}
              </p>
              <Button size="sm" variant="secondary" onClick={links.retry}>
                Try again
              </Button>
            </div>
          )}
          {ready && items.length === 0 && <p className="mg-body-s mg-muted">You have not created any share links.</p>}
          {ready && items.length > 0 && (
            <ul className="rec-share__list">
              {items.map((grant) => (
                <LinkRow key={grant.id} grant={grant} onRevoke={() => setRevoking(grant)} />
              ))}
            </ul>
          )}
          {ready?.nextCursor && (
            <div>
              <Button size="sm" variant="secondary" onClick={() => void links.loadMore()} loading={ready.loadingMore} loadingText="Loading">
                Show more links
              </Button>
            </div>
          )}
          {ready?.moreError && (
            <p className="app-field-error" role="alert">
              {ready.moreError}
            </p>
          )}
          <p className="mg-body-s mg-muted">
            Ended links are kept for {SHARE_RETENTION_DAYS} days. Creating a new link removes older ended links, and at most{' '}
            {SHARE_MAX_KEPT} links are kept in total.
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={revoking !== null}
        title="Revoke this share link?"
        description={revoking ? revokeConsequence(revoking) : undefined}
        destructive
        confirmLabel="Revoke link"
        busyLabel="Revoking"
        onCancel={() => setRevoking(null)}
        onConfirm={revokeOne}
      >
        {revoking && (
          <dl className="rec-share__facts">
            <div>
              <dt>Link</dt>
              <dd>{linkName(revoking)}</dd>
            </div>
            <div>
              <dt>Shares</dt>
              <dd>{sharesText(revoking)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{LINK_STATE_TEXT[linkState(revoking)]}</dd>
            </div>
          </dl>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={revokingAll}
        title="Revoke all your share links?"
        description={REVOKE_ALL_CONSEQUENCE}
        destructive
        confirmLabel="Revoke all links"
        busyLabel="Revoking"
        onCancel={() => setRevokingAll(false)}
        onConfirm={revokeEverything}
      />

      <LiveRegion message={announcement.text} announceKey={announcement.key} />
    </section>
  );
}

function linkName(grant: PassportGrant): string {
  return grant.label ? grant.label : `Link created ${formatDate(grant.createdAt)}`;
}

/** "2 assessments. Name. No movement replay or pain answer." */
function sharesText(grant: PassportGrant): string {
  return `${scopeText(grant)}. ${includedText(grant.include)}. ${extrasText(grant.include)}.`;
}

function LinkRow({ grant, onRevoke }: { grant: PassportGrant; onRevoke: () => void }) {
  const state = linkState(grant);
  const name = linkName(grant);
  return (
    <li className="rec-share__item">
      <div className="rec-share__item-main">
        <p className="mg-title rec-share__item-name">{name}</p>
        <p className={`mg-body-s rec-share__status rec-share__status--${state}`}>{LINK_STATE_TEXT[state]}</p>
        <dl className="rec-share__facts">
          <div>
            <dt>Shares</dt>
            <dd>{sharesText(grant)}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{formatDateTime(grant.createdAt)}</dd>
          </div>
          {grant.claimedAt && (
            <div>
              <dt>Opened</dt>
              <dd>{formatDateTime(grant.claimedAt)}</dd>
            </div>
          )}
          {state !== 'revoked' && (
            <div>
              <dt>{state === 'expired' ? 'Expired' : 'Expires'}</dt>
              <dd>{formatDateTime(grant.expiresAt)}</dd>
            </div>
          )}
          {grant.lastViewedAt && (
            <div>
              <dt>Last viewed</dt>
              <dd>{formatDateTime(grant.lastViewedAt)}</dd>
            </div>
          )}
        </dl>
      </div>
      {isActive(grant) && (
        <Button size="sm" variant="secondary" onClick={onRevoke} aria-label={`Revoke ${name}`}>
          Revoke
        </Button>
      )}
    </li>
  );
}

// ───────────────────────────── create form ─────────────────────────────

function ShareForm({
  summaries,
  profile,
  activeLinks,
  onCreated,
}: {
  summaries: AssessmentSummary[];
  profile: UserProfile | null;
  activeLinks: number;
  onCreated: (grant: PassportGrant) => void;
}) {
  const [draft, setDraft] = useState<ShareDraft>(defaultShareDraft);
  const [errors, setErrors] = useState<ShareDraftErrors>({});
  const [capReached, setCapReached] = useState(false);
  const [request, setRequest] = useState<{ body: PassportCreate; chosen: AssessmentSummary[]; at: Date } | null>(null);
  const known = useMemo(() => new Set(summaries.map((s) => s.id)), [summaries]);
  const formRef = useRef<HTMLFormElement>(null);

  // Assessments deleted meanwhile leave the selection.
  useEffect(() => {
    setDraft((d) => (d.assessmentIds.every((id) => known.has(id)) ? d : { ...d, assessmentIds: d.assessmentIds.filter((id) => known.has(id)) }));
  }, [known]);

  const update = (change: Partial<ShareDraft>) => {
    setDraft((d) => ({ ...d, ...change }));
    setCapReached(false);
  };
  const setInclude = (key: keyof PassportInclude, on: boolean) => update({ include: { ...draft.include, [key]: on } });

  const review = (event: FormEvent) => {
    event.preventDefault();
    const found = validateShareDraft(draft, known);
    setErrors(found);
    if (hasErrors(found)) {
      // Move to the first field that needs attention.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-share-invalid="true"] input')?.focus());
      return;
    }
    if (activeLinks >= SHARE_MAX_ACTIVE) {
      setCapReached(true);
      return;
    }
    const chosen = summaries.filter((s) => draft.assessmentIds.includes(s.id));
    setRequest({ body: toPassportCreate({ ...draft, assessmentIds: chosen.map((s) => s.id) }), chosen, at: new Date() });
  };

  const finish = (created: boolean) => {
    setRequest(null);
    if (created) {
      setDraft(defaultShareDraft()); // the next link starts private again
      setErrors({});
    }
  };

  return (
    <>
      <form ref={formRef} className="rec-share__form" onSubmit={review} noValidate aria-labelledby="pp-share-create-title">
        <h3 id="pp-share-create-title" className="mg-title">
          Create a share link
        </h3>
        <SharePicker
          summaries={summaries}
          selected={draft.assessmentIds}
          error={errors.assessmentIds}
          onChange={(assessmentIds) => {
            update({ assessmentIds });
            if (errors.assessmentIds && assessmentIds.length > 0) setErrors((e) => ({ ...e, assessmentIds: undefined }));
          }}
        />
        <fieldset className="app-fieldset">
          <legend className="mg-label">Identifying details</legend>
          <p className="mg-body-s mg-muted app-fieldset__hint">
            Off by default. Tick only what the clinician should see. Your email address is never shared.
          </p>
          <Checkbox
            label="Name"
            hint={profile?.displayName ? `Shown as "${profile.displayName}"` : 'No name saved'}
            checked={draft.include.displayName}
            disabled={!profile?.displayName}
            onChange={(e) => setInclude('displayName', e.target.checked)}
          />
          <Checkbox
            label="Activities"
            hint={profile?.activityContexts.length ? profile.activityContexts.map((a) => ACTIVITY_LABELS[a] ?? a).join(', ') : 'None saved'}
            checked={draft.include.activityContexts}
            disabled={!profile?.activityContexts.length}
            onChange={(e) => setInclude('activityContexts', e.target.checked)}
          />
          <Checkbox
            label="Experience level"
            hint={profile ? EXPERIENCE_LABELS[profile.experienceLevel] : 'Not saved'}
            checked={draft.include.experienceLevel}
            disabled={!profile}
            onChange={(e) => setInclude('experienceLevel', e.target.checked)}
          />
        </fieldset>
        <fieldset className="app-fieldset">
          <legend className="mg-label">Also share for each assessment</legend>
          <p className="mg-body-s mg-muted app-fieldset__hint">
            Off by default. Without these, the clinician still sees each result, its measurements and its explanation.
          </p>
          <Checkbox
            label="Movement replay"
            hint="Your tracked skeleton during the assessment, never video."
            checked={draft.include.replay === true}
            onChange={(e) => setInclude('replay', e.target.checked)}
          />
          <Checkbox
            label="Your answer about pain"
            hint="Whether you said you had pain, swelling or an injury before the assessment."
            checked={draft.include.painReported === true}
            onChange={(e) => setInclude('painReported', e.target.checked)}
          />
        </fieldset>
        <Select
          label="Link works for"
          hint="It stops working after this time. You can revoke it sooner."
          options={EXPIRY_OPTIONS.map((o) => ({ value: String(o.days), label: o.label }))}
          value={String(draft.expiresInDays)}
          error={errors.expiresInDays}
          onChange={(e) => update({ expiresInDays: Number(e.target.value) })}
        />
        <TextField
          label="Label"
          optional
          hint={`Only you see it, for example the clinician's name. Up to ${SHARE_LABEL_MAX} characters.`}
          value={draft.label}
          error={errors.label}
          autoComplete="off"
          onChange={(e) => {
            update({ label: e.target.value });
            if (errors.label) setErrors((x) => ({ ...x, label: undefined }));
          }}
        />
        {capReached && (
          <p className="app-field-error" role="alert">
            You already have {SHARE_MAX_ACTIVE} active share links, the most allowed at one time. Revoke a link you no longer need, then
            create a new one.
          </p>
        )}
        <div className="rec-share__actions">
          <Button type="submit" iconStart={<ShareIcon size={18} />}>
            Review and create link
          </Button>
        </div>
      </form>
      {/* Outside the form in the React tree: events inside the dialog's portal must not reach the form's submit. */}
      {request && (
        <CreateShareDialog
          request={request.body}
          chosen={request.chosen}
          profile={profile}
          now={request.at}
          onCreated={onCreated}
          onClose={finish}
        />
      )}
    </>
  );
}

function SharePicker({
  summaries,
  selected,
  error,
  onChange,
}: {
  summaries: AssessmentSummary[];
  selected: string[];
  error?: string;
  onChange: (ids: string[]) => void;
}) {
  const chosen = useMemo(() => new Set(selected), [selected]);
  const full = chosen.size >= SHARE_MAX_ASSESSMENTS;
  const errorId = 'pp-share-picker-error';
  return (
    <fieldset
      className="app-fieldset rec-passport__picker"
      aria-describedby={error ? `pp-share-picker-hint ${errorId}` : 'pp-share-picker-hint'}
      data-share-invalid={error ? 'true' : undefined}
    >
      <legend className="mg-label">Assessments to share</legend>
      <p id="pp-share-picker-hint" className="mg-body-s mg-muted app-fieldset__hint">
        Choose up to {SHARE_MAX_ASSESSMENTS}. Only these are shared, not assessments you record later.
      </p>
      {error && (
        <p id={errorId} className="app-field-error">
          {error}
        </p>
      )}
      <div className="rec-passport__picker-tools">
        <span className="mg-body-s mg-muted" aria-live="polite">
          {chosen.size} of {SHARE_MAX_ASSESSMENTS} chosen{full ? '. Untick one to choose another.' : ''}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange([])} disabled={chosen.size === 0}>
          Clear
        </Button>
      </div>
      <ul className="rec-passport__picker-list">
        {summaries.map((s) => (
          <li key={s.id}>
            <Checkbox
              label={`${typeLabel(s.type)}, ${formatDate(s.createdAt)}`}
              hint={isRetake(s) ? 'Retake needed' : s.risk.status === 'scored' && typeof s.risk.score === 'number' ? `Score ${Math.round(s.risk.score)}` : 'Score unavailable'}
              checked={chosen.has(s.id)}
              disabled={full && !chosen.has(s.id)}
              onChange={(e) => onChange(toggleShared(summaries, selected, s.id, e.target.checked))}
            />
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

// ───────────────────────────── confirmation and the one-time link ─────────────────────────────

type CreatePhase =
  | { kind: 'confirm' }
  | { kind: 'creating' }
  | { kind: 'problem'; problem: ShareProblem }
  | { kind: 'created'; link: string; ending: string; expiresAt: string };

type ResendState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'failed'; message: string };

function CreateShareDialog({
  request,
  chosen,
  profile,
  now,
  onCreated,
  onClose,
}: {
  request: PassportCreate;
  chosen: AssessmentSummary[];
  profile: UserProfile | null;
  now: Date;
  onCreated: (grant: PassportGrant) => void;
  onClose: (created: boolean) => void;
}) {
  const repo = useRepository();
  const auth = useAuth();
  const [phase, setPhase] = useState<CreatePhase>({ kind: 'confirm' });
  const [resend, setResend] = useState<ResendState>({ kind: 'idle' });
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [copied, setCopied] = useState(false);
  const [closeWarning, setCloseWarning] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const warningRef = useRef<HTMLParagraphElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A new phase replaces the dialog's content: move focus to its heading so it is read out. While a link is being
  // created after "Try again" or signing in, the pressed button is gone, so focus goes to the busy Create button.
  useEffect(() => {
    if (phase.kind === 'problem' || phase.kind === 'created') headingRef.current?.focus();
    else if (phase.kind === 'creating' && (!document.activeElement || document.activeElement === document.body)) createRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    if (closeWarning) warningRef.current?.focus();
  }, [closeWarning]);

  const create = async () => {
    setPhase({ kind: 'creating' });
    try {
      const created = await repo.createPassport(request);
      const link = shareLink(created.token);
      if (!mounted.current) return;
      setPhase({ kind: 'created', link, ending: linkEnding(created.token), expiresAt: created.expiresAt });
      onCreated(withoutToken(created));
    } catch (err) {
      if (mounted.current) setPhase({ kind: 'problem', problem: classifyShareError(err) });
    }
  };

  const retryAfterVerifying = async () => {
    // A fresh ID token carries the verified email address once the person has opened the verification link.
    await auth.getIdToken(true).catch(() => null);
    await create();
  };

  const sendVerification = async () => {
    if (!auth.sendVerificationEmail || resend.kind === 'sending') return;
    setResend({ kind: 'sending' });
    try {
      await auth.sendVerificationEmail();
      if (mounted.current) setResend({ kind: 'sent' });
    } catch (err) {
      if (mounted.current) setResend({ kind: 'failed', message: userMessage(err, 'The email could not be sent. Please try again.') });
    }
  };

  const signInAgain = async (event: FormEvent) => {
    event.preventDefault();
    if (signingIn) return;
    if (!password) {
      setPasswordError('Enter your password.');
      return;
    }
    setSigningIn(true);
    setPasswordError(null);
    try {
      await auth.reauthenticate(password);
    } catch (err) {
      if (mounted.current) {
        setSigningIn(false);
        setPasswordError(userMessage(err, 'Your password could not be checked. Please try again.'));
      }
      return;
    }
    if (!mounted.current) return;
    setSigningIn(false);
    setPassword('');
    await create();
  };

  const busy = phase.kind === 'creating' || signingIn;
  const created = phase.kind === 'created';

  const requestClose = () => {
    if (busy) return;
    if (created && !copied && !closeWarning) {
      setCloseWarning(true);
      return;
    }
    onClose(created);
  };

  const title = created ? 'Share link created' : 'Create a share link';
  const description =
    phase.kind === 'confirm' || phase.kind === 'creating'
      ? 'Check what the clinician will see. Nothing is shared until you press Create link.'
      : undefined;

  let body: ReactNode;
  let footer: ReactNode;
  if (phase.kind === 'confirm' || phase.kind === 'creating') {
    body = <ShareSummary request={request} chosen={chosen} profile={profile} now={now} />;
    footer = (
      <>
        <Button ref={cancelRef} variant="secondary" onClick={() => onClose(false)} disabled={phase.kind === 'creating'}>
          Cancel
        </Button>
        <Button ref={createRef} onClick={() => void create()} loading={phase.kind === 'creating'} loadingText="Creating link">
          Create link
        </Button>
      </>
    );
  } else if (phase.kind === 'problem') {
    const text = createProblemText(phase.problem);
    const problem = phase.problem;
    body = (
      <div className="rec-share__problem">
        <h3 ref={headingRef} tabIndex={-1} className="mg-title rec-share__focus-target">
          {text.title}
        </h3>
        <p>{text.body}</p>
        {problem.kind === 'verify_email' && resend.kind === 'sent' && (
          <p className="mg-body-s" role="status">
            Verification email sent to {auth.user?.email ?? 'your email address'}. Open the link in it, then press Try again.
          </p>
        )}
        {problem.kind === 'verify_email' && resend.kind === 'failed' && (
          <p className="app-field-error" role="alert">
            {resend.message}
          </p>
        )}
        {problem.kind === 'reauth' && (
          <form className="rec-share__reauth" onSubmit={(e) => void signInAgain(e)} noValidate>
            <TextField
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              error={passwordError ?? undefined}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
            <div>
              <Button type="submit" loading={busy} loadingText={signingIn ? 'Signing in' : 'Creating link'}>
                Sign in and create link
              </Button>
            </div>
          </form>
        )}
      </div>
    );
    footer = (
      <>
        <Button variant="secondary" onClick={() => onClose(false)} disabled={busy}>
          {problem.kind === 'reauth' ? 'Cancel' : 'Close'}
        </Button>
        {problem.kind === 'verify_email' && auth.sendVerificationEmail && (
          <Button variant="secondary" onClick={() => void sendVerification()} loading={resend.kind === 'sending'} loadingText="Sending">
            Resend verification email
          </Button>
        )}
        {(problem.kind === 'verify_email' || canRetryCreate(problem)) && (
          <Button onClick={() => void (problem.kind === 'verify_email' ? retryAfterVerifying() : create())}>Try again</Button>
        )}
      </>
    );
  } else {
    body = (
      <div className="rec-share__created">
        <h3 ref={headingRef} tabIndex={-1} className="mg-title rec-share__focus-target">
          Copy your link now
        </h3>
        <p>
          This is the only time the link is shown. MoveGuard keeps only a fingerprint of it and cannot show it again. If you lose it,
          revoke it and create a new one.
        </p>
        <div className="rec-share__link-row">
          <TextField
            label="Share link"
            readOnly
            value={phase.link}
            fieldClassName="rec-share__link-field"
            onFocus={(e) => e.currentTarget.select()}
            onCopy={() => setCopied(true)}
          />
          <CopyButton
            text={phase.link}
            label="Copy link"
            copiedLabel="Link copied"
            variant="primary"
            size="md"
            onCopied={() => {
              setCopied(true);
              setCloseWarning(false);
            }}
          />
        </div>
        <dl className="app-facts">
          <div>
            <dt>Works until</dt>
            <dd>{formatDateTime(phase.expiresAt)}, unless you revoke it sooner</dd>
          </div>
          <div>
            <dt>Link ends with</dt>
            <dd>
              <code className="mg-data">{phase.ending}</code>
              <span className="app-facts__more">The clinician sees this ending before opening the link, so they can check it.</span>
            </dd>
          </div>
        </dl>
        <p className="mg-body-s mg-muted">
          Send it only to your clinician, for example in a private message. The first verified clinician who opens it gets access;
          nobody else can use it after that.
        </p>
        {closeWarning && (
          <p ref={warningRef} tabIndex={-1} className="app-field-error rec-share__focus-target" role="alert">
            You have not copied the link yet, and it cannot be shown again. Copy it first, or press Done again to close without it.
          </p>
        )}
      </div>
    );
    footer = <Button onClick={requestClose}>Done</Button>;
  }

  return (
    <Dialog
      open
      size="md"
      title={title}
      description={description}
      initialFocusRef={cancelRef}
      dismissible={!busy}
      closeOnBackdrop={!created}
      onClose={requestClose}
      footer={footer}
    >
      {body}
    </Dialog>
  );
}

/** Exactly what the clinician will be able to see and do, before anything is sent. */
function ShareSummary({ request, chosen, profile, now }: { request: PassportCreate; chosen: AssessmentSummary[]; profile: UserProfile | null; now: Date }) {
  const details = sharedDetails(request.include, profile);
  const expiry = EXPIRY_OPTIONS.find((o) => o.days === request.expiresInDays)?.label ?? plural(request.expiresInDays, 'day');
  return (
    <dl className="app-facts rec-share__summary">
      <div>
        <dt>Assessments ({chosen.length})</dt>
        <dd>
          <ul className="rec-share__chosen">
            {chosen.map((s) => (
              <li key={s.id}>
                {typeLabel(s.type)}, {formatDate(s.createdAt)}
              </li>
            ))}
          </ul>
          <span className="app-facts__more">Only these. Assessments you record later are not shared.</span>
        </dd>
      </div>
      <div>
        <dt>For each assessment</dt>
        <dd>
          {SHARED_RESULT_TEXT}
          <ul className="rec-share__chosen">
            {assessmentExtras(request.include).map((d) => (
              <li key={d.label}>
                {d.label}: {d.value}
              </li>
            ))}
          </ul>
        </dd>
      </div>
      <div>
        <dt>Identifying details</dt>
        <dd>
          {details.length > 0 ? (
            <ul className="rec-share__chosen">
              {details.map((d) => (
                <li key={d.label}>
                  {d.label}: {d.value}
                </li>
              ))}
            </ul>
          ) : (
            'None. Your name, activities and experience level are left out.'
          )}
          <span className="app-facts__more">Your email address is never shared.</span>
        </dd>
      </div>
      <div>
        <dt>Also included</dt>
        <dd>
          Your routine activity over the last 12 months (sessions completed, the most recent one and your 28-day completion rate),
          and any clinician reviews of these assessments.
        </dd>
      </div>
      <div>
        <dt>Who can open it</dt>
        <dd>The first verified clinician who opens the link. After that, nobody else can use it.</dd>
      </div>
      <div>
        <dt>What they can do</dt>
        <dd>
          See what is shared, keep notes that only they can read, review a result, and assign a routine that becomes your current
          routine.
        </dd>
      </div>
      <div>
        <dt>How long</dt>
        <dd>
          {expiry}, until about {formatDateTime(expiryFrom(now, request.expiresInDays))}. You can revoke it sooner at any time.
        </dd>
      </div>
      {request.label && (
        <div>
          <dt>Label (only you see it)</dt>
          <dd>{request.label}</dd>
        </div>
      )}
    </dl>
  );
}
