import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Quote,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import type {
  Course,
  CourseExam,
  CourseModule,
  ExamPerformanceReport,
  ExamResult,
  ModuleAssessment,
  QuizRecord,
} from "../types/course";
import { evaluatePracticeExercise, generateExamPerformanceReport } from "../utils/api";
import { getQuizEncouragementQuote } from "../utils/encouragement";

interface ModuleQuizStageProps {
  module: CourseModule;
  quiz: ModuleAssessment;
  existingRecord?: QuizRecord;
  nextLabel: string;
  onSaveRecord: (moduleId: string, record: QuizRecord) => void;
  onContinueNext: () => void;
}

export const ModuleQuizStage: React.FC<ModuleQuizStageProps> = ({
  module,
  quiz,
  existingRecord,
  nextLabel,
  onSaveRecord,
  onContinueNext,
}) => {
  const [answers, setAnswers] = useState<Record<string, number>>(
    existingRecord?.answers ?? {}
  );
  const [submitted, setSubmitted] = useState<boolean>(Boolean(existingRecord));

  useEffect(() => {
    setAnswers(existingRecord?.answers ?? {});
    setSubmitted(Boolean(existingRecord));
  }, [module.id]);

  const total = quiz.questions.length;
  const allAnswered =
    total > 0 && quiz.questions.every((q) => typeof answers[q.id] === "number");

  const score = submitted
    ? quiz.questions.reduce(
        (acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0),
        0
      )
    : 0;
  const passed = score >= quiz.passingScore;

  const handleSubmit = () => {
    const computedScore = quiz.questions.reduce(
      (acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0),
      0
    );
    const record: QuizRecord = {
      score: computedScore,
      total,
      answers,
      submittedAt: new Date().toISOString(),
    };
    setSubmitted(true);
    onSaveRecord(module.id, record);
  };

  const handleRetake = () => {
    setAnswers({});
    setSubmitted(false);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>Module {String(module.index).padStart(2, "0")} Capacity Quiz</span>
              <span aria-hidden="true">·</span>
              <span>{total} Questions</span>
              <span aria-hidden="true">·</span>
              <span>
                Passing Score: {quiz.passingScore}/{total}
              </span>
            </div>
            <h1 className="mt-2 font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl leading-tight">
              {quiz.title}
            </h1>
            <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-600">
              {quiz.instructions}
            </p>
          </div>

          {submitted && (
            <div
              className={`rounded-lg border px-4 py-3 text-left sm:text-right shrink-0 ${
                passed
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              <div className="flex items-center justify-start sm:justify-end gap-1.5 text-xs font-semibold">
                {passed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                )}
                <span>{passed ? "Capacity Verified" : "Review Recommended"}</span>
              </div>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
                {score} / {total}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 space-y-6">
          {quiz.questions.map((q, qIdx) => {
            const chosen = answers[q.id];
            const isCorrect = chosen === q.correctIndex;

            return (
              <div
                key={q.id}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:p-5"
              >
                <p className="text-sm font-semibold text-slate-900">
                  <span className="font-mono text-slate-500 mr-2 tabular-nums">
                    Q{qIdx + 1}.
                  </span>
                  {q.question}
                </p>

                <div className="mt-3 space-y-2">
                  {q.options.map((opt, oIdx) => {
                    const isSelected = chosen === oIdx;
                    const isRightOption = oIdx === q.correctIndex;
                    let optionStyle =
                      "border-slate-200 bg-white text-slate-700 hover:border-slate-300";

                    if (submitted) {
                      if (isRightOption) {
                        optionStyle =
                          "border-emerald-300 bg-emerald-50 text-emerald-950 font-medium";
                      } else if (isSelected && !isRightOption) {
                        optionStyle = "border-red-300 bg-red-50 text-red-950";
                      }
                    } else if (isSelected) {
                      optionStyle =
                        "border-blue-700 bg-blue-50 text-blue-950 font-medium";
                    }

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() =>
                          setAnswers((prev) => ({ ...prev, [q.id]: oIdx }))
                        }
                        className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors ${optionStyle} ${
                          submitted ? "cursor-default" : "cursor-pointer"
                        }`}
                      >
                        <span>{opt}</span>
                        {submitted && isRightOption && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Correct</span>
                          </span>
                        )}
                        {submitted && isSelected && !isRightOption && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Selected</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {submitted && (
                  <div
                    className={`mt-3 rounded-md border px-3.5 py-2.5 text-xs leading-relaxed ${
                      isCorrect
                        ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <span className="font-semibold">
                      {isCorrect ? "Correct — " : "Explanation — "}
                    </span>
                    {q.explanation}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {submitted && (
          <div className="mt-6 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3.5 text-sm text-slate-800">
            <Quote
              className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
              aria-hidden="true"
            />
            <div>
              <p className="text-xs font-semibold text-blue-900">Keep Going</p>
              <p className="mt-0.5 italic text-slate-700">
                “{getQuizEncouragementQuote(module.id, score, total)}”
              </p>
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 sm:gap-4 border-t border-slate-100 pt-6">
          {!submitted ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 w-full sm:w-auto">
              <button
                type="button"
                disabled={!allAnswered}
                onClick={handleSubmit}
                className="min-h-[44px] w-full sm:w-auto rounded-lg bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                Submit Module Quiz
              </button>
              <span className="text-center sm:text-left text-xs text-slate-500 tabular-nums">
                Answered {Object.keys(answers).length} of {total}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retake Module Quiz</span>
            </button>
          )}

          <button
            type="button"
            onClick={onContinueNext}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 cursor-pointer"
          >
            <span>{nextLabel}</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
};

interface FinalCourseExamStageProps {
  course: Course;
  courseId: string;
  courseTitle: string;
  exam: CourseExam;
  existingResult?: ExamResult;
  onSaveResult: (result: ExamResult) => void;
  onCreateAdvancedCourse: (concludedCourse: Course, weakAreas: string[]) => Promise<void>;
  onBackToSyllabus: () => void;
}

function buildFallbackPerformanceReport(params: {
  courseTitle: string;
  courseLevel: string;
  finalScore: number;
  finalTotal: number;
  finalPct: number;
  passed: boolean;
  totalQuizEarned: number;
  totalQuizPossible: number;
  completedQuizCount: number;
  breakdownByModule: { moduleRef: string; correct: number; total: number }[];
  lessonQuizSummary: { lessonTitle: string; score: number; total: number }[];
}): ExamPerformanceReport {
  const quizPct =
    params.totalQuizPossible > 0
      ? Math.round((params.totalQuizEarned / params.totalQuizPossible) * 100)
      : null;

  const standingText =
    params.finalPct >= 85
      ? `demonstrated strong command of the ${params.courseLevel.toLowerCase()} concepts in "${params.courseTitle}"`
      : params.finalPct >= 50
      ? `established a solid passing foundation across "${params.courseTitle}"`
      : `completed the final assessment for "${params.courseTitle}" and now has a clear diagnostic roadmap for targeted review`;

  const quizClause =
    quizPct !== null
      ? ` Across ${params.completedQuizCount} completed lesson quiz${
          params.completedQuizCount === 1 ? "" : "zes"
        }, your cumulative quiz score stands at ${params.totalQuizEarned}/${params.totalQuizPossible} (${quizPct}%).`
      : "";

  const overallStatement = `You earned ${params.finalScore} out of ${params.finalTotal} (${params.finalPct}%) on the final examination and ${standingText}.${quizClause}`;

  const strongAreas = params.breakdownByModule
    .filter((m) => m.total > 0 && m.correct / m.total >= 0.7)
    .map(
      (m) =>
        `Strong accuracy in ${m.moduleRef} (${m.correct}/${m.total} on the final examination).`
    );

  const strongLessons = params.lessonQuizSummary
    .filter((l) => l.total > 0 && l.score / l.total >= 0.75)
    .slice(0, 2)
    .map(
      (l) =>
        `Consistent mastery in "${l.lessonTitle}" (${l.score}/${l.total} on the lesson quiz).`
    );

  const strengths = [...strongAreas, ...strongLessons].slice(0, 4);
  if (strengths.length === 0) {
    strengths.push(
      `Completed the full curriculum sequence and synthesized concepts across all modules in "${params.courseTitle}".`
    );
    if (params.finalScore > 0) {
      strengths.push(
        `Answered ${params.finalScore} comprehensive final exam item${
          params.finalScore === 1 ? "" : "s"
        } accurately under end-of-course assessment conditions.`
      );
    }
  }

  const weakAreas = params.breakdownByModule
    .filter((m) => m.total > 0 && m.correct / m.total < 0.7)
    .map(
      (m) =>
        `${m.moduleRef} (${m.correct}/${m.total} — revisit core definitions and worked examples).`
    );

  const weakLessons = params.lessonQuizSummary
    .filter((l) => l.total > 0 && l.score / l.total < 0.7)
    .slice(0, 2)
    .map(
      (l) =>
        `"${l.lessonTitle}" (${l.score}/${l.total} on the lesson quiz — review key takeaways).`
    );

  const weaknesses = [...weakAreas, ...weakLessons].slice(0, 4);
  if (weaknesses.length === 0) {
    weaknesses.push(
      `No major weak areas detected; challenge yourself with higher-order synthesis and advanced real-world edge cases.`
    );
  }

  const recommendation = params.passed
    ? `You are well-positioned to advance to deeper, specialized topics building on "${params.courseTitle}".`
    : `Review the missed explanations and weaker module sections above, then retake the final exam to strengthen your mastery above the 50% benchmark.`;

  return {
    overallStatement,
    strengths,
    weaknesses,
    recommendation,
    generatedAt: new Date().toISOString(),
  };
}

export const FinalCourseExamStage: React.FC<FinalCourseExamStageProps> = ({
  course,
  courseId,
  courseTitle,
  exam,
  existingResult,
  onSaveResult,
  onCreateAdvancedCourse,
  onBackToSyllabus,
}) => {
  const [answers, setAnswers] = useState<Record<string, number>>(
    existingResult?.answers ?? {}
  );
  const [submitted, setSubmitted] = useState<boolean>(Boolean(existingResult));
  const [performanceReport, setPerformanceReport] = useState<
    ExamPerformanceReport | undefined
  >(existingResult?.performanceReport);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  // Advance-course prompt state
  const [advanceChoice, setAdvanceChoice] = useState<"idle" | "declined">("idle");
  const [isCreatingAdvanced, setIsCreatingAdvanced] = useState(false);
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  // Capstone Synthesis state
  const [capstoneAttempt, setCapstoneAttempt] = useState<string>(
    existingResult?.capstoneAttempt ?? ""
  );
  const [capstoneFeedback, setCapstoneFeedback] = useState(
    existingResult?.capstoneFeedback
  );
  const [isEvaluatingCapstone, setIsEvaluatingCapstone] = useState(false);
  const [capstoneError, setCapstoneError] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  const activeCourseIdRef = useRef(courseId);
  activeCourseIdRef.current = courseId;
  const requestedReportKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setAnswers(existingResult?.answers ?? {});
    setSubmitted(Boolean(existingResult));
    setPerformanceReport(existingResult?.performanceReport);
    setIsGeneratingReport(false);
    setAdvanceChoice("idle");
    setIsCreatingAdvanced(false);
    setAdvanceError(null);
    setCapstoneAttempt(existingResult?.capstoneAttempt ?? "");
    setCapstoneFeedback(existingResult?.capstoneFeedback);
    setIsEvaluatingCapstone(false);
    setCapstoneError(null);
    setShowHint(false);
    setShowSolution(false);
    requestedReportKeyRef.current = null;
  }, [courseId]);

  const total = exam.questions.length;
  const answeredCount = exam.questions.filter(
    (q) => typeof answers[q.id] === "number"
  ).length;
  const allAnswered = total > 0 && answeredCount === total;

  const passingThreshold = 50;

  const score = submitted
    ? exam.questions.reduce(
        (acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0),
        0
      )
    : 0;
  const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
  const passed = percentage >= passingThreshold;

  // Per-module breakdown when submitted
  const breakdownByModule: { moduleRef: string; correct: number; total: number }[] = [];
  if (submitted) {
    const map = new Map<string, { correct: number; total: number }>();
    exam.questions.forEach((q) => {
      const entry = map.get(q.moduleReference) ?? { correct: 0, total: 0 };
      entry.total += 1;
      if (answers[q.id] === q.correctIndex) {
        entry.correct += 1;
      }
      map.set(q.moduleReference, entry);
    });
    map.forEach((val, key) => {
      breakdownByModule.push({ moduleRef: key, ...val });
    });
  }

  // Aggregate lesson & module quiz totals across the course
  const lessonTitleMap = new Map<string, string>();
  course.modules.forEach((mod) => {
    mod.lessons.forEach((les) => {
      lessonTitleMap.set(les.id, les.title);
    });
  });

  const lessonQuizSummary: { lessonTitle: string; score: number; total: number }[] = [];
  let totalQuizEarned = 0;
  let totalQuizPossible = 0;
  let completedQuizCount = 0;

  Object.entries(course.quizScores ?? {}).forEach(([lesId, rec]) => {
    const recTotal = Math.max(0, Number(rec.total) || 0);
    const recScore = Math.max(0, Math.min(recTotal, Number(rec.score) || 0));
    if (recTotal > 0) {
      totalQuizEarned += recScore;
      totalQuizPossible += recTotal;
      completedQuizCount += 1;
      lessonQuizSummary.push({
        lessonTitle: lessonTitleMap.get(lesId) ?? "Lesson Quiz",
        score: recScore,
        total: recTotal,
      });
    }
  });

  Object.entries(course.moduleQuizScores ?? {}).forEach(([modId, rec]) => {
    const recTotal = Math.max(0, Number(rec.total) || 0);
    const recScore = Math.max(0, Math.min(recTotal, Number(rec.score) || 0));
    if (recTotal > 0) {
      totalQuizEarned += recScore;
      totalQuizPossible += recTotal;
      completedQuizCount += 1;
      const modTitle =
        course.modules.find((m) => m.id === modId)?.title ?? "Module Quiz";
      lessonQuizSummary.push({
        lessonTitle: `${modTitle} (Module Quiz)`,
        score: recScore,
        total: recTotal,
      });
    }
  });

  const totalQuizPercentage =
    totalQuizPossible > 0 ? Math.round((totalQuizEarned / totalQuizPossible) * 100) : 0;

  const combinedEarned = totalQuizEarned + score;
  const combinedPossible = totalQuizPossible + total;
  const combinedPercentage =
    combinedPossible > 0 ? Math.round((combinedEarned / combinedPossible) * 100) : percentage;

  const fallbackReport = submitted
    ? buildFallbackPerformanceReport({
        courseTitle,
        courseLevel: course.level,
        finalScore: score,
        finalTotal: total,
        finalPct: percentage,
        passed,
        totalQuizEarned,
        totalQuizPossible,
        completedQuizCount,
        breakdownByModule,
        lessonQuizSummary,
      })
    : undefined;

  const activeReport = performanceReport ?? fallbackReport;

  const requestPerformanceReport = async (
    baseResult: ExamResult,
    computedBreakdown: { moduleRef: string; correct: number; total: number }[]
  ) => {
    const targetCourseId = courseId;
    const missedQuestions = exam.questions
      .filter((q) => baseResult.answers[q.id] !== q.correctIndex)
      .map((q) => ({
        moduleReference: q.moduleReference,
        question: q.question,
      }));

    setIsGeneratingReport(true);
    try {
      const report = await generateExamPerformanceReport({
        courseTitle,
        courseTopic: course.topic,
        courseLevel: course.level,
        finalExamScore: baseResult.score,
        finalExamTotal: baseResult.total,
        finalExamPercentage: baseResult.percentage,
        passed: baseResult.passed,
        totalQuizScore: totalQuizEarned,
        totalQuizPossible,
        moduleBreakdown: computedBreakdown,
        missedQuestions,
        lessonQuizSummary,
      });
      if (activeCourseIdRef.current !== targetCourseId) return;
      setPerformanceReport(report);
      onSaveResult({
        ...baseResult,
        performanceReport: report,
      });
    } catch {
      // Gracefully keep deterministic fallback report when AI report is unavailable
    } finally {
      if (activeCourseIdRef.current === targetCourseId) {
        setIsGeneratingReport(false);
      }
    }
  };

  // Backfill AI performance statement for an existing submitted exam that doesn't have one saved yet
  useEffect(() => {
    if (!submitted || !existingResult || existingResult.performanceReport || performanceReport) {
      return;
    }
    const key = `${courseId}_${existingResult.submittedAt}`;
    if (requestedReportKeyRef.current === key) return;
    requestedReportKeyRef.current = key;
    void requestPerformanceReport(existingResult, breakdownByModule);
  }, [submitted, existingResult?.submittedAt, courseId]);

  const handleSubmitExam = () => {
    const computedScore = exam.questions.reduce(
      (acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0),
      0
    );
    const pct = total > 0 ? Math.round((computedScore / total) * 100) : 0;
    const didPass = pct >= passingThreshold;

    const map = new Map<string, { correct: number; total: number }>();
    exam.questions.forEach((q) => {
      const entry = map.get(q.moduleReference) ?? { correct: 0, total: 0 };
      entry.total += 1;
      if (answers[q.id] === q.correctIndex) {
        entry.correct += 1;
      }
      map.set(q.moduleReference, entry);
    });
    const computedBreakdown: { moduleRef: string; correct: number; total: number }[] = [];
    map.forEach((val, key) => {
      computedBreakdown.push({ moduleRef: key, ...val });
    });

    const result: ExamResult = {
      score: computedScore,
      total,
      percentage: pct,
      passed: didPass,
      answers,
      submittedAt: new Date().toISOString(),
      capstoneAttempt: capstoneAttempt.trim() || undefined,
      capstoneFeedback,
    };
    setPerformanceReport(undefined);
    setAdvanceChoice("idle");
    setAdvanceError(null);
    setSubmitted(true);
    requestedReportKeyRef.current = `${courseId}_${result.submittedAt}`;
    onSaveResult(result);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void requestPerformanceReport(result, computedBreakdown);
  };

  const handleRetakeExam = () => {
    setAnswers({});
    setPerformanceReport(undefined);
    setSubmitted(false);
    setAdvanceChoice("idle");
    setAdvanceError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleAcceptAdvanceCourse = async () => {
    if (isCreatingAdvanced) return;
    setIsCreatingAdvanced(true);
    setAdvanceError(null);
    try {
      await onCreateAdvancedCourse(course, activeReport?.weaknesses ?? []);
    } catch (err) {
      if (activeCourseIdRef.current === courseId) {
        setAdvanceError(
          err instanceof Error
            ? err.message
            : "Could not create the advanced course right now. Please try again."
        );
      }
    } finally {
      if (activeCourseIdRef.current === courseId) {
        setIsCreatingAdvanced(false);
      }
    }
  };

  const handleEvaluateCapstone = async () => {
    if (!capstoneAttempt.trim() || isEvaluatingCapstone) return;
    const targetCourseId = courseId;
    const trimmedAttempt = capstoneAttempt.trim();
    setIsEvaluatingCapstone(true);
    setCapstoneError(null);
    try {
      const feedback = await evaluatePracticeExercise({
        courseTitle,
        lessonTitle: "Comprehensive Final Capstone",
        exercisePrompt: exam.capstonePrompt,
        sampleSolution: exam.capstoneSampleSolution,
        studentAnswer: trimmedAttempt,
      });
      if (activeCourseIdRef.current !== targetCourseId) return;
      setCapstoneFeedback(feedback);
      if (existingResult) {
        onSaveResult({
          ...existingResult,
          capstoneAttempt: trimmedAttempt,
          capstoneFeedback: feedback,
        });
      }
    } catch (err) {
      if (activeCourseIdRef.current !== targetCourseId) return;
      setCapstoneError(
        err instanceof Error
          ? err.message
          : "Unable to evaluate your capstone response right now."
      );
    } finally {
      if (activeCourseIdRef.current === targetCourseId) {
        setIsEvaluatingCapstone(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Exam Header & Results Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>Final Course Examination</span>
              <span aria-hidden="true">·</span>
              <span>{total} Comprehensive Questions</span>
              <span aria-hidden="true">·</span>
              <span>{exam.estimatedMinutes} min</span>
              <span aria-hidden="true">·</span>
              <span>Pass Mark: {passingThreshold}%</span>
            </div>
            <h1 className="mt-2 font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl leading-tight">
              {exam.title}
            </h1>
            <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-600">
              {exam.overview}
            </p>
          </div>

          {submitted && (
            <div
              className={`rounded-lg border px-5 py-3.5 text-left sm:text-right shrink-0 ${
                passed
                  ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                  : "border-red-200 bg-red-50 text-red-950"
              }`}
            >
              <div className="flex items-center justify-start sm:justify-end gap-1.5 text-xs font-semibold">
                {passed ? (
                  <Award className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                )}
                <span>
                  {percentage >= 90
                    ? "Passed with Distinction"
                    : passed
                    ? "Course Passed"
                    : "Course Failed"}
                </span>
              </div>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                {percentage}%
              </p>
              <p className="text-xs text-slate-700 tabular-nums">
                {score} of {total} correct
              </p>
            </div>
          )}
        </div>

        {submitted && !passed && (
          <div className="mt-5 rounded-lg border border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-950">
            <span className="font-semibold">Below 50% Pass Mark: </span>
            You scored {percentage}%, which means you did not pass the course on this attempt.
            Review the explanations and weaker modules below, then retake the final exam when ready.
          </div>
        )}

        {submitted && passed && (
          <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-950">
            <span className="font-semibold">Congratulations: </span>
            You scored {percentage}% and passed the final examination for {courseTitle}.
          </div>
        )}

        {/* Total Quiz Score & Academic Performance Statement */}
        {submitted && activeReport && (
          <div className="mt-6 space-y-5 border-b border-slate-100 pb-6">
            {/* Score Summary Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4">
                <p className="text-xs font-semibold text-blue-900">
                  Total Quiz Score
                </p>
                {totalQuizPossible > 0 ? (
                  <>
                    <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                      {totalQuizEarned} / {totalQuizPossible}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                      {totalQuizPercentage}% across {completedQuizCount} quiz
                      {completedQuizCount === 1 ? "" : "zes"}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 font-mono text-xl font-semibold text-slate-900">
                      0 / 0
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      No lesson quizzes recorded yet
                    </p>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">
                  Final Exam Score
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  {score} / {total}
                </p>
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                  {percentage}% · {passed ? "Passed" : "Below 50% pass mark"}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">
                  Combined Course Score
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  {combinedEarned} / {combinedPossible}
                </p>
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                  {combinedPercentage}% overall assessment accuracy
                </p>
              </div>
            </div>

            {/* Formal Performance Statement */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GraduationCap
                    className="h-4 w-4 text-blue-700"
                    aria-hidden="true"
                  />
                  <h2 className="font-editorial text-lg font-semibold text-slate-900">
                    Academic Performance Statement
                  </h2>
                </div>
                {isGeneratingReport && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Tailoring evaluation...</span>
                  </span>
                )}
              </div>

              <p className="max-w-[72ch] text-sm leading-relaxed text-slate-700">
                {activeReport.overallStatement}
              </p>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-emerald-200 bg-white p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                    <TrendingUp
                      className="h-4 w-4 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>Where You Did Well</span>
                  </div>
                  <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-700">
                    {activeReport.strengths.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-amber-200 bg-white p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                    <Target
                      className="h-4 w-4 text-amber-700"
                      aria-hidden="true"
                    />
                    <span>Areas of Weakness to Strengthen</span>
                  </div>
                  <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-700">
                    {activeReport.weaknesses.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-700">
                <span className="font-semibold text-slate-900">
                  Instructor Recommendation:{" "}
                </span>
                {activeReport.recommendation}
              </div>
            </div>

            {/* Prompt: Advance More on This Course */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 sm:p-5">
              {advanceChoice === "idle" ? (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-blue-800">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Next Step</span>
                    </div>
                    <h3 className="mt-1 font-editorial text-lg font-semibold text-slate-900">
                      Do you want to advance more on this course?
                    </h3>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-600">
                      Select Yes to build a new advanced-level course tailored to continue
                      from “{courseTitle}” while reinforcing any weaker areas.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={isCreatingAdvanced}
                      onClick={handleAcceptAdvanceCourse}
                      className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-blue-400 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isCreatingAdvanced ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Creating Advanced Course...</span>
                        </>
                      ) : (
                        <>
                          <span>Yes, Create Advanced Course</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isCreatingAdvanced}
                      onClick={() => setAdvanceChoice("declined")}
                      className="min-h-[44px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      No, Not Now
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-700">
                    You can continue reviewing this course or create an advanced continuation
                    anytime.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAdvanceChoice("idle")}
                    className="inline-flex min-h-[44px] items-center text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Create Advanced Course Instead
                  </button>
                </div>
              )}

              {advanceError && (
                <div
                  role="alert"
                  className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                >
                  {advanceError}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Per-Module Breakdown */}
        {submitted && breakdownByModule.length > 0 && (
          <div className="mt-6 border-b border-slate-100 pb-6">
            <h2 className="text-xs font-semibold text-slate-900">
              Performance by Curriculum Area
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {breakdownByModule.map((item) => (
                <div
                  key={item.moduleRef}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-medium text-slate-800 truncate pr-2">
                    {item.moduleRef}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                    {item.correct}/{item.total}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Exam Questions */}
        <div className="mt-6 space-y-6">
          {exam.questions.map((q, qIdx) => {
            const chosen = answers[q.id];
            const isCorrect = chosen === q.correctIndex;

            return (
              <div
                key={q.id}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                    Question {qIdx + 1} of {total}
                  </span>
                  <span className="text-xs text-slate-500">{q.moduleReference}</span>
                </div>
                <p className="text-sm font-semibold text-slate-900 leading-relaxed">
                  {q.question}
                </p>

                <div className="mt-3.5 space-y-2">
                  {q.options.map((opt, oIdx) => {
                    const isSelected = chosen === oIdx;
                    const isRightOption = oIdx === q.correctIndex;
                    let optionStyle =
                      "border-slate-200 bg-white text-slate-700 hover:border-slate-300";

                    if (submitted) {
                      if (isRightOption) {
                        optionStyle =
                          "border-emerald-300 bg-emerald-50 text-emerald-950 font-medium";
                      } else if (isSelected && !isRightOption) {
                        optionStyle = "border-red-300 bg-red-50 text-red-950";
                      }
                    } else if (isSelected) {
                      optionStyle =
                        "border-blue-700 bg-blue-50 text-blue-950 font-medium";
                    }

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() =>
                          setAnswers((prev) => ({ ...prev, [q.id]: oIdx }))
                        }
                        className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors ${optionStyle} ${
                          submitted ? "cursor-default" : "cursor-pointer"
                        }`}
                      >
                        <span>{opt}</span>
                        {submitted && isRightOption && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Correct</span>
                          </span>
                        )}
                        {submitted && isSelected && !isRightOption && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0">
                            <AlertCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Selected</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {submitted && (
                  <div
                    className={`mt-3 rounded-md border px-3.5 py-2.5 text-xs leading-relaxed ${
                      isCorrect
                        ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <span className="font-semibold">
                      {isCorrect ? "Correct — " : "Explanation — "}
                    </span>
                    {q.explanation}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {submitted && (
          <div className="mt-6 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3.5 text-sm text-slate-800">
            <Quote
              className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
              aria-hidden="true"
            />
            <div>
              <p className="text-xs font-semibold text-blue-900">Keep Going</p>
              <p className="mt-0.5 italic text-slate-700">
                “{getQuizEncouragementQuote(courseId, score, total)}”
              </p>
            </div>
          </div>
        )}

        {/* Submit / Retake Controls */}
        <div className="mt-8 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 sm:gap-4 border-t border-slate-100 pt-6">
          {!submitted ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 w-full sm:w-auto">
              <button
                type="button"
                disabled={!allAnswered}
                onClick={handleSubmitExam}
                className="min-h-[44px] w-full sm:w-auto rounded-lg bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                Submit Final Examination
              </button>
              <span className="text-center sm:text-left text-xs text-slate-500 tabular-nums">
                Answered {answeredCount} of {total}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleRetakeExam}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retake Final Exam</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToSyllabus}
            className="min-h-[44px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Return to Syllabus Overview
          </button>
        </div>
      </section>

      {/* Integrative Capstone Synthesis Prompt */}
      {exam.capstonePrompt && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
          <p className="text-xs font-medium text-slate-500">
            Optional Capstone Synthesis
          </p>
          <h2 className="mt-1 font-editorial text-xl font-semibold text-slate-900">
            Cross-Module Written Challenge
          </h2>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-700">
            {exam.capstonePrompt}
          </p>

          <div className="mt-4">
            <label
              htmlFor="final-capstone-input"
              className="block text-xs font-medium text-slate-600 mb-2"
            >
              Your Integrative Analysis
            </label>
            <textarea
              id="final-capstone-input"
              rows={5}
              maxLength={4000}
              value={capstoneAttempt}
              onChange={(e) =>
                setCapstoneAttempt(
                  e.target.value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
                )
              }
              placeholder="Synthesize concepts from across the course modules here for instructor evaluation..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-slate-400">
              Capstone drafts are evaluated by AI for feedback — avoid sharing sensitive personal details.
            </p>
          </div>

          <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleEvaluateCapstone}
              disabled={isEvaluatingCapstone || capstoneAttempt.trim().length < 5}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
            >
              {isEvaluatingCapstone ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Evaluating...</span>
                </>
              ) : (
                <span>Get Instructor Evaluation</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowHint((prev) => !prev)}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {showHint ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{showHint ? "Hide Hint" : "Show Hint"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSolution((prev) => !prev)}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {showSolution ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{showSolution ? "Hide Reference Solution" : "View Reference Solution"}</span>
            </button>
          </div>

          {capstoneError && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
            >
              {capstoneError}
            </div>
          )}

          {capstoneFeedback && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-800">
                <CheckCircle2 className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <span>Evaluation: {capstoneFeedback.status}</span>
              </div>
              <p className="text-sm text-slate-700">
                <span className="font-semibold text-slate-900">Strengths: </span>
                {capstoneFeedback.strengths}
              </p>
              <p className="text-sm text-slate-700">
                <span className="font-semibold text-slate-900">To Refine: </span>
                {capstoneFeedback.improvements}
              </p>
              <p className="text-sm text-slate-700">
                <span className="font-semibold text-slate-900">Next Step: </span>
                {capstoneFeedback.nextStep}
              </p>
            </div>
          )}

          {showHint && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <span className="font-semibold text-slate-900">Hint: </span>
              {exam.capstoneHint}
            </div>
          )}

          {showSolution && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900 mb-1">Reference Solution</p>
              <p className="leading-relaxed whitespace-pre-line">
                {exam.capstoneSampleSolution}
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
