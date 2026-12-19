/**
 * /assess/recover (owned by app-capture): unfinished sessions with Resume, Discard or Start fresh.
 * Expired or protocol-changed sessions explain why a fresh assessment is needed; sessions already recorded and
 * waiting for analysis route to processing (never recorded twice).
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Banner, Button, ConfirmDialog, ErrorState } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { getSessionStore } from '../../services/session';
import { toRecoveryItem, type RecoveryItem } from './recover/model';
import './recover/recover.css';

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: RecoveryItem[] };

export default function RecoverSessionPage() {
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [pending, setPending] = useState<{ item: RecoveryItem; mode: 'discard' | 'fresh' } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const store = getSessionStore();
      const sessions = await store.listRecoverable();
      const items = sessions.map((cp) => toRecoveryItem(cp));
      setLoad({ status: 'ready', items });
      // Expired sessions are explained once here, then retired (without their frames) so they stop appearing.
      for (const cp of sessions) {
        if (items.find((i) => i.id === cp.clientSessionId)?.state !== 'expired') continue;
        void store
          .markStatus(cp.clientSessionId, 'abandoned', { error: 'expired', session: { ...cp.session, frames: [] } })
          .catch(() => undefined);
      }
    } catch {
      setLoad({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const discard = async (item: RecoveryItem): Promise<void> => {
    setActionError(null);
    const store = getSessionStore();
    const cp = await store.get(item.id);
    if (cp) await store.markStatus(item.id, 'abandoned', { session: { ...cp.session, frames: [] }, completedRepCount: 0 });
  };

  return (
    <div className="recover">
      <header className="recover__head">
        <p className="recover__eyebrow">Assessments</p>
        <h1 className="recover__title">Unfinished sessions</h1>
        <p className="recover__lead">
          Sessions that were paused or interrupted are saved on this device for 72 hours. Completed reps are kept; a rep that was in progress
          when the session stopped is not.
        </p>
      </header>

      {actionError && (
        <Banner tone="attention" live>
          {actionError}
        </Banner>
      )}

      {load.status === 'loading' && (
        <p className="recover__status" role="status">
          Loading saved sessions…
        </p>
      )}
      {load.status === 'error' && (
        <ErrorState
          title="Saved sessions could not be read"
          body="Your browser blocked access to data stored on this device. You can still start a fresh assessment."
          onRetry={() => void refresh()}
          secondaryAction={<ButtonLink to="/assess" variant="ghost">Choose an assessment</ButtonLink>}
        />
      )}
      {load.status === 'ready' && load.items.length === 0 && (
        <div className="recover__empty">
          <h2 className="recover__h2">Nothing to resume</h2>
          <p>There are no paused or interrupted sessions on this device.</p>
          <ButtonLink to="/assess">Start an assessment</ButtonLink>
        </div>
      )}
      {load.status === 'ready' && load.items.length > 0 && (
        <ol className="recover__list">
          {load.items.map((item) => (
            <li key={item.id} className="recover__item">
              <div className="recover__info">
                <h2 className="recover__h2">{item.title}</h2>
                <p className="recover__statusline">{item.statusLabel}</p>
                <dl className="recover__meta">
                  <div>
                    <dt>Started</dt>
                    <dd>
                      {item.startedLabel} <span className="recover__age">({item.ageLabel})</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Progress</dt>
                    <dd>{item.repsLabel}</dd>
                  </div>
                </dl>
                {item.explanation && <p className="recover__explain">{item.explanation}</p>}
              </div>
              <div className="recover__actions">
                {item.resumeTo && <ButtonLink to={item.resumeTo}>{item.resumeLabel}</ButtonLink>}
                {item.processingTo && <ButtonLink to={item.processingTo}>{item.processingLabel}</ButtonLink>}
                {item.state === 'resumable' || item.state === 'failed' ? (
                  <>
                    <Button variant="secondary" onClick={() => setPending({ item, mode: 'fresh' })}>
                      Start fresh
                    </Button>
                    <Button variant="ghost" onClick={() => setPending({ item, mode: 'discard' })}>
                      Discard
                    </Button>
                  </>
                ) : item.state !== 'processing' ? (
                  <ButtonLink to={item.startFreshTo}>Start a fresh assessment</ButtonLink>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={!!pending}
        title={pending?.mode === 'fresh' ? 'Start a fresh assessment?' : 'Discard this session?'}
        description={
          pending
            ? `The saved ${pending.item.title.toLowerCase()} (${pending.item.repsLabel}) will be discarded. This cannot be undone.`
            : undefined
        }
        confirmLabel={pending?.mode === 'fresh' ? 'Discard and start fresh' : 'Discard session'}
        cancelLabel="Keep it"
        destructive
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          if (!pending) return;
          const { item, mode } = pending;
          try {
            await discard(item);
            setPending(null);
            if (mode === 'fresh') void navigate(item.startFreshTo);
            else await refresh();
          } catch {
            setPending(null);
            setActionError('The session could not be discarded. Close other MoveGuard tabs and try again.');
          }
        }}
      />
    </div>
  );
}
