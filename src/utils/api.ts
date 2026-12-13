import { getInMemoryAccessToken, getSupabaseClient } from "../lib/supabase";
import type {
  AuthUser,
  Course,
  CourseDepth,
  CourseDiscipline,
  CourseExam,
  CourseLevel,
  CourseVisual,
  ExamPerformanceReport,
  ExamTrack,
  LessonContent,
  LessonOutline,
  LessonSection,
  QuizQuestion,
  TutorMessage,
} from "../types/course";
import { deleteUserCloudData } from "./supabaseCourses";

export interface ExerciseFeedback {
  status: string;
  strengths: string;
  improvements: string;
  nextStep: string;
}

export interface AuthChallengeResponse {
  turnstileSiteKey: string | null;
  challenge?: {
    token: string;
    prompt: string;
  };
}

export interface AuthSessionResponse {
  accessToken: string;
  expiresAt: number;
  user: AuthUser;
}

export type SignupResponse =
  | AuthSessionResponse
  | {
      requiresEmailConfirmation: true;
      email: string;
      message: string;
    };

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

let cachedCsrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;
let lastCsrfFetchedAt = 0;
const CSRF_PREFLIGHT_WINDOW_MS = 40_000;

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs, signal: externalSignal, ...fetchOptions } = options;
  if (!timeoutMs || typeof AbortController === "undefined") {
    return fetch(url, { ...fetchOptions, signal: externalSignal });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { ...fetchOptions, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

async function ensureCsrfToken(forceRefresh = false, timeoutMs = 12_000): Promise<string> {
  const isFresh =
    cachedCsrfToken && Date.now() - lastCsrfFetchedAt < CSRF_PREFLIGHT_WINDOW_MS;
  if (isFresh && !forceRefresh) {
    return cachedCsrfToken!;
  }
  if (csrfPromise && !forceRefresh) {
    return csrfPromise;
  }
  csrfPromise = (async () => {
    const res = await fetchWithTimeout("/api/security/csrf", {
      method: "GET",
      credentials: "include",
      timeoutMs,
    });
    const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
    if (!res.ok || !data.csrfToken) {
      throw new Error("Could not initialize security token. Please refresh the page.");
    }
    cachedCsrfToken = data.csrfToken;
    lastCsrfFetchedAt = Date.now();
    return cachedCsrfToken;
  })();

  try {
    return await csrfPromise;
  } finally {
    csrfPromise = null;
  }
}

export function warmCsrfToken(): void {
  void ensureCsrfToken(false, 8_000).catch(() => {
    // Non-blocking warm-up; mutations will retry automatically
  });
}

async function secureFetch(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {},
  retryCsrf = true,
  retryMethodMismatch = true
): Promise<Response> {
  const method = (options.method ?? "GET").toUpperCase();
  const isMutation =
    method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";

  const headers = new Headers(options.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");

  const accessToken = getInMemoryAccessToken();
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  if (isMutation) {
    const csrfToken = await ensureCsrfToken(false, options.timeoutMs ?? 12_000);
    headers.set("X-CSRF-Token", csrfToken);
    if (!headers.has("Content-Type") && options.body) {
      headers.set("Content-Type", "application/json");
    }
  }

  const res = await fetchWithTimeout(url, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  if (res.status === 403 && isMutation && retryCsrf) {
    await ensureCsrfToken(true, options.timeoutMs ?? 12_000);
    return secureFetch(url, options, false, retryMethodMismatch);
  }

  // If an upstream proxy returned a 302 redirect on a POST/mutation (e.g., to refresh a short-lived auth cache),
  // browsers convert the redirected hop into a GET request, which triggers Express's 404 "API route not found."
  // Refreshing via GET /api/security/csrf ensures the proxy cache is warm and retrying once sends a clean POST.
  if ((res.status === 404 || res.status === 405) && isMutation && retryMethodMismatch) {
    await ensureCsrfToken(true, options.timeoutMs ?? 12_000);
    return secureFetch(url, options, retryCsrf, false);
  }

  return res;
}

async function handleJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errObj =
      data?.error && typeof data.error === "object"
        ? (data.error as Record<string, unknown>)
        : null;
    const message =
      typeof data?.error === "string"
        ? data.error
        : typeof errObj?.message === "string"
          ? errObj.message
          : res.status === 404
            ? "API service endpoint not found (404). Please refresh or check server deployment."
            : res.status === 504
              ? "The request timed out on the server. Please try again."
              : `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

export async function generateCourseSyllabus(params: {
  topic: string;
  level: CourseLevel;
  depth: CourseDepth;
  goal?: string;
  examTrack?: ExamTrack;
  examTimeline?: string;
  dailyHours?: string;
  explanationStyle?: string;
}): Promise<Course> {
  const res = await secureFetch("/api/courses/generate", {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await handleJsonResponse<{ course: Course }>(res);
  return data.course;
}

export async function generateLessonContent(params: {
  course: Course;
  moduleTitle: string;
  lesson: LessonOutline;
}): Promise<LessonContent> {
  const res = await secureFetch("/api/lessons/generate", {
    method: "POST",
    body: JSON.stringify({
      lessonId: params.lesson.id,
      courseTitle: params.course.title,
      courseTopic: params.course.topic,
      courseLevel: params.course.level,
      examTrack: params.course.examTrack,
      explanationStyle: params.course.explanationStyle,
      moduleTitle: params.moduleTitle,
      lessonTitle: params.lesson.title,
      lessonSummary: params.lesson.summary,
      keyConcepts: params.lesson.keyConcepts,
    }),
  });
  const data = await handleJsonResponse<{ content: LessonContent }>(res);
  return data.content;
}

export async function teachLessonFurther(params: {
  course: Course;
  moduleTitle: string;
  lesson: LessonOutline;
  existingHeadings: string[];
  existingQuestions: string[];
}): Promise<{ sections: LessonSection[]; quiz: QuizQuestion[] }> {
  const res = await secureFetch("/api/lessons/teach-further", {
    method: "POST",
    body: JSON.stringify({
      lessonId: params.lesson.id,
      courseTitle: params.course.title,
      courseTopic: params.course.topic,
      courseLevel: params.course.level,
      examTrack: params.course.examTrack,
      explanationStyle: params.course.explanationStyle,
      moduleTitle: params.moduleTitle,
      lessonTitle: params.lesson.title,
      lessonSummary: params.lesson.summary,
      existingHeadings: params.existingHeadings,
      existingQuestions: params.existingQuestions,
    }),
  });
  return handleJsonResponse<{ sections: LessonSection[]; quiz: QuizQuestion[] }>(res);
}

export async function askLessonTutor(params: {
  courseTitle: string;
  courseLevel: CourseLevel;
  examTrack?: ExamTrack;
  lessonTitle: string;
  lessonSummary: string;
  question: string;
  history: TutorMessage[];
}): Promise<string> {
  const res = await secureFetch("/api/lessons/ask", {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await handleJsonResponse<{ answer: string }>(res);
  return data.answer;
}

export async function evaluatePracticeExercise(params: {
  courseTitle: string;
  lessonTitle: string;
  exercisePrompt: string;
  sampleSolution: string;
  studentAnswer: string;
}): Promise<ExerciseFeedback> {
  const res = await secureFetch("/api/lessons/evaluate-exercise", {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await handleJsonResponse<{ feedback: ExerciseFeedback }>(res);
  return data.feedback;
}

export async function generateFinalCourseExam(course: Course): Promise<CourseExam> {
  const res = await secureFetch("/api/courses/final-exam/generate", {
    method: "POST",
    body: JSON.stringify({
      courseTitle: course.title,
      courseTopic: course.topic,
      courseLevel: course.level,
      examTrack: course.examTrack,
      modules: course.modules.map((mod) => ({
        index: mod.index,
        title: mod.title,
        description: mod.description,
        lessons: mod.lessons.map((les) => ({
          lessonIndex: les.lessonIndex,
          title: les.title,
          summary: les.summary,
          keyConcepts: les.keyConcepts,
        })),
      })),
    }),
  });
  const data = await handleJsonResponse<{ exam: CourseExam }>(res);
  return data.exam;
}

export async function generateExamPerformanceReport(params: {
  courseTitle: string;
  courseTopic: string;
  courseLevel: CourseLevel;
  finalExamScore: number;
  finalExamTotal: number;
  finalExamPercentage: number;
  passed: boolean;
  totalQuizScore: number;
  totalQuizPossible: number;
  moduleBreakdown: { moduleRef: string; correct: number; total: number }[];
  missedQuestions: { moduleReference: string; question: string }[];
  lessonQuizSummary: { lessonTitle: string; score: number; total: number }[];
}): Promise<ExamPerformanceReport> {
  const res = await secureFetch("/api/courses/final-exam/performance-report", {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await handleJsonResponse<{ report: ExamPerformanceReport }>(res);
  return data.report;
}

export async function generateLearningVisual(params: {
  scope: "course" | "lesson";
  courseTitle: string;
  courseTopic: string;
  courseLevel: CourseLevel;
  discipline?: CourseDiscipline;
  examTrack?: ExamTrack;
  moduleTitle?: string;
  lessonTitle?: string;
  lessonSummary?: string;
  keyConcepts?: string[];
}): Promise<CourseVisual> {
  const res = await secureFetch("/api/lessons/visual", {
    method: "POST",
    body: JSON.stringify(params),
  });
  const data = await handleJsonResponse<{ visual: CourseVisual }>(res);
  return data.visual;
}

export async function fetchAuthChallenge(): Promise<AuthChallengeResponse> {
  const res = await secureFetch("/api/auth/challenge", { method: "GET" });
  return handleJsonResponse<AuthChallengeResponse>(res);
}

export interface BotChallengePayload {
  turnstileToken?: string;
  challengeToken?: string;
  challengeAnswer?: string;
  website?: string;
}

export async function signupAccount(
  params: {
    fullName: string;
    phone: string;
    email: string;
    password: string;
  } & BotChallengePayload
): Promise<SignupResponse> {
  const cleanName = params.fullName.trim();
  const cleanPhone = params.phone.trim();
  const cleanEmail = params.email.trim().toLowerCase();

  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error("Please enter your full name (2 to 100 characters).");
  }
  const phoneDigits = cleanPhone.replace(/\D/g, "");
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    throw new Error("Please enter a valid phone number (7 to 15 digits).");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 160) {
    throw new Error("Please enter a valid email address.");
  }

  const res = await secureFetch("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      fullName: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      password: params.password,
      turnstileToken: params.turnstileToken,
      challengeToken: params.challengeToken,
      challengeAnswer: params.challengeAnswer,
      website: params.website ?? "",
    }),
  });
  return handleJsonResponse<SignupResponse>(res);
}

export async function loginAccount(
  params: {
    email: string;
    password: string;
  } & BotChallengePayload
): Promise<AuthSessionResponse> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }

  const res = await secureFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: cleanEmail,
      password: params.password,
      turnstileToken: params.turnstileToken,
      challengeToken: params.challengeToken,
      challengeAnswer: params.challengeAnswer,
      website: params.website ?? "",
    }),
  });
  return handleJsonResponse<AuthSessionResponse>(res);
}

export async function resendConfirmationEmail(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const res = await secureFetch("/api/auth/resend-confirmation", {
    method: "POST",
    body: JSON.stringify({ email: cleanEmail }),
  });
  await handleJsonResponse<{ message: string }>(res);
}

export async function logoutAccount(params: {
  allDevices?: boolean;
}): Promise<void> {
  await secureFetch("/api/auth/logout", {
    method: "POST",
    body: JSON.stringify({ allDevices: Boolean(params.allDevices) }),
  });
}

export async function requestPasswordReset(
  email: string,
  bot: BotChallengePayload
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }
  const res = await secureFetch("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({
      email: cleanEmail,
      turnstileToken: bot.turnstileToken,
      challengeToken: bot.challengeToken,
      challengeAnswer: bot.challengeAnswer,
      website: bot.website ?? "",
    }),
  });
  await handleJsonResponse<{ message: string }>(res);
}

export async function updateRecoveredPassword(
  newPassword: string,
  recoveryAccessToken: string,
  refreshToken?: string
): Promise<AuthSessionResponse> {
  const res = await secureFetch("/api/auth/update-password", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${recoveryAccessToken}`,
    },
    body: JSON.stringify({ newPassword, refreshToken }),
  });
  return handleJsonResponse<AuthSessionResponse>(res);
}

export async function exchangeOAuthSession(params: {
  accessToken: string;
  refreshToken: string;
  expiresAt?: number;
}): Promise<AuthSessionResponse> {
  const res = await secureFetch("/api/auth/oauth-session", {
    method: "POST",
    body: JSON.stringify(params),
  });
  return handleJsonResponse<AuthSessionResponse>(res);
}

export async function refreshSessionFromCookie(timeoutMs = 5_000): Promise<
  ({ authenticated: true } & AuthSessionResponse) | { authenticated: false }
> {
  const res = await secureFetch("/api/auth/refresh", {
    method: "POST",
    body: JSON.stringify({}),
    timeoutMs,
  });
  return handleJsonResponse<
    ({ authenticated: true } & AuthSessionResponse) | { authenticated: false }
  >(res);
}

export async function getGoogleAuthUrl(): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin,
      skipBrowserRedirect: true,
    },
  });
  if (error || !data?.url) {
    throw new Error(
      error?.message ||
        "Google Sign-In is not enabled yet."
    );
  }
  return data.url;
}

export interface AccountExportResponse {
  exportedAt: string;
  account: AuthUser;
}

export async function exportAccountData(
  user: AuthUser
): Promise<AccountExportResponse> {
  return {
    exportedAt: new Date().toISOString(),
    account: user,
  };
}

export async function deleteAccountDataAndSignOut(userId: string): Promise<void> {
  await deleteUserCloudData(userId);
  await logoutAccount({ allDevices: true });
}
