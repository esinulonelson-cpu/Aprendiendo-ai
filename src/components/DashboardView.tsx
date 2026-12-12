import React, { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCheck,
  GraduationCap,
  PenLine,
} from "lucide-react";
import type { Course, LessonOutline } from "../types/course";
import { FINAL_EXAM_LESSON_ID } from "./CourseWorkspace";

interface DashboardViewProps {
  courses: Course[];
  onOpenCourse: (courseId: string, lessonId?: string) => void;
  onCreateNew: () => void;
  onOpenExamPrep: () => void;
}

interface CourseMetrics {
  allLessons: { moduleIndex: number; moduleTitle: string; lesson: LessonOutline }[];
  totalLessons: number;
  completedCount: number;
  lessonPct: number;
  practicedCount: number;
  evaluatedCount: number;
  practicePct: number;
  quizzesTaken: number;
  quizPctCompletion: number;
  quizScoreSum: number;
  quizTotalSum: number;
  quizAvgPct: number | null;
  allLessonsCompleted: boolean;
}

function computeCourseMetrics(course: Course): CourseMetrics {
  const allLessons: { moduleIndex: number; moduleTitle: string; lesson: LessonOutline }[] = [];
  course.modules.forEach((mod) => {
    mod.lessons.forEach((les) => {
      allLessons.push({
        moduleIndex: mod.index,
        moduleTitle: mod.title,
        lesson: les,
      });
    });
  });

  const lessonIds = new Set(allLessons.map((item) => item.lesson.id));
  const totalLessons = allLessons.length;

  const completedCount = course.completedLessonIds.filter((id) =>
    lessonIds.has(id)
  ).length;
  const lessonPct =
    totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0;

  const practiceRecords = course.practiceRecords ?? {};
  const practicedEntries = Object.entries(practiceRecords).filter(([id]) =>
    lessonIds.has(id)
  );
  const practicedCount = practicedEntries.length;
  const evaluatedCount = practicedEntries.filter(([, rec]) =>
    Boolean(rec.feedback)
  ).length;
  const practicePct =
    totalLessons > 0 ? Math.round((practicedCount / totalLessons) * 100) : 0;

  const quizEntries = Object.entries(course.quizScores ?? {}).filter(([id]) =>
    lessonIds.has(id)
  );
  const quizzesTaken = quizEntries.length;
  const quizPctCompletion =
    totalLessons > 0 ? Math.round((quizzesTaken / totalLessons) * 100) : 0;

  let quizScoreSum = 0;
  let quizTotalSum = 0;
  quizEntries.forEach(([, rec]) => {
    quizScoreSum += rec.score;
    quizTotalSum += rec.total;
  });
  const quizAvgPct =
    quizTotalSum > 0 ? Math.round((quizScoreSum / quizTotalSum) * 100) : null;

  return {
    allLessons,
    totalLessons,
    completedCount,
    lessonPct,
    practicedCount,
    evaluatedCount,
    practicePct,
    quizzesTaken,
    quizPctCompletion,
    quizScoreSum,
    quizTotalSum,
    quizAvgPct,
    allLessonsCompleted: totalLessons > 0 && completedCount >= totalLessons,
  };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  courses,
  onOpenCourse,
  onCreateNew,
  onOpenExamPrep,
}) => {
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});

  const courseEntries = courses.map((course) => ({
    course,
    metrics: computeCourseMetrics(course),
  }));

  const totals = courseEntries.reduce(
    (acc, { course, metrics }) => {
      acc.lessons += metrics.totalLessons;
      acc.completed += metrics.completedCount;
      acc.practiced += metrics.practicedCount;
      acc.quizzesTaken += metrics.quizzesTaken;
      acc.quizScoreSum += metrics.quizScoreSum;
      acc.quizTotalSum += metrics.quizTotalSum;
      if (course.finalExamResult) {
        if (course.finalExamResult.percentage >= 50) {
          acc.examsPassed += 1;
        } else {
          acc.examsFailed += 1;
        }
      }
      return acc;
    },
    {
      lessons: 0,
      completed: 0,
      practiced: 0,
      quizzesTaken: 0,
      quizScoreSum: 0,
      quizTotalSum: 0,
      examsPassed: 0,
      examsFailed: 0,
    }
  );

  const overallLessonPct =
    totals.lessons > 0 ? Math.round((totals.completed / totals.lessons) * 100) : 0;
  const overallPracticePct =
    totals.lessons > 0 ? Math.round((totals.practiced / totals.lessons) * 100) : 0;
  const overallQuizAvgPct =
    totals.quizTotalSum > 0
      ? Math.round((totals.quizScoreSum / totals.quizTotalSum) * 100)
      : null;

  const toggleCourseBreakdown = (courseId: string) => {
    setExpandedCourses((prev) => ({
      ...prev,
      [courseId]: !prev[courseId],
    }));
  };

  return (
    <section className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-12 lg:px-10">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900">
            Learning Progress Dashboard
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Track your lesson progress, practice exercises, quiz scores, and final
            course exam results across every course you are taking.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 cursor-pointer"
        >
          Start New Course
        </button>
      </div>

      {courses.length === 0 ? (
        <div className="mt-8 sm:mt-12 rounded-xl border border-slate-200 bg-white p-6 sm:p-12 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
          <h2 className="mt-4 font-editorial text-xl font-semibold text-slate-900">
            No courses tracked yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Start a course in Course Architect or Exam Prep. Your lesson completion,
            practice exercises, quiz scores, and final exam results will appear here
            automatically.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onCreateNew}
              className="min-h-[44px] w-full sm:w-auto rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
            >
              Create a Course
            </button>
            <button
              type="button"
              onClick={onOpenExamPrep}
              className="min-h-[44px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 cursor-pointer"
            >
              Open Exam Prep
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                <span>Active Courses</span>
                <BookOpen className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
                {courses.length}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {totals.lessons} total lessons
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                <span>Lessons Done</span>
                <GraduationCap className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
                {overallLessonPct}%
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {totals.completed} of {totals.lessons} lessons
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                <span>Practice Done</span>
                <PenLine className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
                {overallPracticePct}%
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {totals.practiced} of {totals.lessons} exercises
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                <span>Quiz Avg</span>
                <ClipboardCheck className="h-4 w-4 text-slate-700 shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums">
                {overallQuizAvgPct !== null ? `${overallQuizAvgPct}%` : "—"}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {totals.quizzesTaken > 0
                  ? `${totals.quizzesTaken} quizzes taken`
                  : "No quizzes taken yet"}
                {totals.examsPassed > 0 || totals.examsFailed > 0
                  ? ` · ${totals.examsPassed} passed, ${totals.examsFailed} failed`
                  : ""}
              </p>
            </div>
          </div>

          {/* Per-Course Progress List */}
          <div className="space-y-5">
            <h2 className="font-editorial text-xl font-semibold text-slate-900">
              Progress by Course
            </h2>

            {courseEntries.map(({ course, metrics }) => {
              const isExpanded = Boolean(expandedCourses[course.id]);
              const examResult = course.finalExamResult;
              const examPassed = examResult ? examResult.percentage >= 50 : false;

              return (
                <article
                  key={course.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6"
                >
                  {/* Course Header */}
                  <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        {course.examTrack && (
                          <>
                            <span className="font-semibold text-blue-700">
                              {course.examTrack} Exam Prep
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{course.level}</span>
                        <span aria-hidden="true">·</span>
                        <span>{course.modules.length} Modules</span>
                        <span aria-hidden="true">·</span>
                        <span>{metrics.totalLessons} Lessons</span>
                        <span aria-hidden="true">·</span>
                        <span>{course.totalEstimatedHours} hrs</span>
                      </div>
                      <h3 className="mt-1.5 font-editorial text-xl font-semibold text-slate-900 leading-snug">
                        {course.title}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenCourse(course.id)}
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 cursor-pointer"
                    >
                      <span>
                        {metrics.completedCount > 0 ||
                        metrics.practicedCount > 0 ||
                        metrics.quizzesTaken > 0
                          ? "Continue Course"
                          : "Start Course"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Four Clear Progress Columns: Lessons, Practice, Quizzes, Final Exam */}
                  <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Lessons Progress */}
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">Lessons</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {metrics.lessonPct}%
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-blue-700 transition-all duration-200"
                          style={{ width: `${metrics.lessonPct}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 tabular-nums">
                        {metrics.completedCount} of {metrics.totalLessons} completed
                      </p>
                    </div>

                    {/* Practice Progress */}
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          Practice Exercises
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {metrics.practicePct}%
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-emerald-600 transition-all duration-200"
                          style={{ width: `${metrics.practicePct}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 tabular-nums">
                        {metrics.practicedCount} of {metrics.totalLessons} completed
                        {metrics.evaluatedCount > 0
                          ? ` · ${metrics.evaluatedCount} AI-reviewed`
                          : ""}
                      </p>
                    </div>

                    {/* Quiz Progress */}
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">Lesson Quizzes</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {metrics.quizAvgPct !== null
                            ? `Avg ${metrics.quizAvgPct}%`
                            : "—"}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-slate-800 transition-all duration-200"
                          style={{ width: `${metrics.quizPctCompletion}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 tabular-nums">
                        {metrics.quizzesTaken} of {metrics.totalLessons} taken
                        {metrics.quizTotalSum > 0
                          ? ` · ${metrics.quizScoreSum}/${metrics.quizTotalSum} correct`
                          : ""}
                      </p>
                    </div>

                    {/* Final Course Exam Status */}
                    <div
                      className={`rounded-lg border p-4 ${
                        examResult
                          ? examPassed
                            ? "border-emerald-200 bg-emerald-50/60"
                            : "border-red-200 bg-red-50/60"
                          : "border-slate-100 bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          Final Course Exam
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                            examResult
                              ? examPassed
                                ? "text-emerald-700"
                                : "text-red-700"
                              : metrics.allLessonsCompleted
                                ? "text-blue-700"
                                : "text-slate-500"
                          }`}
                        >
                          {examResult ? (
                            <>
                              {examPassed ? (
                                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {examPassed ? "Passed" : "Failed"} · {examResult.percentage}%
                              </span>
                            </>
                          ) : metrics.allLessonsCompleted ? (
                            "Ready"
                          ) : (
                            "Locked"
                          )}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full transition-all duration-200 ${
                            examResult
                              ? examPassed
                                ? "bg-emerald-600"
                                : "bg-red-600"
                              : "bg-blue-700"
                          }`}
                          style={{
                            width: `${examResult ? examResult.percentage : 0}%`,
                          }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-slate-600">
                          {examResult
                            ? examPassed
                              ? `${examResult.score}/${examResult.total} correct`
                              : `Below 50% (${examResult.score}/${examResult.total})`
                            : metrics.allLessonsCompleted
                              ? "Pass mark: 50%"
                              : `${metrics.totalLessons - metrics.completedCount} lesson${
                                  metrics.totalLessons - metrics.completedCount === 1
                                    ? ""
                                    : "s"
                                } left`}
                        </span>
                        {(metrics.allLessonsCompleted || examResult) && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCourse(course.id, FINAL_EXAM_LESSON_ID)
                            }
                            className="inline-flex min-h-[44px] items-center px-1 font-semibold text-blue-700 hover:underline cursor-pointer shrink-0"
                          >
                            {examResult
                              ? examPassed
                                ? "Review"
                                : "Retake"
                              : "Take Exam"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Lesson-by-Lesson Breakdown Toggle */}
                  <div className="mt-4 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => toggleCourseBreakdown(course.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {isExpanded
                          ? "Hide lesson breakdown"
                          : `Show lesson-by-lesson breakdown (${metrics.totalLessons} lessons)`}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                        {metrics.allLessons.map(({ moduleIndex, lesson }) => {
                          const lessonDone = course.completedLessonIds.includes(
                            lesson.id
                          );
                          const practice = course.practiceRecords?.[lesson.id];
                          const quiz = course.quizScores?.[lesson.id];
                          const quizPct =
                            quiz && quiz.total > 0
                              ? Math.round((quiz.score / quiz.total) * 100)
                              : null;

                          return (
                            <div
                              key={lesson.id}
                              className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-slate-900 line-clamp-2 sm:truncate">
                                  <span className="font-mono text-xs text-slate-500 mr-2 tabular-nums">
                                    {moduleIndex}.{lesson.lessonIndex}
                                  </span>
                                  {lesson.title}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
                                  <span
                                    className={`inline-flex items-center gap-1 ${
                                      lessonDone
                                        ? "text-emerald-700 font-medium"
                                        : "text-slate-500"
                                    }`}
                                  >
                                    {lessonDone ? (
                                      <CheckCircle2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Circle
                                        className="h-3.5 w-3.5 text-slate-300"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>
                                      Lesson: {lessonDone ? "Completed" : "Not started"}
                                    </span>
                                  </span>

                                  <span
                                    className={
                                      practice
                                        ? "text-blue-700 font-medium"
                                        : "text-slate-500"
                                    }
                                  >
                                    Practice:{" "}
                                    {practice ? practice.status : "Not started"}
                                  </span>

                                  <span
                                    className={
                                      quiz
                                        ? "text-slate-900 font-medium"
                                        : "text-slate-500"
                                    }
                                  >
                                    Quiz:{" "}
                                    {quiz
                                      ? `${quiz.score}/${quiz.total} (${quizPct}%)`
                                      : "Not taken"}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => onOpenCourse(course.id, lesson.id)}
                                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 hover:border-blue-700 hover:text-blue-700 cursor-pointer"
                              >
                                <span>Open</span>
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
