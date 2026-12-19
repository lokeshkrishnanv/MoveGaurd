/**
 * The clinician's review of one shared result: agree, or change its category, with a reason. The review is stored
 * separately and never changes the original result; the athlete sees it with their result, labelled with the
 * reviewer label the API returns. One review per share and assessment: saving again replaces it. Nothing is shown as
 * saved before the API confirms it.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ClinicianAssessment, ClinicianReview } from '@moveguard/core';
import { Button, LiveRegion, RadioGroup, RiskBadge, Select } from '@moveguard/ui';
import { useRepository } from '../../services/data';
import { formatDateTime } from '../dashboard/records';
import {
  CATEGORY_LABELS,
  REVIEW_RATIONALE_MAX,
  clinicianErrorText,
  draftFromReview,
  emptyReviewDraft,
  hasReviewErrors,
  isScoredAssessment,
  overrideOptions,
  reviewInput,
  reviewOutcomeText,
  validateReview,
  type ReviewDecision,
  type ReviewDraft,
  type ReviewDraftErrors,
} from './clinicianAssessmentModel';

export interface ReviewSectionProps {
  grantId: string;
  assessment: ClinicianAssessment;
}

export function ReviewSection({ grantId, assessment }: ReviewSectionProps) {
  const repo = useRepository();
  const [saved, setSaved] = useState<ClinicianReview | null>(assessment.review ?? null);
  const [editing, setEditing] = useState(!assessment.review);
  const [draft, setDraft] = useState<ReviewDraft>(emptyReviewDraft);
  const [errors, setErrors] = useState<ReviewDraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState({ text: '', key: 0 });
  const [focusSaved, setFocusSaved] = useState(false);
  const savedHeadingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const mounted = useRef(true);
  const current = assessment.risk.category;
  const reviewable = isScoredAssessment(assessment);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!focusSaved) return;
    savedHeadingRef.current?.focus();
    setFocusSaved(false);
  }, [focusSaved]);

  const change = (next: Partial<ReviewDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setFailure(null);
  };

  const startEditing = () => {
    setDraft(saved ? draftFromReview(saved) : emptyReviewDraft());
    setErrors({});
    setFailure(null);
    setEditing(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found = validateReview(draft, current);
    setErrors(found);
    if (hasReviewErrors(found)) {
      // Move to the first field that needs attention (a radio group takes focus on its current radio).
      requestAnimationFrame(() => {
        const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        const target = invalid?.getAttribute('role') === 'radiogroup' ? invalid.querySelector<HTMLElement>('[role="radio"][tabindex="0"]') : invalid;
        target?.focus();
      });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const review = await repo.reviewAssessment(grantId, assessment.id, reviewInput(draft));
      if (!mounted.current) return;
      setSaved(review);
      setEditing(false);
      setFocusSaved(true);
      setAnnouncement((a) => ({ text: 'Review saved. The athlete sees it with their result.', key: a.key + 1 }));
    } catch (err) {
      if (mounted.current) setFailure(clinicianErrorText(err, saved ? 'Your review was not changed.' : 'The review was not saved.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const rationaleLength = Array.from(draft.rationale.trim()).length;
  const rationaleHintId = 'clin-review-reason-hint';
  const rationaleErrorId = 'clin-review-reason-error';

  return (
    <section className="rec-section" aria-labelledby="clin-review-title" id="clin-review">
      <div className="rec-section__head">
        <div>
          <h2 id="clin-review-title" className="mg-headline">
            Your review
          </h2>
          <p className="mg-body-s mg-muted">
            Agree with the screening result or change its category. The original result is never changed; the athlete sees your review next to
            it.
          </p>
        </div>
      </div>

      {!reviewable ? (
        <p className="mg-body-s mg-muted">This recording did not produce a score, so there is no result to review.</p>
      ) : (
        <>
          {saved && !editing && (
            <div className="rec-clin__review" role="group" aria-labelledby="clin-review-saved">
              <h3 id="clin-review-saved" ref={savedHeadingRef} tabIndex={-1} className="mg-title rec-clin__focus-target">
                {reviewOutcomeText(saved)}
              </h3>
              {saved.decision === 'override' && saved.overrideCategory && (
                <p className="rec-clin__override">
                  <RiskBadge category={saved.overrideCategory} srPrefix="Your category" />
                  {current && <span className="mg-body-s mg-muted">The screening result was {CATEGORY_LABELS[current]}.</span>}
                </p>
              )}
              <blockquote className="rec-clin__quote">{saved.rationale}</blockquote>
              <p className="mg-body-s mg-muted">
                Saved {formatDateTime(saved.createdAt)}. The athlete sees it labelled &ldquo;{saved.reviewerLabel}&rdquo;. Saving a new review replaces
                this one.
              </p>
              <div>
                <Button variant="secondary" size="sm" onClick={startEditing}>
                  Change your review
                </Button>
              </div>
            </div>
          )}

          {editing && (
            <form ref={formRef} className="rec-clin__form" onSubmit={(e) => void submit(e)} noValidate aria-labelledby="clin-review-title">
              <RadioGroup<ReviewDecision>
                label="Your view of this result"
                options={[
                  {
                    value: 'agree',
                    label: 'Agree with the result',
                    description: current ? `The category stays ${CATEGORY_LABELS[current]}.` : undefined,
                  },
                  { value: 'override', label: 'Change the category', description: 'The athlete sees your category next to the original one.' },
                ]}
                value={draft.decision ?? undefined}
                onChange={(decision) => {
                  change({ decision, ...(decision === 'agree' ? { overrideCategory: null } : {}) });
                  setErrors((e) => ({ ...e, decision: undefined, overrideCategory: undefined }));
                }}
                error={errors.decision}
                required
              />
              {draft.decision === 'override' && (
                <Select
                  label="New category"
                  placeholder="Choose a category"
                  options={overrideOptions(current).map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
                  value={draft.overrideCategory ?? ''}
                  error={errors.overrideCategory}
                  onChange={(e) => {
                    const value = e.target.value;
                    change({ overrideCategory: value === 'low' || value === 'moderate' || value === 'elevated' ? value : null });
                    setErrors((x) => ({ ...x, overrideCategory: undefined }));
                  }}
                  fieldClassName="rec-clin__select"
                />
              )}
              <label className="mg-label" htmlFor="clin-review-reason">
                Reason
              </label>
              <textarea
                id="clin-review-reason"
                className="rec-clin__textarea"
                rows={4}
                value={draft.rationale}
                onChange={(e) => {
                  change({ rationale: e.target.value });
                  if (errors.rationale) setErrors((x) => ({ ...x, rationale: undefined }));
                }}
                aria-describedby={errors.rationale ? `${rationaleHintId} ${rationaleErrorId}` : rationaleHintId}
                aria-invalid={errors.rationale ? true : undefined}
              />
              <p id={rationaleHintId} className="mg-body-s mg-muted">
                The athlete sees it with the review. Plain text, up to {REVIEW_RATIONALE_MAX} characters ({rationaleLength} used).
              </p>
              {errors.rationale && (
                <p id={rationaleErrorId} className="app-field-error">
                  {errors.rationale}
                </p>
              )}
              {failure && (
                <p className="app-field-error" role="alert">
                  {failure}
                </p>
              )}
              <div className="rec-clin__actions">
                <Button type="submit" loading={busy} loadingText="Saving review">
                  Save review
                </Button>
                {saved && (
                  <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      <LiveRegion message={announcement.text} announceKey={announcement.key} />
    </section>
  );
}
