import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { AuthView, type AuthMode } from "./components/AuthView";
import { Header, type AppView } from "./components/Header";
import { CourseArchitectHero } from "./components/CourseArchitectHero";
import { CourseLibraryView } from "./components/CourseLibraryView";
import { CourseWorkspace } from "./components/CourseWorkspace";
import { DashboardView } from "./components/DashboardView";
import { ExamPrepSection } from "./components/ExamPrepSection";
import {
  registerSessionRefreshHandler,
  setInMemoryAccessToken,
  supabase,
} from "./lib/supabase";
import type {
  AuthUser,
  Course,
  CourseDepth,
  CourseLevel,
  ExamTrack,
} from "./types/course";
import {
  type AuthSessionResponse,
  deleteAccountDataAndSignOut,
  exchangeOAuthSession,
  exportAccountData,
  generateCourseSyllabus,
  logoutAccount,
  refreshSessionFromCookie,
  warmCsrfToken,
} from "./utils/api";
import {
  clearScopedCourses,
  loadCourses,
  saveCourses,
} from "./utils/storage";
import {
  deleteCourseFromSupabase,
  fetchCoursesFromSupabase,
  mergeCourseRecords,
  syncAllCoursesQuizScoresToSupabase,
  syncUserProfileToSupabase,
  upsertAllQuizScoresToSupabase,
  upsertCourseToSupabase,
  upsertQuizScoreToSupabase,
} from "./utils/supabaseCourses";

export default function App() {
  const [courseStore, setCourseStore] = useState<{
    scope: string;
    items: Course[];
  }>(() => ({
    scope: "guest",
    items: loadCourses("guest"),
  }));
  const courses = courseStore.items;
  const activeScopeRef = useRef(courseStore.scope);
  activeScopeRef.current = courseStore.scope;
  const syncTimersRef = useRef<Map<string, { timerId: number; course: Course }>>(
    new Map()
  );
  const inSessionCreatedIdsRef = useRef<Set<string>>(new Set());
  const [loadedCloudUserId, setLoadedCloudUserId] = useState<string | null>(null);
  const syncedQuizBackfillUserRef = useRef<string | null>(null);

  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState<boolean>(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountActionError, setAccountActionError] = useState<string | null>(null);
  const [accountActionNotice, setAccountActionNotice] = useState<string | null>(null);
  const [isExportingData, setIsExportingData] = useState(false);
  const [isSyncingQuizzes, setIsSyncingQuizzes] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [authMode, setAuthMode] = useState<AuthMode>("signup");
  const [view, setView] = useState<AppView>("auth");

  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const topicInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    saveCourses(courseStore.items, courseStore.scope);
  }, [courseStore]);

  const clearPendingSyncTimers = useCallback(() => {
    syncTimersRef.current.forEach(({ timerId }) => window.clearTimeout(timerId));
    syncTimersRef.current.clear();
  }, []);

  const flushPendingCloudSyncs = useCallback(async () => {
    const scope = activeScopeRef.current;
    if (!scope || scope === "guest" || syncTimersRef.current.size === 0) {
      clearPendingSyncTimers();
      return;
    }
    const pending = Array.from(syncTimersRef.current.values());
    clearPendingSyncTimers();
    await Promise.allSettled(
      pending.map(({ course }) => upsertCourseToSupabase(scope, course))
    );
  }, [clearPendingSyncTimers]);

  const flushCourseSyncImmediately = useCallback(
    (userId: string, course: Course, quizLessonId?: string) => {
      if (!userId || userId === "guest") return;
      const existing = syncTimersRef.current.get(course.id);
      if (existing !== undefined) {
        window.clearTimeout(existing.timerId);
        syncTimersRef.current.delete(course.id);
      }
      void upsertCourseToSupabase(userId, course);
      if (quizLessonId && course.quizScores[quizLessonId]) {
        void upsertQuizScoreToSupabase(
          userId,
          course,
          quizLessonId,
          course.quizScores[quizLessonId]
        );
      } else if (course.finalExamResult) {
        void upsertAllQuizScoresToSupabase(userId, course);
      }
    },
    []
  );

  const scheduleCloudCourseSync = useCallback(
    (userId: string, course: Course) => {
      if (!userId || userId === "guest") return;
      const existing = syncTimersRef.current.get(course.id);
      if (existing !== undefined) {
        window.clearTimeout(existing.timerId);
      }
      const timerId = window.setTimeout(() => {
        syncTimersRef.current.delete(course.id);
        if (activeScopeRef.current === userId) {
          void upsertCourseToSupabase(userId, course);
        }
      }, 450);
      syncTimersRef.current.set(course.id, { timerId, course });
    },
    []
  );

  const applyAuthenticatedUser = useCallback(
    (user: AuthUser) => {
      setAuthUser(user);
      if (activeScopeRef.current !== user.id) {
        activeScopeRef.current = user.id;
        clearPendingSyncTimers();
        inSessionCreatedIdsRef.current.clear();
        setCourseStore({
          scope: user.id,
          items: loadCourses(user.id),
        });
        setActiveCourseId(null);
        setSelectedLessonId(null);

        void syncUserProfileToSupabase(user);
        void fetchCoursesFromSupabase(user.id).then((cloudCourses) => {
          if (activeScopeRef.current !== user.id) return;
          setCourseStore((prev) => {
            if (prev.scope !== user.id) return prev;
            const prevById = new Map(prev.items.map((c) => [c.id, c] as const));
            const mergedCloud = cloudCourses.map((cloudCourse) => {
              const prevMatch = prevById.get(cloudCourse.id);
              return prevMatch
                ? mergeCourseRecords(cloudCourse, prevMatch).merged
                : cloudCourse;
            });
            const cloudIds = new Set(mergedCloud.map((c) => c.id));
            const createdDuringFetch = prev.items.filter(
              (c) => !cloudIds.has(c.id) && inSessionCreatedIdsRef.current.has(c.id)
            );
            return {
              scope: user.id,
              items: [...createdDuringFetch, ...mergedCloud],
            };
          });
          setLoadedCloudUserId(user.id);
        });
      }
    },
    [clearPendingSyncTimers]
  );

  const applySession = useCallback(
    (session: AuthSessionResponse) => {
      setInMemoryAccessToken(session.accessToken);
      setSessionExpiresAt(session.expiresAt);
      applyAuthenticatedUser(session.user);
    },
    [applyAuthenticatedUser]
  );

  const clearClientSession = useCallback(() => {
    clearPendingSyncTimers();
    inSessionCreatedIdsRef.current.clear();
    setInMemoryAccessToken(null);
    setSessionExpiresAt(null);
    activeScopeRef.current = "guest";
    syncedQuizBackfillUserRef.current = null;
    setLoadedCloudUserId(null);
    setAuthUser(null);
    setShowWelcomeBanner(false);
    setShowAccountModal(false);
    setAccountActionError(null);
    setAccountActionNotice(null);
    setShowDeleteConfirm(false);
    setCourseStore({
      scope: "guest",
      items: loadCourses("guest"),
    });
    setActiveCourseId(null);
    setSelectedLessonId(null);
  }, [clearPendingSyncTimers]);

  // Hydrate session from HttpOnly refresh cookie or handle OAuth/recovery redirects on startup.
  useEffect(() => {
    let mounted = true;
    warmCsrfToken();
    const rawHash = window.location.hash || "";
    const rawSearch = window.location.search || "";
    const hasRecoveryParams =
      rawHash.includes("type=recovery") || rawSearch.includes("type=recovery");
    const hasOAuthOrRecoveryParams =
      hasRecoveryParams ||
      rawHash.includes("access_token=") ||
      rawSearch.includes("code=");

    const stripUrlTokens = () => {
      if (window.location.hash || window.location.search.includes("code=")) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    let oauthExchangeStarted = false;
    const completeOAuthSession = async (
      accessToken: string,
      refreshToken: string,
      expiresAt?: number
    ) => {
      if (oauthExchangeStarted) return;
      oauthExchangeStarted = true;
      const exchanged = await exchangeOAuthSession({
        accessToken,
        refreshToken,
        expiresAt,
      });
      if (!mounted) return;
      stripUrlTokens();
      if (window.opener && window.opener !== window) {
        try {
          window.opener.postMessage(
            { type: "SUPABASE_OAUTH_COMPLETE", session: exchanged },
            window.location.origin
          );
          window.close();
          return;
        } catch {
          // Fall through to apply session in current window if postMessage is blocked
        }
      }
      applySession(exchanged);
      setShowWelcomeBanner(true);
      setView((prev) => (prev === "auth" ? "home" : prev));
    };

    let listenerSub: { unsubscribe: () => void } | null = null;
    const sessionCheckSafetyTimer = window.setTimeout(() => {
      if (mounted) {
        setIsCheckingSession(false);
      }
    }, 3_500);

    if (supabase && hasOAuthOrRecoveryParams) {
      const { data: listener } = supabase.auth.onAuthStateChange(
        (event, session) => {
          if (!mounted) return;
          if (event === "PASSWORD_RECOVERY") {
            stripUrlTokens();
            setAuthMode("recovery");
            setView("auth");
            setIsCheckingSession(false);
            return;
          }
          if (
            event === "SIGNED_IN" &&
            !hasRecoveryParams &&
            session?.access_token &&
            session?.refresh_token
          ) {
            void completeOAuthSession(
              session.access_token,
              session.refresh_token,
              session.expires_at ? session.expires_at * 1000 : undefined
            );
          }
        }
      );
      listenerSub = listener.subscription;

      void supabase.auth
        .getSession()
        .then(async ({ data }) => {
          if (!mounted) return;
          if (hasRecoveryParams) {
            stripUrlTokens();
            setAuthMode("recovery");
            setView("auth");
            return;
          }
          if (data.session?.access_token && data.session?.refresh_token) {
            await completeOAuthSession(
              data.session.access_token,
              data.session.refresh_token,
              data.session.expires_at ? data.session.expires_at * 1000 : undefined
            );
          }
        })
        .catch(() => {
          stripUrlTokens();
        })
        .finally(() => {
          window.clearTimeout(sessionCheckSafetyTimer);
          if (mounted) {
            setIsCheckingSession(false);
          }
        });
    } else {
      void refreshSessionFromCookie(3_500)
        .then((res) => {
          if (!mounted) return;
          if (res.authenticated) {
            applySession({
              accessToken: res.accessToken,
              expiresAt: res.expiresAt,
              user: res.user,
            });
            setView((prev) => (prev === "auth" ? "home" : prev));
          }
        })
        .catch(() => {
          // Stay in guest/auth entry view if refresh fails
        })
        .finally(() => {
          window.clearTimeout(sessionCheckSafetyTimer);
          if (mounted) {
            setIsCheckingSession(false);
          }
        });
    }

    return () => {
      mounted = false;
      window.clearTimeout(sessionCheckSafetyTimer);
      listenerSub?.unsubscribe();
    };
  }, [applySession]);

  // Silently refresh short-lived in-memory access token before expiration.
  useEffect(() => {
    if (!authUser || !sessionExpiresAt) return;
    const msUntilRefresh = Math.min(
      24 * 60 * 60 * 1000,
      Math.max(15_000, sessionExpiresAt - Date.now() - 90_000)
    );
    const timer = window.setTimeout(() => {
      void refreshSessionFromCookie()
        .then((res) => {
          if (res.authenticated) {
            setInMemoryAccessToken(res.accessToken);
            setSessionExpiresAt(res.expiresAt);
            setAuthUser(res.user);
          } else {
            clearClientSession();
            setAuthMode("login");
            setView("auth");
          }
        })
        .catch(() => {
          // Transient error; next protected action can still trigger refresh or re-auth
        });
    }, msUntilRefresh);

    return () => window.clearTimeout(timer);
  }, [authUser, sessionExpiresAt, clearClientSession]);

  useEffect(() => {
    registerSessionRefreshHandler(async () => {
      try {
        const res = await refreshSessionFromCookie();
        if (!res.authenticated) return false;
        setInMemoryAccessToken(res.accessToken);
        setSessionExpiresAt(res.expiresAt);
        setAuthUser(res.user);
        return true;
      } catch {
        return false;
      }
    });

    const handleVisibilityOrPageHide = () => {
      if (
        document.visibilityState === "hidden" ||
        syncTimersRef.current.size > 0
      ) {
        void flushPendingCloudSyncs();
      }
    };
    window.addEventListener("pagehide", handleVisibilityOrPageHide);
    document.addEventListener("visibilitychange", handleVisibilityOrPageHide);

    return () => {
      registerSessionRefreshHandler(null);
      window.removeEventListener("pagehide", handleVisibilityOrPageHide);
      document.removeEventListener("visibilitychange", handleVisibilityOrPageHide);
      clearPendingSyncTimers();
    };
  }, [clearPendingSyncTimers, flushPendingCloudSyncs]);

  // Backfill all saved lesson, module, and final exam scores into Supabase quiz_scores once cloud courses load.
  useEffect(() => {
    if (
      !authUser ||
      loadedCloudUserId !== authUser.id ||
      courseStore.scope !== authUser.id ||
      syncedQuizBackfillUserRef.current === authUser.id
    ) {
      return;
    }
    syncedQuizBackfillUserRef.current = authUser.id;
    if (courseStore.items.length > 0) {
      void syncAllCoursesQuizScoresToSupabase(authUser.id, courseStore.items);
    }
  }, [authUser, loadedCloudUserId, courseStore.scope, courseStore.items]);

  const activeCourse =
    courses.find((c) => c.id === activeCourseId) ?? null;

  const handleNavigate = (targetView: AppView, anchorId?: string) => {
    setView(targetView);
    if (anchorId) {
      setTimeout(() => {
        const el = document.getElementById(anchorId);
        el?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleOpenAuth = (mode: "signup" | "login") => {
    setAuthMode(mode);
    setView("auth");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleAuthSuccess = (session: AuthSessionResponse) => {
    applySession(session);
    setShowWelcomeBanner(true);
    setView("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleLogout = async (allDevices = false) => {
    try {
      await flushPendingCloudSyncs();
    } catch {
      // Proceed with logout even if final sync flush fails
    }
    clearClientSession();
    setAuthMode("login");
    setView("auth");
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      await logoutAccount({ allDevices });
    } catch {
      // Client state is already cleared even if network call fails
    }
  };

  const handleExportMyData = async () => {
    if (!authUser || isExportingData) return;
    setAccountActionError(null);
    setAccountActionNotice(null);
    setIsExportingData(true);
    try {
      const serverData = await exportAccountData(authUser);
      const bundle = {
        ...serverData,
        courses,
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "aprendiendo-ai-my-data.json";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setAccountActionNotice(
        "Your account and course data archive has been downloaded."
      );
    } catch (err) {
      setAccountActionError(
        err instanceof Error ? err.message : "Could not export your data."
      );
    } finally {
      setIsExportingData(false);
    }
  };

  const handleSyncQuizScoresNow = async () => {
    if (!authUser || isSyncingQuizzes) return;
    setAccountActionError(null);
    setAccountActionNotice(null);
    setIsSyncingQuizzes(true);
    try {
      const result = await syncAllCoursesQuizScoresToSupabase(authUser.id, courses);
      if (result.errorMessage) {
        setAccountActionError(result.errorMessage);
      } else {
        setAccountActionNotice(
          result.syncedRows > 0
            ? `Synced ${result.syncedRows} quiz score${result.syncedRows === 1 ? "" : "s"} to Supabase.`
            : "All courses are up to date; no completed quiz scores found yet."
        );
      }
    } finally {
      setIsSyncingQuizzes(false);
    }
  };

  const handleDeleteAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || isDeletingAccount) return;
    setAccountActionError(null);
    setIsDeletingAccount(true);
    const userIdToClear = authUser.id;
    try {
      clearPendingSyncTimers();
      await deleteAccountDataAndSignOut(userIdToClear);
      clearScopedCourses(userIdToClear);
      clearClientSession();
      setAuthMode("signup");
      setView("auth");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setAccountActionError(
        err instanceof Error ? err.message : "Could not clear your account data."
      );
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleStartNewCourse = () => {
    setView("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      topicInputRef.current?.focus();
    }, 120);
  };

  const handleGenerateCourse = async (params: {
    topic: string;
    level: CourseLevel;
    depth: CourseDepth;
    goal?: string;
    examTrack?: ExamTrack;
    examTimeline?: string;
    dailyHours?: string;
    explanationStyle?: string;
  }) => {
    setIsGenerating(true);
    setGenError(null);
    try {
      const created = await generateCourseSyllabus(params);
      const scopeAtGenerate = activeScopeRef.current;
      inSessionCreatedIdsRef.current.add(created.id);
      setCourseStore((prev) => ({
        ...prev,
        items: [created, ...prev.items],
      }));
      if (scopeAtGenerate !== "guest") {
        void upsertCourseToSupabase(scopeAtGenerate, created);
      }
      setActiveCourseId(created.id);
      setSelectedLessonId(null);
      setView("workspace");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : "Unable to generate course syllabus. Please try again."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCreateAdvancedCourse = async (
    concludedCourse: Course,
    weakAreas: string[]
  ) => {
    const rawTopic = concludedCourse.topic.trim();
    const baseTopic =
      rawTopic.length > 180 ? concludedCourse.title.trim() : rawTopic;
    const advancedTopic = /^advanced\b/i.test(baseTopic)
      ? `${baseTopic} — Mastery & Specialization`
      : `Advanced ${baseTopic}`;
    const weakSummary = weakAreas
      .slice(0, 3)
      .map((w) => w.replace(/\.$/, ""))
      .join("; ");
    const coveredModules = concludedCourse.modules
      .map((m) => m.title)
      .slice(0, 4)
      .join(", ");
    const continuationGoal = [
      `Advanced continuation building directly on "${concludedCourse.title}" (${concludedCourse.level}).`,
      coveredModules
        ? `Go beyond ${coveredModules} into deeper theory, complex applications, and mastery.`
        : `Go into deeper theory, complex applications, and advanced mastery.`,
      weakSummary ? `Reinforce and strengthen: ${weakSummary}.` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 490);

    const created = await generateCourseSyllabus({
      topic: advancedTopic.slice(0, 6000),
      level: "Advanced",
      depth:
        concludedCourse.depth === "Deep Mastery" ? "Deep Mastery" : "Comprehensive",
      goal: continuationGoal,
      examTrack: concludedCourse.examTrack,
      examTimeline: concludedCourse.examTimeline,
      dailyHours: concludedCourse.dailyHours,
      explanationStyle: concludedCourse.explanationStyle,
    });

    const scopeAtGenerate = activeScopeRef.current;
    inSessionCreatedIdsRef.current.add(created.id);
    setCourseStore((prev) => ({
      ...prev,
      items: [created, ...prev.items],
    }));
    if (scopeAtGenerate !== "guest") {
      void upsertCourseToSupabase(scopeAtGenerate, created);
    }
    setActiveCourseId(created.id);
    setSelectedLessonId(null);
    setView("workspace");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenCourse = (courseId: string, lessonId?: string) => {
    setActiveCourseId(courseId);
    setSelectedLessonId(lessonId ?? null);
    setView("workspace");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleUpdateCourseById = useCallback(
    (
      courseId: string,
      updater: (course: Course) => Course,
      options?: { immediate?: boolean; quizLessonId?: string }
    ) => {
      setCourseStore((prev) => {
        let updatedCourse: Course | null = null;
        const nextItems = prev.items.map((c) => {
          if (c.id !== courseId) return c;
          updatedCourse = updater(c);
          return updatedCourse;
        });
        if (updatedCourse && prev.scope !== "guest") {
          if (options?.immediate) {
            flushCourseSyncImmediately(
              prev.scope,
              updatedCourse,
              options.quizLessonId
            );
          } else {
            scheduleCloudCourseSync(prev.scope, updatedCourse);
          }
        }
        return {
          ...prev,
          items: nextItems,
        };
      });
    },
    [flushCourseSyncImmediately, scheduleCloudCourseSync]
  );

  const handleDeleteCourse = (courseId: string) => {
    const pending = syncTimersRef.current.get(courseId);
    if (pending !== undefined) {
      window.clearTimeout(pending.timerId);
      syncTimersRef.current.delete(courseId);
    }
    inSessionCreatedIdsRef.current.delete(courseId);
    const currentScope = activeScopeRef.current;
    setCourseStore((prev) => ({
      ...prev,
      items: prev.items.filter((c) => c.id !== courseId),
    }));
    if (currentScope !== "guest") {
      void deleteCourseFromSupabase(currentScope, courseId);
    }
    if (activeCourseId === courseId) {
      setActiveCourseId(null);
      if (view === "workspace") {
        setView("library");
      }
    }
  };

  if (isCheckingSession && view === "auth") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#121211] text-[#A5A59E]">
        <div className="text-center space-y-3">
          <div className="font-editorial text-2xl font-semibold tracking-tight">
            <span className="text-[#F5F5F2]">aprendiendo</span>
            <span className="text-[#4FD1B5]">.AI</span>
          </div>
          <div className="inline-flex items-center gap-2 text-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4FD1B5]" aria-hidden="true" />
            <span>Loading your study studio...</span>
          </div>
        </div>
      </div>
    );
  }

  if (view === "auth") {
    return (
      <AuthView
        initialMode={authMode}
        onAuthSuccess={handleAuthSuccess}
        onContinueWithoutAccount={() => handleNavigate("home")}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 pb-20 md:pb-0">
      <Header
        activeView={view}
        hasActiveCourse={Boolean(activeCourse)}
        savedCoursesCount={courses.length}
        authUser={authUser}
        onNavigate={handleNavigate}
        onStartNewCourse={handleStartNewCourse}
        onOpenAuth={handleOpenAuth}
        onOpenAccount={() => {
          setAccountActionError(null);
          setAccountActionNotice(null);
          setShowDeleteConfirm(false);
          setShowAccountModal(true);
        }}
        onLogout={() => void handleLogout(false)}
      />

      <div className="flex-1">
        {authUser && showWelcomeBanner && (
          <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 sm:pt-5 lg:px-10">
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-slate-900 sm:gap-4 sm:px-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-sm leading-snug">
                  <span className="font-semibold text-blue-950">
                    Hello, welcome to class!
                  </span>
                  {authUser.fullName && (
                    <span className="ml-1.5 text-slate-700">
                      Great to have you here, {authUser.fullName.split(" ")[0]}.
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWelcomeBanner(false)}
                aria-label="Dismiss welcome message"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-blue-100 hover:text-slate-900 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {view === "home" && (
          <CourseArchitectHero
            isGenerating={isGenerating}
            error={genError}
            onGenerateCourse={handleGenerateCourse}
            onDismissError={() => setGenError(null)}
            topicInputRef={topicInputRef}
          />
        )}

        {view === "exam-prep" && (
          <ExamPrepSection
            isGenerating={isGenerating}
            error={genError}
            onGenerateExamCourse={handleGenerateCourse}
            onDismissError={() => setGenError(null)}
          />
        )}

        {view === "dashboard" && (
          <DashboardView
            courses={courses}
            onOpenCourse={handleOpenCourse}
            onCreateNew={handleStartNewCourse}
            onOpenExamPrep={() => handleNavigate("exam-prep")}
          />
        )}

        {view === "library" && (
          <CourseLibraryView
            courses={courses}
            onOpenCourse={handleOpenCourse}
            onDeleteCourse={handleDeleteCourse}
            onCreateNew={handleStartNewCourse}
          />
        )}

        {view === "workspace" && activeCourse && (
          <CourseWorkspace
            course={activeCourse}
            initialLessonId={selectedLessonId}
            onClearInitialLesson={() => setSelectedLessonId(null)}
            onUpdateCourseById={handleUpdateCourseById}
            onCreateAdvancedCourse={handleCreateAdvancedCourse}
            onBackToLibrary={() => setView("library")}
          />
        )}

        {view === "workspace" && !activeCourse && (
          <div className="mx-auto max-w-2xl px-6 py-20 text-center">
            <h2 className="font-editorial text-2xl font-semibold text-slate-900">
              No active course selected
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Select a course from your library or generate a new syllabus to start learning.
            </p>
            <button
              type="button"
              onClick={handleStartNewCourse}
              className="mt-6 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
            >
              Go to Course Architect
            </button>
          </div>
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:px-6 md:flex-row md:items-center lg:px-10">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-editorial text-sm font-semibold text-slate-900">
              Aprendiendo ai
            </span>
            <span aria-hidden="true">·</span>
            <span>On-demand structured courses and interactive study studio</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => handleNavigate("home")}
              className="min-h-[36px] hover:text-slate-900 cursor-pointer"
            >
              Course Architect
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("exam-prep")}
              className="min-h-[36px] hover:text-slate-900 cursor-pointer"
            >
              Exam Prep
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("dashboard")}
              className="min-h-[36px] hover:text-slate-900 cursor-pointer"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("library")}
              className="min-h-[36px] hover:text-slate-900 cursor-pointer"
            >
              My Library
            </button>
          </div>
        </div>
      </footer>
      {authUser && showAccountModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
        >
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 pb-safe shadow-xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2
                  id="account-modal-title"
                  className="font-editorial text-xl font-semibold text-slate-900"
                >
                  Account &amp; Privacy
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Manage your session, data export, and saved course data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">Name</span>
                <span className="font-medium text-slate-900 text-right truncate">{authUser.fullName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">Email</span>
                <span className="font-medium text-slate-900 text-right break-all">{authUser.email}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">Status</span>
                <span className="font-medium text-emerald-700">Active</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">Sign-in method</span>
                <span className="font-medium text-slate-900">
                  {authUser.authProvider === "google" ? "Google" : "Email & password"}
                </span>
              </div>
            </div>

            {accountActionError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                {accountActionError}
              </div>
            )}

            {accountActionNotice && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                {accountActionNotice}
              </div>
            )}

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={isSyncingQuizzes}
                onClick={() => void handleSyncQuizScoresNow()}
                className="min-h-[44px] w-full rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-left text-xs font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
              >
                {isSyncingQuizzes
                  ? "Syncing quiz scores to Supabase..."
                  : "Sync Quiz Scores to Supabase"}
              </button>

              <button
                type="button"
                disabled={isExportingData}
                onClick={handleExportMyData}
                className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {isExportingData
                  ? "Preparing your export..."
                  : "Download My Data (.json)"}
              </button>

              <button
                type="button"
                onClick={() => void handleLogout(true)}
                className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Log out from all devices
              </button>

              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => {
                    setAccountActionError(null);
                    setShowDeleteConfirm(true);
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-red-200 bg-red-50/70 px-4 py-2.5 text-left text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  Clear Cloud &amp; Browser Data
                </button>
              ) : (
                <form
                  onSubmit={handleDeleteAccountSubmit}
                  className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-3"
                >
                  <p className="text-xs font-medium text-red-900">
                    This deletes all saved courses and profile records stored for your account and signs you out.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={isDeletingAccount}
                      className="min-h-[44px] rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                    >
                      {isDeletingAccount ? "Clearing..." : "Confirm & Sign Out"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
