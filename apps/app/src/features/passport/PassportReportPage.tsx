import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { PassportReport } from '@moveguard/core';
import { Button, ChevronLeftIcon, DownloadIcon, ErrorState } from '@moveguard/ui';
import { useRepository } from '../../services/data';
import { downloadBlob } from '../../services/data/download';
import { userMessage } from '../../services/data/userMessage';
import {
  applyIncludeFlags,
  defaultReportRequest,
  isRequestReady,
  loadReportRequest,
  reportBlob,
  reportFileName,
  sanitizeReportRequest,
} from './passportOptions';
import { ReportView } from './ReportView';
import '../dashboard/records.css';
import './passport.css';

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; report: PassportReport };

interface ReportRouteState {
  reportRequest?: unknown;
  print?: unknown;
}

export default function PassportReportPage() {
  const repo = useRepository();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = (location.state ?? {}) as ReportRouteState;
  const request = useMemo(() => {
    const fromRoute = sanitizeReportRequest(routeState.reportRequest);
    const req = fromRoute ?? loadReportRequest() ?? defaultReportRequest();
    return isRequestReady(req) ? req : defaultReportRequest();
    // The route state is read once per navigation.
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const requestKey = JSON.stringify(request);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const printRequested = useRef(routeState.print === true);

  useEffect(() => {
    let active = true;
    const req = JSON.parse(requestKey) as typeof request;
    repo
      .buildOwnReport(req)
      .then((report) => active && setState({ kind: 'ready', report: applyIncludeFlags(report, req.include) }))
      .catch(
        (err) =>
          active &&
          setState({
            kind: 'error',
            message: userMessage(err, repo.mode === 'local' ? 'The report could not be built on this device.' : 'The report could not be built.'),
          }),
      );
    return () => {
      active = false;
    };
  }, [repo, requestKey, attempt]);

  // "Print or save as PDF" from the passport page: open the print dialog once the report is on screen,
  // then drop the flag so a reload does not print again.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.kind !== 'ready' || !printRequested.current) return;
    printRequested.current = false;
    navigate(location.pathname, { replace: true, state: { reportRequest: request } });
    window.setTimeout(() => {
      if (mounted.current) window.print();
    }, 150);
  }, [state.kind, navigate, location.pathname, request]);

  return (
    <div className="rec-report-page">
      <div className="rec-report-page__bar mg-no-print">
        <Link className="rec-link rec-report-page__back" to="/passport">
          <ChevronLeftIcon size={18} />
          Back to passport
        </Link>
        {state.kind === 'ready' && (
          <div className="rec-report-page__actions">
            <Button onClick={() => window.print()}>Print or save as PDF</Button>
            <Button variant="secondary" iconStart={<DownloadIcon size={18} />} onClick={() => downloadBlob(reportBlob(state.report), reportFileName())}>
              Download data (JSON)
            </Button>
          </div>
        )}
      </div>
      {state.kind === 'loading' && (
        <div className="rec-loading" role="status">
          <span className="mg-visually-hidden">Building your report</span>
          <span className="rec-loading__bar" />
          <span className="rec-loading__bar" />
        </div>
      )}
      {state.kind === 'error' && (
        <>
          <h1 className="mg-display-m">Movement Risk Passport</h1>
          <ErrorState
            title="The report could not be built"
            body={<p>{state.message}</p>}
            onRetry={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          />
        </>
      )}
      {state.kind === 'ready' && <ReportView report={state.report} />}
      {state.kind === 'ready' && (
        <p className="mg-body-s mg-muted mg-no-print rec-report-page__tip">
          To save a PDF, choose Print or save as PDF and then select "Save as PDF" as the printer.
        </p>
      )}
    </div>
  );
}
