import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { SlotOfferModal } from './components/SlotOfferModal';
import { CheckinPromptModal } from './components/CheckinPromptModal';
import { KineticGrid } from './components/ui/kinetic-grid';
import { TopBar, type AppRoute } from './components/TopBar';
import { WellbeingChatbot } from './components/WellbeingChatbot';
import { usePolling } from './hooks/usePolling';
import { ApiError, api, getAuthToken, setAuthToken } from './lib/api';
import { createEmptyAvailabilityGrid, type AvailabilityCell } from './lib/availability';
import { ApplicationTrackerPage } from './pages/ApplicationTrackerPage';
import { AuthPage } from './pages/AuthPage';
import { AvailabilityPage } from './pages/AvailabilityPage';
import { CheckinPage } from './pages/CheckinPage';
import { ConsentPage } from './pages/ConsentPage';
import { HomePage } from './pages/HomePage';
import { IntakePage } from './pages/IntakePage';
import { SupportPage } from './pages/SupportPage';
import { UrgentHelpPage } from './pages/UrgentHelpPage';
import { WithdrawPage } from './pages/WithdrawPage';
import { STRINGS } from './strings/en';
import type {
  ActiveOffer,
  BriefItem,
  ClarificationAnswer,
  IntelligenceResult,
  NotificationItem,
  PathwayRecommendation,
  RequestShare,
  StudentUser,
  SupportItem,
  WaitlistMeResponse,
} from './types';
import type { ManagedSlot } from './lib/api';

const BriefPage = lazy(() => import('./pages/BriefPage'));
const AdviserWorkspacePage = lazy(() => import('./pages/AdviserWorkspacePage'));

const VALID_ROUTES: AppRoute[] = [
  '/',
  '/adviser',
  '/intake',
  '/consent',
  '/track',
  '/availability',
  '/checkin',
  '/support',
  '/brief',
  '/withdraw',
  '/urgent',
];

function parseRoute(pathname: string): AppRoute {
  return (VALID_ROUTES.includes(pathname as AppRoute) ? pathname : '/') as AppRoute;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseRoute(window.location.pathname) : '/',
  );
  const [user, setUser] = useState<StudentUser | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(() => Boolean(getAuthToken()));
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [waitlist, setWaitlist] = useState<WaitlistMeResponse | null>(null);
  const [studentStateError, setStudentStateError] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityCell[]>(() =>
    createEmptyAvailabilityGrid(),
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activeOffer, setActiveOffer] = useState<ActiveOffer | null>(null);
  const [checkinPromptForUserId, setCheckinPromptForUserId] = useState<string | null>(null);
  const [isCheckinPromptOpen, setIsCheckinPromptOpen] = useState(false);
  const [supportItems, setSupportItems] = useState<SupportItem[]>([]);
  const [brief, setBrief] = useState<BriefItem | null>(null);
  const [draftRequest, setDraftRequest] = useState<{
    requestId: string;
    shares: RequestShare[];
    intelligence?: IntelligenceResult;
    pathwayRecommendation?: PathwayRecommendation;
    availableSlots?: ManagedSlot[];
    selectedPathway?: 'ai_support' | 'human_adviser' | null;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offerErrorMsg, setOfferErrorMsg] = useState<string | null>(null);
  const [showIntelligencePopup, setShowIntelligencePopup] = useState(false);
  const [urgentIntelligence, setUrgentIntelligence] = useState<IntelligenceResult | null>(null);

  const isAdviser = user?.role === 'adviser';
  const isPublicRoute =
    route === '/' ||
    route === '/support' ||
    route === '/urgent';

  const navigate = useCallback((next: AppRoute) => {
    setErrorMsg(null);
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      setErrorMsg(null);
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (window.location.pathname !== route) {
      window.history.replaceState({}, '', route);
    }
  }, [route]);

  useEffect(() => {
    if (!getAuthToken()) {
      setIsRestoringSession(false);
      return;
    }

    let active = true;
    setIsRestoringSession(true);
    setSessionRestoreError(null);
    api
      .getMe()
      .then((currentUser) => {
        if (active) setUser(currentUser);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
          setAuthToken(null);
          setErrorMsg(STRINGS.session.expired);
          return;
        }
        setSessionRestoreError(STRINGS.session.restoreUnavailable);
      })
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });

    return () => {
      active = false;
    };
  }, [restoreAttempt]);

  useEffect(() => {
    if (isRestoringSession || user || isPublicRoute) return;
    setRoute('/');
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  }, [isPublicRoute, isRestoringSession, user]);

  const refreshStudentState = useCallback(async () => {
    if (!user || user.role === 'adviser') return;
    try {
      const [wl, avail, notifs, offerRes, briefRes] = await Promise.all([
        api.getWaitlistMe(),
        api.getAvailability(),
        api.getNotifications(),
        api.getActiveOffer(),
        api.getCurrentBrief(),
      ]);
      setWaitlist(wl);
      setAvailability(avail.blocks);
      setNotifications(notifs.notifications);
      setActiveOffer(offerRes.offer);
      setBrief(briefRes.brief);
      setStudentStateError(false);
    } catch {
      setStudentStateError(true);
    }
  }, [user]);

  useEffect(() => {
    if (route === '/support' && supportItems.length === 0) {
      api
        .getSupportItems()
        .then((res) => setSupportItems(res.items))
        .catch(() => {});
    }
  }, [route, supportItems.length]);

  useEffect(() => {
    if (!user || user.role === 'adviser') return;
    let active = true;
    Promise.all([
      api.getWaitlistMe(),
      api.getAvailability(),
      api.getNotifications(),
      api.getActiveOffer(),
      api.getCurrentBrief(),
    ])
      .then(([wl, avail, notifs, offerRes, briefRes]) => {
        if (!active) return;
        setWaitlist(wl);
        setAvailability(avail.blocks);
        setNotifications(notifs.notifications);
        setActiveOffer(offerRes.offer);
        setBrief(briefRes.brief);
        setStudentStateError(false);
      })
      .catch(() => {
        if (active) setStudentStateError(true);
      });
    return () => {
      active = false;
    };
  }, [user]);

  // 10s polling paused when browser tab is hidden (students only; AdviserWorkspacePage runs its own queue poll)
  usePolling(refreshStudentState, {
    enabled: Boolean(user) && !isAdviser && route !== '/urgent',
    intervalMs: 10_000,
    pauseWhenHidden: true,
  });

  useEffect(() => {
    if (
      !user ||
      user.role === 'adviser' ||
      activeOffer ||
      !waitlist?.entry ||
      !['waiting', 'offered'].includes(waitlist.entry.status) ||
      checkinPromptForUserId === user.id
    ) {
      return;
    }

    setCheckinPromptForUserId(user.id);
    setIsCheckinPromptOpen(true);
  }, [activeOffer, checkinPromptForUserId, user, waitlist]);

  const handleLogin = async (studentRef: string) => {
    setErrorMsg(null);
    try {
      const res = await api.mockLogin(studentRef);
      setUser(res.user);
      const sup = await api.getSupportItems();
      setSupportItems(sup.items);
      navigate(res.user.role === 'adviser' ? '/adviser' : '/');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setCheckinPromptForUserId(null);
    setIsCheckinPromptOpen(false);
    setWaitlist(null);
    setStudentStateError(false);
    setAvailability(createEmptyAvailabilityGrid());
    setNotifications([]);
    setActiveOffer(null);
    setSupportItems([]);
    setBrief(null);
    setDraftRequest(null);
    setSessionRestoreError(null);
    setShowIntelligencePopup(false);
    setUrgentIntelligence(null);
    navigate('/');
  };

  const handleSubmitIntake = async (
    rawText: string,
    availabilityBlocks?: AvailabilityCell[],
    schedulingNote?: string,
    clarificationSessionId?: string,
    clarificationAnswers?: ClarificationAnswer[],
    clientSubmissionId?: string,
  ) => {
    setErrorMsg(null);
    try {
      const res = await api.createRequest(
        rawText,
        availabilityBlocks,
        schedulingNote,
        clarificationSessionId,
        clarificationAnswers,
        clientSubmissionId,
      );
      if (res.safety_triggered) {
        setUrgentIntelligence(res.intelligence ?? null);
        navigate('/urgent');
        return;
      }
      setUrgentIntelligence(null);
      setDraftRequest({
        requestId: res.request_id,
        shares: res.shares ?? [],
        intelligence: res.intelligence,
        pathwayRecommendation: res.pathway_recommendation,
        availableSlots: res.available_slots ?? [],
        selectedPathway: null,
      });
      setShowIntelligencePopup(Boolean(res.intelligence));
      await refreshStudentState();
      navigate('/consent');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    }
  };

  const handleApproveDecisions = async (
    requestId: string,
    decisions: Array<{ share_id: string; decision: 'approve' | 'withhold'; edited_text?: string }>,
  ) => {
    setErrorMsg(null);
    try {
      const res = await api.approveRequest(requestId, decisions);
      if (res.safety_triggered) {
        navigate('/urgent');
        return;
      }
      setDraftRequest((current) => ({
        requestId: res.request_id,
        shares: res.shares ?? [],
        intelligence:
          current?.requestId === res.request_id ? current.intelligence : undefined,
      }));
      await refreshStudentState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    }
  };

  const handleDiscardRequest = async (requestId: string) => {
    setErrorMsg(null);
    try {
      await api.deleteRequest(requestId);
      setDraftRequest(null);
      setShowIntelligencePopup(false);
      await refreshStudentState();
      navigate('/');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    }
  };

  const handleSaveAvailability = async (blocks: AvailabilityCell[]) => {
    setErrorMsg(null);
    try {
      const res = await api.updateAvailability(blocks);
      setAvailability(res.blocks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
    }
  };

  const handleSubmitCheckin = async (mood: 'same' | 'better' | 'worse', noteText: string) => {
    setErrorMsg(null);
    try {
      const res = await api.submitCheckin(mood, noteText);
      if (res.safety_triggered) {
        navigate('/urgent');
        return res;
      }
      await refreshStudentState();
      return res;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : STRINGS.errors.generic);
      return { safety_triggered: false };
    }
  };

  const handleAcceptOffer = async (offerId: string) => {
    setOfferErrorMsg(null);
    try {
      await api.acceptOffer(offerId);
      setActiveOffer(null);
      await refreshStudentState();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setOfferErrorMsg(STRINGS.offerModal.expiredNotice);
        await refreshStudentState();
      } else {
        setOfferErrorMsg(STRINGS.errors.generic);
      }
    }
  };

  const handleDeclineOffer = async (offerId: string) => {
    setOfferErrorMsg(null);
    try {
      await api.declineOffer(offerId);
      setActiveOffer(null);
      await refreshStudentState();
    } catch {
      setOfferErrorMsg(STRINGS.errors.generic);
    }
  };

  return (
    <div className="app-hover-ui relative isolate flex min-h-dvh flex-col bg-[#f8f9f8] text-[#132620]">
      <KineticGrid className="blur-[1px] opacity-70" />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#1a6354] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {STRINGS.brand.skipToContent}
      </a>

      {!isRestoringSession && !sessionRestoreError && (
        <TopBar
          currentRoute={route}
          isAuthenticated={Boolean(user)}
          userRole={user?.role}
          onNavigate={navigate}
          onSignOut={handleSignOut}
        />
      )}

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-4 sm:px-6 sm:py-4"
      >
        {isRestoringSession ? (
          <p role="status" className="m-auto text-sm text-[#52655e]">
            {STRINGS.session.restoring}
          </p>
        ) : sessionRestoreError ? (
          <section
            role="alert"
            className="m-auto w-full max-w-lg rounded-xl border border-[#e1e6e3] bg-white p-6 text-center"
          >
            <h1 className="text-xl font-bold text-[#132620]">
              {STRINGS.session.restoreFailedHeading}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#52655e]">
              {sessionRestoreError}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setRestoreAttempt((attempt) => attempt + 1)}
                className="min-h-[44px] rounded-lg bg-[#1a6354] px-4 py-2 text-sm font-semibold text-white hover:bg-[#144f43]"
              >
                {STRINGS.session.retry}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[44px] rounded-lg border border-[#e1e6e3] bg-white px-4 py-2 text-sm font-semibold text-[#132620] hover:bg-[#f3f5f4]"
              >
                {STRINGS.brand.signOut}
              </button>
            </div>
          </section>
        ) : route === '/urgent' ? (
          <UrgentHelpPage
            intelligence={urgentIntelligence}
            onReturn={() => {
              setUrgentIntelligence(null);
              navigate(isAdviser ? '/adviser' : '/');
            }}
          />
        ) : route === '/support' ? (
          <SupportPage items={supportItems} />
        ) : !user ? (
          <AuthPage
            onLogin={handleLogin}
            errorMsg={errorMsg}
          />
        ) : isAdviser ? (
          <Suspense fallback={<p className="text-sm text-[#52655e]">{STRINGS.common.loading}</p>}>
            <AdviserWorkspacePage user={user} />
          </Suspense>
        ) : route === '/intake' ? (
          <IntakePage
            initialRawText={
              user.mock_auth && user.student_ref === 'STU-AISHA'
                ? STRINGS.demoFlow.sampleComplaint
                : ''
            }
            isDemoScenario={user.mock_auth === true && user.student_ref === 'STU-AISHA'}
            initialAvailability={availability}
            onSubmitIntake={handleSubmitIntake}
            onSafetyTriggered={(intel) => {
              setUrgentIntelligence(intel ?? null);
              navigate('/urgent');
            }}
            errorMsg={errorMsg}
          />
        ) : route === '/consent' && draftRequest ? (
          <ConsentPage
            key={`${draftRequest.requestId}:${draftRequest.shares.map((s) => `${s.status}:${s.clarification_note ?? ''}`).join(',')}`}
            requestId={draftRequest.requestId}
            shares={draftRequest.shares}
            intelligence={draftRequest.intelligence}
            pathwayRecommendation={draftRequest.pathwayRecommendation}
            availableSlots={draftRequest.availableSlots}
            selectedPathway={draftRequest.selectedPathway}
            onSelectPathway={async (pathway) => {
              const res = await api.selectRequestPathway(draftRequest.requestId, pathway);
              setDraftRequest((curr) =>
                curr
                  ? {
                      ...curr,
                      selectedPathway: res.selected_pathway,
                      availableSlots: res.available_slots,
                    }
                  : null,
              );
            }}
            onSafetyTriggered={() => navigate('/urgent')}
            onRefreshStudentState={refreshStudentState}
            showIntelligencePopup={showIntelligencePopup}
            onCloseIntelligencePopup={() => setShowIntelligencePopup(false)}
            onOpenIntelligencePopup={() => setShowIntelligencePopup(true)}
            onApproveDecisions={handleApproveDecisions}
            onDiscardRequest={handleDiscardRequest}
            onBackHome={() => navigate('/')}
            errorMsg={errorMsg}
          />
        ) : route === '/availability' ? (
          <AvailabilityPage
            key={availability.map((a) => (a.available ? '1' : '0')).join('')}
            initialBlocks={availability}
            onSave={handleSaveAvailability}
            errorMsg={errorMsg}
          />
        ) : route === '/track' ? (
          <ApplicationTrackerPage
            waitlist={waitlist}
            activeOffer={activeOffer}
            availabilityBlocks={availability}
            isLoading={waitlist === null && !studentStateError}
            hasLoadError={studentStateError}
            onRefresh={() => void refreshStudentState()}
            onNavigate={navigate}
            onOpenConsent={(requestId) => {
              const found = waitlist?.requests.find((request) => request.id === requestId);
              if (found) {
                setDraftRequest({ requestId: found.id, shares: found.shares });
                navigate('/consent');
              }
            }}
          />
        ) : route === '/checkin' ? (
          <CheckinPage onSubmitCheckin={handleSubmitCheckin} errorMsg={errorMsg} />
        ) : route === '/brief' ? (
          <Suspense fallback={<p className="text-sm text-[#455a53]">{STRINGS.common.loading}</p>}>
            <BriefPage
              key={brief ? `${brief.id}:${brief.status}` : 'empty'}
              brief={brief}
              onSaveDraft={async (id, txt) => {
                const res = await api.updateBrief(id, txt);
                if (res.safety_triggered) {
                  navigate('/urgent');
                  return;
                }
                if (res.brief) setBrief(res.brief);
              }}
              onApprove={async (id) => {
                const res = await api.approveBrief(id);
                if (res.safety_triggered) {
                  navigate('/urgent');
                  return;
                }
                if (res.brief) setBrief(res.brief);
                await refreshStudentState();
              }}
              onWithhold={async (id) => {
                const res = await api.withholdBrief(id);
                setBrief(res.brief);
                await refreshStudentState();
              }}
              errorMsg={errorMsg}
            />
          </Suspense>
        ) : route === '/withdraw' ? (
          <WithdrawPage
            onConfirmWithdraw={async (reason) => {
              await api.withdrawWaitlist(reason);
              await refreshStudentState();
            }}
            onCancel={() => navigate('/')}
            errorMsg={errorMsg}
          />
        ) : (
          <HomePage
            user={user}
            waitlist={waitlist}
            notifications={notifications}
            onNavigate={navigate}
            onOpenConsent={(requestId) => {
              const found = waitlist?.requests.find((r) => r.id === requestId);
              if (found) {
                setDraftRequest({ requestId: found.id, shares: found.shares });
                navigate('/consent');
              }
            }}
            onMarkRead={async (nid) => {
              await api.markNotificationRead(nid);
              await refreshStudentState();
            }}
            onSignOut={handleSignOut}
          />
        )}
      </main>

      <WellbeingChatbot key={user?.id ?? 'anonymous'} onNavigate={navigate} />

      {user && !isAdviser && activeOffer && route !== '/urgent' && (
        <SlotOfferModal
          key={activeOffer.id}
          offer={activeOffer}
          onAccept={handleAcceptOffer}
          onDecline={handleDeclineOffer}
          errorMsg={offerErrorMsg}
        />
      )}
      {user &&
        !isAdviser &&
        isCheckinPromptOpen &&
        !activeOffer &&
        waitlist?.entry &&
        ['waiting', 'offered'].includes(waitlist.entry.status) &&
        route !== '/urgent' && (
          <CheckinPromptModal
            isDue={
              Boolean(waitlist.entry.next_checkin_due_at) &&
              Date.parse(waitlist.entry.next_checkin_due_at ?? '') <= Date.now()
            }
            onCheckin={() => {
              setIsCheckinPromptOpen(false);
              navigate('/checkin');
            }}
            onDismiss={() => setIsCheckinPromptOpen(false)}
          />
        )}
    </div>
  );
}
