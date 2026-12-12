import { refreshInMemoryAccessToken, supabaseDb } from "../lib/supabase";
import type { AuthUser, Course, QuizRecord } from "../types/course";
import {
  isValidCourseCandidate,
  loadCourses,
  saveCourses,
  stripHeavyVisualBlobs,
} from "./storage";

interface SupabaseErrorLike {
  code?: string;
  message?: string;
  details?: string;
  status?: number;
}

interface QuizScoreRow {
  course_id: string;
  lesson_id: string;
  score: number;
  total: number;
  answers: Record<string, number> | null;
  submitted_at: string | null;
}

const MAX_COURSE_PAYLOAD_BYTES = 850_000;

function isAuthOrJwtError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.status === 401) return true;
  if (error.code === "PGRST301" || error.code === "PGRST302" || error.code === "401") {
    return true;
  }
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  return /jwt|expired|invalid.*token|auth/i.test(msg);
}

function isMissingTableError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  return /quiz_scores.*does not exist|could not find the table/i.test(msg);
}

async function runWithTokenRetry<T>(
  operation: () => Promise<{ data: T; error: SupabaseErrorLike | null }>
): Promise<{ data: T; error: SupabaseErrorLike | null }> {
  const first = await operation();
  if (!first.error || !isAuthOrJwtError(first.error)) {
    return first;
  }
  const refreshed = await refreshInMemoryAccessToken();
  if (!refreshed) {
    return first;
  }
  return operation();
}

function computeProgressPercent(course: Course): number {
  const validIds = new Set(
    course.modules.flatMap((mod) => mod.lessons.map((l) => l.id))
  );
  const totalLessons = validIds.size;
  if (totalLessons === 0) return 0;
  const completedCount = course.completedLessonIds.filter((id) =>
    validIds.has(id)
  ).length;
  return Math.min(
    100,
    Math.max(0, Math.round((completedCount / totalLessons) * 100))
  );
}

function normalizeCourse(course: Course): Course {
  const compact = stripHeavyVisualBlobs(course);
  return {
    ...compact,
    ...(compact.finalExam
      ? {
          finalExam: {
            ...compact.finalExam,
            passingScorePercent: 50,
          },
        }
      : {}),
    ...(compact.finalExamResult
      ? {
          finalExamResult: {
            ...compact.finalExamResult,
            passed: compact.finalExamResult.percentage >= 50,
          },
        }
      : {}),
  };
}

function compactCourseForCloud(course: Course): Course {
  const normalized = normalizeCourse(course);
  if (JSON.stringify(normalized).length <= MAX_COURSE_PAYLOAD_BYTES) {
    return normalized;
  }

  // Strip heavy inline SVG diagram elements first if payload nears limit;
  // diagrams can be regenerated on-demand while quiz scores, notes, and completion stay intact.
  const withoutDiagramElements: Course = {
    ...normalized,
    ...(normalized.visual?.elements
      ? {
          visual: {
            ...normalized.visual,
            elements: undefined,
          },
        }
      : {}),
    modules: normalized.modules.map((mod) => ({
      ...mod,
      lessons: mod.lessons.map((les) =>
        les.content?.visual?.elements
          ? {
              ...les,
              content: {
                ...les.content,
                visual: {
                  ...les.content.visual,
                  elements: undefined,
                },
              },
            }
          : les
      ),
    })),
  };

  return withoutDiagramElements;
}

function sanitizeAnswersMap(
  raw: Record<string, number> | null | undefined
): Record<string, number> {
  const clean: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return clean;
  }
  let count = 0;
  for (const [key, val] of Object.entries(raw)) {
    if (count >= 100) break;
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
      clean[key.slice(0, 128)] = Math.floor(val);
      count += 1;
    }
  }
  return clean;
}

function parseTimestamp(iso: string | undefined | null): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

function pickNewerQuizRecord(
  a?: QuizRecord,
  b?: QuizRecord
): QuizRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  return parseTimestamp(b.submittedAt) > parseTimestamp(a.submittedAt) ? b : a;
}

export function mergeCourseRecords(
  remote: Course,
  local?: Course,
  remoteQuizRows?: Map<string, QuizRecord>
): { merged: Course; needsCourseUpload: boolean; needsQuizBackfill: boolean } {
  const mergedQuizScores: Record<string, QuizRecord> = {
    ...(remote.quizScores ?? {}),
  };

  let needsCourseUpload = false;
  let needsQuizBackfill = false;

  if (local?.quizScores) {
    for (const [lessonId, localRec] of Object.entries(local.quizScores)) {
      const winner = pickNewerQuizRecord(mergedQuizScores[lessonId], localRec);
      if (winner && winner !== mergedQuizScores[lessonId]) {
        mergedQuizScores[lessonId] = winner;
        needsCourseUpload = true;
      }
    }
  }

  const mergedModuleQuizzes = { ...(remote.moduleQuizScores ?? {}) };
  if (local?.moduleQuizScores) {
    for (const [modId, localModQuiz] of Object.entries(local.moduleQuizScores)) {
      const winner = pickNewerQuizRecord(mergedModuleQuizzes[modId], localModQuiz);
      if (winner && winner !== mergedModuleQuizzes[modId]) {
        mergedModuleQuizzes[modId] = winner;
        needsCourseUpload = true;
      }
    }
  }

  if (remoteQuizRows) {
    for (const [rowLessonId, tableRec] of remoteQuizRows.entries()) {
      if (rowLessonId === "__final_exam__") continue;
      if (rowLessonId.startsWith("module:")) {
        const modId = rowLessonId.slice("module:".length);
        const winner = pickNewerQuizRecord(mergedModuleQuizzes[modId], tableRec);
        if (winner && winner !== mergedModuleQuizzes[modId]) {
          mergedModuleQuizzes[modId] = winner;
          needsCourseUpload = true;
        }
        continue;
      }
      const winner = pickNewerQuizRecord(mergedQuizScores[rowLessonId], tableRec);
      if (winner && winner !== mergedQuizScores[rowLessonId]) {
        mergedQuizScores[rowLessonId] = winner;
        needsCourseUpload = true;
      }
    }
    for (const lessonId of Object.keys(mergedQuizScores)) {
      if (!remoteQuizRows.has(lessonId)) {
        needsQuizBackfill = true;
      }
    }
    for (const modId of Object.keys(mergedModuleQuizzes)) {
      if (!remoteQuizRows.has(`module:${modId}`)) {
        needsQuizBackfill = true;
      }
    }
  }

  const completedSet = new Set<string>(remote.completedLessonIds ?? []);
  if (local?.completedLessonIds) {
    for (const id of local.completedLessonIds) {
      if (!completedSet.has(id)) {
        completedSet.add(id);
        needsCourseUpload = true;
      }
    }
  }
  // Ensure any lesson with a recorded quiz score is also reflected as completed
  for (const lessonId of Object.keys(mergedQuizScores)) {
    if (!completedSet.has(lessonId)) {
      completedSet.add(lessonId);
      needsCourseUpload = true;
    }
  }

  const mergedNotes: Record<string, string> = { ...(remote.notes ?? {}) };
  if (local?.notes) {
    for (const [lessonId, localNote] of Object.entries(local.notes)) {
      if (localNote && !mergedNotes[lessonId]) {
        mergedNotes[lessonId] = localNote;
        needsCourseUpload = true;
      }
    }
  }

  const mergedPractice = { ...(remote.practiceRecords ?? {}) };
  if (local?.practiceRecords) {
    for (const [lessonId, localPractice] of Object.entries(
      local.practiceRecords
    )) {
      const existing = mergedPractice[lessonId];
      if (
        !existing ||
        parseTimestamp(localPractice.updatedAt) > parseTimestamp(existing.updatedAt)
      ) {
        mergedPractice[lessonId] = localPractice;
        needsCourseUpload = true;
      }
    }
  }

  const mergedFinalExam = remote.finalExam ?? local?.finalExam;
  if (!remote.finalExam && local?.finalExam) {
    needsCourseUpload = true;
  }

  let mergedFinalResult = remote.finalExamResult;
  if (
    local?.finalExamResult &&
    (!mergedFinalResult ||
      parseTimestamp(local.finalExamResult.submittedAt) >
        parseTimestamp(mergedFinalResult.submittedAt))
  ) {
    mergedFinalResult = local.finalExamResult;
    needsCourseUpload = true;
  } else if (
    mergedFinalResult &&
    local?.finalExamResult?.performanceReport &&
    !mergedFinalResult.performanceReport
  ) {
    mergedFinalResult = {
      ...mergedFinalResult,
      performanceReport: local.finalExamResult.performanceReport,
    };
    needsCourseUpload = true;
  }

  if (
    mergedFinalResult &&
    remoteQuizRows &&
    !remoteQuizRows.has("__final_exam__")
  ) {
    needsQuizBackfill = true;
  }

  const localLessonsById = new Map(
    (local?.modules ?? []).flatMap((m) => m.lessons.map((l) => [l.id, l] as const))
  );
  const mergedModules = remote.modules.map((mod) => ({
    ...mod,
    lessons: mod.lessons.map((les) => {
      if (les.content) return les;
      const localLesson = localLessonsById.get(les.id);
      if (localLesson?.content) {
        return { ...les, content: localLesson.content };
      }
      return les;
    }),
  }));

  const merged = normalizeCourse({
    ...remote,
    visual: remote.visual ?? local?.visual,
    modules: mergedModules,
    completedLessonIds: Array.from(completedSet),
    quizScores: mergedQuizScores,
    practiceRecords: mergedPractice,
    moduleQuizScores: mergedModuleQuizzes,
    notes: mergedNotes,
    ...(mergedFinalExam ? { finalExam: mergedFinalExam } : {}),
    ...(mergedFinalResult ? { finalExamResult: mergedFinalResult } : {}),
  });

  return { merged, needsCourseUpload, needsQuizBackfill };
}

function buildQuizScoreRow(
  userId: string,
  course: Course,
  lessonId: string,
  record: QuizRecord,
  overrideTitle?: string
) {
  const safeTotal = Math.max(1, Math.round(record.total || 1));
  const safeScore = Math.max(
    0,
    Math.min(safeTotal, Math.round(record.score || 0))
  );
  const percentage = Math.min(
    100,
    Math.max(0, Math.round((safeScore / safeTotal) * 100))
  );
  const matchedLesson = course.modules
    .flatMap((mod) => mod.lessons)
    .find((les) => les.id === lessonId);

  return {
    user_id: userId,
    course_id: course.id.slice(0, 128),
    lesson_id: lessonId.slice(0, 128),
    course_title: course.title.slice(0, 240),
    lesson_title: (overrideTitle ?? matchedLesson?.title ?? "").slice(0, 240),
    score: safeScore,
    total: safeTotal,
    percentage,
    answers: sanitizeAnswersMap(record.answers),
    submitted_at: record.submittedAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function collectCourseQuizRows(userId: string, course: Course) {
  const rows: ReturnType<typeof buildQuizScoreRow>[] = [];

  for (const [lessonId, record] of Object.entries(course.quizScores ?? {})) {
    rows.push(buildQuizScoreRow(userId, course, lessonId, record));
  }

  for (const [modId, record] of Object.entries(course.moduleQuizScores ?? {})) {
    const matchedMod = course.modules.find((m) => m.id === modId);
    rows.push(
      buildQuizScoreRow(
        userId,
        course,
        `module:${modId}`,
        record,
        matchedMod ? `${matchedMod.title} (Module Quiz)` : "Module Quiz"
      )
    );
  }

  if (course.finalExamResult) {
    rows.push(
      buildQuizScoreRow(
        userId,
        course,
        "__final_exam__",
        {
          score: course.finalExamResult.score,
          total: course.finalExamResult.total,
          answers: course.finalExamResult.answers,
          submittedAt: course.finalExamResult.submittedAt,
        },
        course.finalExam?.title ?? "Final Course Examination"
      )
    );
  }

  return rows;
}

export async function syncUserProfileToSupabase(authUser: AuthUser): Promise<void> {
  if (!supabaseDb) return;
  try {
    await runWithTokenRetry(async () =>
      supabaseDb!.from("profiles").upsert(
        {
          id: authUser.id,
          full_name: authUser.fullName.slice(0, 100),
          phone: authUser.phone.slice(0, 30),
          email: authUser.email.slice(0, 160),
          auth_provider: authUser.authProvider === "google" ? "google" : "password",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
    );
  } catch {
    // Non-blocking profile sync; avoid leaking internal DB details
  }
}

export async function upsertQuizScoreToSupabase(
  userId: string,
  course: Course,
  lessonId: string,
  record: QuizRecord
): Promise<boolean> {
  if (!supabaseDb || !userId || userId === "guest") return false;
  try {
    const row = buildQuizScoreRow(userId, course, lessonId, record);
    const { error } = await runWithTokenRetry(async () =>
      supabaseDb!.from("quiz_scores").upsert(row, {
        onConflict: "user_id,course_id,lesson_id",
      })
    );
    if (error && !isMissingTableError(error)) {
      return false;
    }
    return !error;
  } catch {
    return false;
  }
}

export async function upsertAllQuizScoresToSupabase(
  userId: string,
  course: Course
): Promise<boolean> {
  if (!supabaseDb || !userId || userId === "guest") return false;
  const rows = collectCourseQuizRows(userId, course);
  if (rows.length === 0) return true;
  try {
    const { error } = await runWithTokenRetry(async () =>
      supabaseDb!.from("quiz_scores").upsert(rows, {
        onConflict: "user_id,course_id,lesson_id",
      })
    );
    if (error && !isMissingTableError(error)) {
      return false;
    }
    return !error;
  } catch {
    return false;
  }
}

export async function syncAllCoursesQuizScoresToSupabase(
  userId: string,
  courses: Course[]
): Promise<{ syncedRows: number; syncedCourses: number; errorMessage?: string }> {
  if (!supabaseDb || !userId || userId === "guest") {
    return {
      syncedRows: 0,
      syncedCourses: 0,
      errorMessage: "Sign in to sync quiz scores to Supabase.",
    };
  }

  let syncedCourses = 0;
  const allRows: ReturnType<typeof buildQuizScoreRow>[] = [];

  for (const course of courses) {
    const courseOk = await upsertCourseToSupabase(userId, course);
    if (courseOk) syncedCourses += 1;
    allRows.push(...collectCourseQuizRows(userId, course));
  }

  if (allRows.length === 0) {
    return { syncedRows: 0, syncedCourses };
  }

  try {
    const { error } = await runWithTokenRetry(async () =>
      supabaseDb!.from("quiz_scores").upsert(allRows, {
        onConflict: "user_id,course_id,lesson_id",
      })
    );
    if (error) {
      return {
        syncedRows: 0,
        syncedCourses,
        errorMessage: isMissingTableError(error)
          ? "The quiz_scores table was not found in Supabase yet."
          : "Could not finish syncing quiz scores to Supabase.",
      };
    }
    return { syncedRows: allRows.length, syncedCourses };
  } catch {
    return {
      syncedRows: 0,
      syncedCourses,
      errorMessage: "Could not reach Supabase right now.",
    };
  }
}

export async function upsertCourseToSupabase(
  userId: string,
  course: Course
): Promise<boolean> {
  if (!supabaseDb || !userId || userId === "guest") return false;
  const compact = compactCourseForCloud(course);
  try {
    const { error } = await runWithTokenRetry(async () =>
      supabaseDb!.from("courses").upsert(
        {
          id: compact.id.slice(0, 128),
          user_id: userId,
          title: compact.title.slice(0, 240),
          topic: compact.topic.slice(0, 240),
          level: compact.level,
          depth: compact.depth,
          exam_track: compact.examTrack ?? null,
          progress_percent: computeProgressPercent(compact),
          final_exam_passed: compact.finalExamResult
            ? compact.finalExamResult.passed
            : null,
          course_data: compact,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,id" }
      )
    );
    return !error;
  } catch {
    // Local cache preserves fallback state without leaking DB errors
    return false;
  }
}

export async function fetchCoursesFromSupabase(
  userId: string
): Promise<Course[]> {
  const localCourses = loadCourses(userId);
  if (!supabaseDb || !userId || userId === "guest") {
    return localCourses;
  }

  try {
    const [coursesResult, quizScoresResult] = await Promise.all([
      runWithTokenRetry(async () =>
        supabaseDb!
          .from("courses")
          .select("id, course_data")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
      ),
      runWithTokenRetry(async () =>
        supabaseDb!
          .from("quiz_scores")
          .select("course_id, lesson_id, score, total, answers, submitted_at")
          .eq("user_id", userId)
      ),
    ]);

    if (coursesResult.error) {
      return localCourses;
    }

    const quizRowsByCourse = new Map<string, Map<string, QuizRecord>>();
    const quizTableAvailable = !isMissingTableError(quizScoresResult.error);

    if (quizTableAvailable && !quizScoresResult.error && Array.isArray(quizScoresResult.data)) {
      for (const row of quizScoresResult.data as QuizScoreRow[]) {
        if (!row?.course_id || !row?.lesson_id) continue;
        let lessonMap = quizRowsByCourse.get(row.course_id);
        if (!lessonMap) {
          lessonMap = new Map<string, QuizRecord>();
          quizRowsByCourse.set(row.course_id, lessonMap);
        }
        lessonMap.set(row.lesson_id, {
          score: row.score,
          total: row.total,
          answers: sanitizeAnswersMap(row.answers),
          submittedAt: row.submitted_at ?? new Date().toISOString(),
        });
      }
    }

    const localById = new Map(localCourses.map((c) => [c.id, c] as const));
    const remoteCourses: Course[] = [];
    const seenIds = new Set<string>();

    for (const row of coursesResult.data ?? []) {
      const candidate = (row as { course_data?: unknown })?.course_data;
      if (isValidCourseCandidate(candidate)) {
        const localMatch = localById.get(candidate.id);
        const courseQuizMap = quizTableAvailable
          ? quizRowsByCourse.get(candidate.id) ?? new Map<string, QuizRecord>()
          : undefined;
        const { merged, needsCourseUpload, needsQuizBackfill } =
          mergeCourseRecords(candidate, localMatch, courseQuizMap);

        remoteCourses.push(merged);
        seenIds.add(merged.id);

        if (needsCourseUpload) {
          void upsertCourseToSupabase(userId, merged);
        }
        if (quizTableAvailable && needsQuizBackfill) {
          void upsertAllQuizScoresToSupabase(userId, merged);
        }
      }
    }

    // Merge any locally saved courses not yet uploaded to Supabase
    const unsyncedLocal = localCourses.filter((c) => !seenIds.has(c.id));
    if (unsyncedLocal.length > 0) {
      for (const localCourse of unsyncedLocal) {
        void upsertCourseToSupabase(userId, localCourse);
        if (quizTableAvailable) {
          void upsertAllQuizScoresToSupabase(userId, localCourse);
        }
      }
    }

    const merged = [...remoteCourses, ...unsyncedLocal];
    saveCourses(merged, userId);
    return merged;
  } catch {
    return localCourses;
  }
}

export async function deleteCourseFromSupabase(
  userId: string,
  courseId: string
): Promise<void> {
  if (!supabaseDb || !userId || userId === "guest") return;
  try {
    await runWithTokenRetry(async () =>
      supabaseDb!
        .from("quiz_scores")
        .delete()
        .eq("user_id", userId)
        .eq("course_id", courseId)
    );
  } catch {
    // Ignore if table is not created yet
  }
  try {
    await runWithTokenRetry(async () =>
      supabaseDb!
        .from("courses")
        .delete()
        .eq("user_id", userId)
        .eq("id", courseId)
    );
  } catch {
    // Ignore transient network errors
  }
}

export async function deleteUserCloudData(userId: string): Promise<void> {
  if (!supabaseDb || !userId || userId === "guest") return;
  try {
    await runWithTokenRetry(async () =>
      supabaseDb!.from("quiz_scores").delete().eq("user_id", userId)
    );
  } catch {
    // Ignore if table is not created yet
  }
  try {
    await runWithTokenRetry(async () =>
      supabaseDb!.from("courses").delete().eq("user_id", userId)
    );

    await runWithTokenRetry(async () =>
      supabaseDb!.from("profiles").delete().eq("id", userId)
    );
  } catch {
    // Ignore errors during account cleanup
  }
}
