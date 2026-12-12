import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Quote,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import type {
  CourseDiscipline,
  CourseLevel,
  CourseVisual,
  ExamTrack,
  LessonOutline,
  PracticeRecord,
  QuizRecord,
} from "../types/course";
import {
  evaluatePracticeExercise,
  generateLearningVisual,
  type ExerciseFeedback,
} from "../utils/api";
import { cacheRasterVisual, loadCachedRasterVisual } from "../utils/visualCache";
import { getQuizEncouragementQuote } from "../utils/encouragement";
import { CourseVisualStage } from "./CourseVisualStage";
import { InteractiveConceptExplorer } from "./InteractiveConceptExplorer";

type LessonMode = "guide" | "flashcards" | "practice";

interface LessonStageProps {
  courseId: string;
  courseTitle: string;
  courseTopic: string;
  courseLevel: CourseLevel;
  courseDiscipline?: CourseDiscipline;
  examTrack?: ExamTrack;
  moduleTitle: string;
  lesson: LessonOutline;
  isCompleted: boolean;
  isCourseCompleted?: boolean;
  quizRecord?: QuizRecord;
  practiceRecord?: PracticeRecord;
  noteValue: string;
  onSaveNote: (lessonId: string, note: string) => void;
  onSaveLessonVisual: (
    courseId: string,
    lessonId: string,
    visual: CourseVisual
  ) => void;
  onToggleComplete: (lessonId: string) => void;
  onSaveQuizRecord: (lessonId: string, record: QuizRecord) => void;
  onSavePracticeRecord: (lessonId: string, record: PracticeRecord) => void;
  onTeachFurther?: () => Promise<{
    addedSectionsCount: number;
    addedQuizCount: number;
  }>;
  onPrevLesson?: () => void;
  onNextLesson?: () => void;
  onOpenFinalExam?: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

export const LessonStage: React.FC<LessonStageProps> = ({
  courseId,
  courseTitle,
  courseTopic,
  courseLevel,
  courseDiscipline,
  examTrack,
  moduleTitle,
  lesson,
  isCompleted,
  isCourseCompleted = false,
  quizRecord,
  practiceRecord,
  noteValue,
  onSaveNote,
  onSaveLessonVisual,
  onToggleComplete,
  onSaveQuizRecord,
  onSavePracticeRecord,
  onTeachFurther,
  onPrevLesson,
  onNextLesson,
  onOpenFinalExam,
  hasPrev,
  hasNext,
}) => {
  const content = lesson.content;
  const [mode, setMode] = useState<LessonMode>("guide");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Flashcards state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Practice exercise state
  const [studentAnswer, setStudentAnswer] = useState(practiceRecord?.attempt ?? "");
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalFeedback, setEvalFeedback] = useState<ExerciseFeedback | null>(
    practiceRecord?.feedback ?? null
  );

  // Quiz state
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>(
    quizRecord?.answers ?? {}
  );
  const [quizSubmitted, setQuizSubmitted] = useState(Boolean(quizRecord));
  const [quizIncompletePrompt, setQuizIncompletePrompt] = useState<string | null>(null);
  const [showQuizRequiredModal, setShowQuizRequiredModal] = useState(false);
  const [practiceSavedNotice, setPracticeSavedNotice] = useState(false);

  // Teach Further state
  const [isTeachingFurther, setIsTeachingFurther] = useState(false);
  const [teachFurtherError, setTeachFurtherError] = useState<string | null>(null);
  const [newlyAddedFromIndex, setNewlyAddedFromIndex] = useState<number | null>(null);

  const userTouchedPracticeRef = useRef(false);
  const userTouchedQuizRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quizScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sectionRefs = useRef<Record<number, HTMLElement | null>>({});
  const newSectionRef = useRef<HTMLElement | null>(null);
  const quizSectionRef = useRef<HTMLElement | null>(null);
  const activeLessonIdRef = useRef(lesson.id);
  activeLessonIdRef.current = lesson.id;

  // Lesson visual state
  const [isGeneratingVisual, setIsGeneratingVisual] = useState(false);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [cachedRasterUrl, setCachedRasterUrl] = useState<string | null>(null);
  const autoRequestedVisualRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (quizScrollTimerRef.current) clearTimeout(quizScrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showQuizRequiredModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowQuizRequiredModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showQuizRequiredModal]);

  // Reset transient UI state when switching lessons
  useEffect(() => {
    userTouchedPracticeRef.current = false;
    userTouchedQuizRef.current = false;
    setMode("guide");
    setCardIndex(0);
    setIsFlipped(false);
    setStudentAnswer(practiceRecord?.attempt ?? "");
    setShowHint(false);
    setShowSolution(false);
    setEvalError(null);
    setEvalFeedback(practiceRecord?.feedback ?? null);
    setPracticeSavedNotice(false);
    const currentQuizLen = Array.isArray(lesson.content?.quiz)
      ? lesson.content.quiz.length
      : 0;
    setSelectedAnswers(quizRecord?.answers ?? {});
    setQuizSubmitted(Boolean(quizRecord && quizRecord.total >= currentQuizLen));
    setQuizIncompletePrompt(null);
    setShowQuizRequiredModal(false);
    setIsTeachingFurther(false);
    setTeachFurtherError(null);
    setNewlyAddedFromIndex(null);
    setIsGeneratingVisual(false);
    setVisualError(null);
    setCachedRasterUrl(null);
  }, [lesson.id]);

  // Hydrate late-arriving cloud records if the user has not interacted yet
  useEffect(() => {
    if (!userTouchedPracticeRef.current && practiceRecord) {
      setStudentAnswer((prev) => (prev === "" ? practiceRecord.attempt ?? "" : prev));
      setEvalFeedback((prev) => prev ?? practiceRecord.feedback ?? null);
    }
    const currentQuizLen = Array.isArray(lesson.content?.quiz)
      ? lesson.content.quiz.length
      : 0;
    if (
      !userTouchedQuizRef.current &&
      quizRecord &&
      quizRecord.total >= currentQuizLen &&
      !quizSubmitted
    ) {
      setSelectedAnswers(quizRecord.answers ?? {});
      setQuizSubmitted(true);
    }
  }, [lesson.id, lesson.content?.quiz?.length, practiceRecord, quizRecord, quizSubmitted]);

  const handleGenerateVisual = async () => {
    const targetCourseId = courseId;
    const targetLessonId = lesson.id;
    setIsGeneratingVisual(true);
    setVisualError(null);
    try {
      const visual = await generateLearningVisual({
        scope: "lesson",
        courseTitle,
        courseTopic,
        courseLevel,
        discipline: courseDiscipline,
        examTrack,
        moduleTitle,
        lessonTitle: lesson.title,
        lessonSummary: lesson.summary,
        keyConcepts: lesson.keyConcepts,
      });
      if (visual.imageDataUrl) {
        void cacheRasterVisual(`${targetCourseId}:${targetLessonId}`, visual.imageDataUrl);
        if (activeLessonIdRef.current === targetLessonId) {
          setCachedRasterUrl(visual.imageDataUrl);
        }
      }
      onSaveLessonVisual(targetCourseId, targetLessonId, visual);
    } catch (err) {
      if (activeLessonIdRef.current === targetLessonId) {
        setVisualError(
          err instanceof Error
            ? err.message
            : "Could not create a visual illustration for this lesson."
        );
      }
    } finally {
      if (activeLessonIdRef.current === targetLessonId) {
        setIsGeneratingVisual(false);
      }
    }
  };

  useEffect(() => {
    if (!content) return;
    let cancelled = false;
    if (content.visual?.source === "openai" && !content.visual.imageDataUrl) {
      void loadCachedRasterVisual(`${courseId}:${lesson.id}`).then((url) => {
        if (!cancelled && url) setCachedRasterUrl(url);
      });
    }
    if (!content.visual && !autoRequestedVisualRef.current.has(lesson.id)) {
      autoRequestedVisualRef.current.add(lesson.id);
      void handleGenerateVisual();
    }
    return () => {
      cancelled = true;
    };
  }, [courseId, lesson.id, Boolean(content), Boolean(content?.visual)]);

  if (!content) return null;

  const sections = Array.isArray(content.sections) ? content.sections : [];
  const conceptNodes = Array.isArray(content.conceptNodes) ? content.conceptNodes : [];
  const caseStudy = content.caseStudy ?? {
    title: "Applied Case Study",
    scenario: lesson.summary,
    takeaway: content.learningObjective,
  };
  const practiceExercise = content.practiceExercise ?? {
    prompt: "Summarize the core principles from this lesson in your own words.",
    hint: "Focus on the main definitions and worked examples above.",
    sampleSolution: content.learningObjective,
  };
  const quiz = Array.isArray(content.quiz) ? content.quiz : [];

  const handleTeachFurtherClick = async () => {
    if (!onTeachFurther || isTeachingFurther) return;
    const targetLessonId = lesson.id;
    const startIndex = sections.length;
    setIsTeachingFurther(true);
    setTeachFurtherError(null);
    try {
      await onTeachFurther();
      if (activeLessonIdRef.current !== targetLessonId) return;
      userTouchedQuizRef.current = true;
      setQuizSubmitted(false);
      setQuizIncompletePrompt(null);
      setNewlyAddedFromIndex(startIndex);
      setTimeout(() => {
        newSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    } catch (err) {
      if (activeLessonIdRef.current === targetLessonId) {
        setTeachFurtherError(
          err instanceof Error
            ? err.message
            : "Could not load deeper teaching right now. Please try again."
        );
      }
    } finally {
      if (activeLessonIdRef.current === targetLessonId) {
        setIsTeachingFurther(false);
      }
    }
  };

  const handleCopySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleEvaluateExercise = async () => {
    if (!studentAnswer.trim() || isEvaluating) return;
    userTouchedPracticeRef.current = true;
    setIsEvaluating(true);
    setEvalError(null);
    try {
      const feedback = await evaluatePracticeExercise({
        courseTitle,
        lessonTitle: lesson.title,
        exercisePrompt: practiceExercise.prompt,
        sampleSolution: practiceExercise.sampleSolution,
        studentAnswer: studentAnswer.trim(),
      });
      setEvalFeedback(feedback);
      onSavePracticeRecord(lesson.id, {
        attempt: studentAnswer.trim(),
        status: feedback.status,
        feedback,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setEvalError(
        err instanceof Error ? err.message : "Could not evaluate your exercise right now."
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleSavePracticeAttempt = () => {
    userTouchedPracticeRef.current = true;
    const trimmedAttempt = studentAnswer.trim();
    const matchesExistingFeedback =
      Boolean(practiceRecord?.feedback) &&
      trimmedAttempt === (practiceRecord?.attempt ?? "").trim();
    const nextFeedback = matchesExistingFeedback ? practiceRecord?.feedback : undefined;
    if (!matchesExistingFeedback) {
      setEvalFeedback(null);
    }
    onSavePracticeRecord(lesson.id, {
      attempt: trimmedAttempt,
      status: matchesExistingFeedback && practiceRecord ? practiceRecord.status : "Completed",
      feedback: nextFeedback,
      updatedAt: new Date().toISOString(),
    });
    setPracticeSavedNotice(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setPracticeSavedNotice(false), 2000);
  };

  const handleSubmitQuiz = () => {
    userTouchedQuizRef.current = true;
    const total = quiz.length;
    let score = 0;
    quiz.forEach((q) => {
      if (selectedAnswers[q.id] === q.correctIndex) {
        score += 1;
      }
    });
    const record: QuizRecord = {
      score,
      total,
      answers: selectedAnswers,
      submittedAt: new Date().toISOString(),
    };
    setQuizSubmitted(true);
    setQuizIncompletePrompt(null);
    onSaveQuizRecord(lesson.id, record);
    if (!isCompleted) {
      onToggleComplete(lesson.id);
    }
  };

  const handleRetakeQuiz = () => {
    userTouchedQuizRef.current = true;
    setSelectedAnswers({});
    setQuizSubmitted(false);
    setQuizIncompletePrompt(null);
  };

  const handleNextLessonClick = () => {
    if (quiz.length > 0 && (!quizSubmitted || !allQuestionsAnswered)) {
      setQuizIncompletePrompt(
        "Finish up your quiz before you can move to next lesson"
      );
      return;
    }
    setQuizIncompletePrompt(null);
    onNextLesson?.();
  };

  const flashcards = Array.isArray(content.flashcards) ? content.flashcards : [];
  const activeCard = flashcards[Math.min(cardIndex, Math.max(0, flashcards.length - 1))];
  const allQuestionsAnswered =
    quiz.length > 0 &&
    quiz.every((q) => typeof selectedAnswers[q.id] === "number");
  const hasCompletedLessonQuiz =
    quiz.length === 0 ||
    (quizSubmitted && allQuestionsAnswered) ||
    Boolean(quizRecord && quizRecord.total >= quiz.length);

  const handleToggleCompleteClick = () => {
    if (!isCompleted && !hasCompletedLessonQuiz) {
      setShowQuizRequiredModal(true);
      return;
    }
    onToggleComplete(lesson.id);
  };

  const handleGoToCourseQuiz = () => {
    setShowQuizRequiredModal(false);
    setMode("practice");
    if (quizScrollTimerRef.current) clearTimeout(quizScrollTimerRef.current);
    quizScrollTimerRef.current = setTimeout(() => {
      quizSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 90);
  };

  const quizScore = quizSubmitted
    ? quiz.reduce(
        (acc, q) => acc + (selectedAnswers[q.id] === q.correctIndex ? 1 : 0),
        0
      )
    : 0;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Lesson Header Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-5 sm:pb-6 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>
                Module {lesson.moduleIndex} · Lesson {lesson.moduleIndex}.{lesson.lessonIndex}
              </span>
              <span aria-hidden="true">·</span>
              <span>{moduleTitle}</span>
              <span aria-hidden="true">·</span>
              <span>{content.estimatedMinutes || lesson.durationMinutes || 20} min study</span>
            </div>
            <h1 className="mt-2 font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl leading-tight">
              {lesson.title}
            </h1>
            <p className="mt-3 max-w-[68ch] text-sm leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-800">Learning Objective: </span>
              {content.learningObjective || lesson.summary}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleCompleteClick}
            className={`min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isCompleted
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <CheckCircle2
              className={`h-4 w-4 ${isCompleted ? "text-emerald-700" : "text-slate-400"}`}
              aria-hidden="true"
            />
            <span>{isCompleted ? "Completed" : "Mark Complete"}</span>
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mt-4 sm:mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
          <div
            role="tablist"
            aria-label="Lesson learning modes"
            className="grid w-full grid-cols-3 rounded-lg bg-slate-100 p-1 sm:inline-flex sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "guide"}
              onClick={() => setMode("guide")}
              className={`min-h-[42px] sm:min-h-0 rounded-md px-2 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mode === "guide"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">1. Lesson</span>
              <span className="hidden sm:inline">1. Structured Lesson</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "flashcards"}
              onClick={() => setMode("flashcards")}
              className={`min-h-[42px] sm:min-h-0 rounded-md px-2 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                mode === "flashcards"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">2. Recall ({flashcards.length})</span>
              <span className="hidden sm:inline">2. Active Recall ({flashcards.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "practice"}
              onClick={() => setMode("practice")}
              className={`min-h-[42px] sm:min-h-0 rounded-md px-2 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                mode === "practice"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">3. Practice ({quiz.length})</span>
              <span className="hidden sm:inline">3. Practice &amp; Assessment ({quiz.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{courseLevel}</span>
            {practiceRecord && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-blue-700">
                  Practice: {practiceRecord.status}
                </span>
              </>
            )}
            {quizRecord && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700 tabular-nums">
                  Quiz Score: {quizRecord.score}/{quizRecord.total}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mode 1: Structured Lesson Prose, Visual Illustration, Worked Demonstrations, Terminology & Case Study */}
      {mode === "guide" && (
        <div className="space-y-5 sm:space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8 space-y-7 sm:space-y-8">
            {(content.openingDefinition || content.priorKnowledgeBridge || sections.length > 0) && (
              <div className="space-y-5">
                {content.openingDefinition && (
                  <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-4 sm:p-5">
                    <p className="text-xs font-semibold text-blue-800">
                      Foundational Definition
                    </p>
                    <p className="mt-1.5 max-w-[68ch] text-[15px] leading-[1.7] text-slate-800">
                      {content.openingDefinition}
                    </p>
                  </div>
                )}

                {content.priorKnowledgeBridge && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                    <p className="text-xs font-semibold text-slate-700">
                      Context & Academic Relevance
                    </p>
                    <p className="mt-1.5 max-w-[68ch] text-sm leading-relaxed text-slate-700">
                      {content.priorKnowledgeBridge}
                    </p>
                  </div>
                )}

                {sections.length > 0 && (
                  <nav aria-label="Lesson instructional outline" className="border-t border-slate-100 pt-4">
                    <p className="text-xs font-semibold text-slate-600">
                      Lesson Outline
                    </p>
                    <ol className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {sections.map((sec, idx) => (
                        <li key={sec.heading || idx}>
                          <button
                            type="button"
                            onClick={() =>
                              sectionRefs.current[idx]?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                              })
                            }
                            className="min-h-[44px] flex w-full items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-xs text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-900 cursor-pointer"
                          >
                            <span className="font-mono font-semibold text-blue-700 tabular-nums shrink-0">
                              {String(idx + 1).padStart(2, "0")}.
                            </span>
                            <span className="font-medium leading-snug line-clamp-2">
                              {sec.heading}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </nav>
                )}
              </div>
            )}

            <CourseVisualStage
              figureLabel={`Visual Guide · Lesson ${lesson.moduleIndex}.${lesson.lessonIndex}`}
              subjectTitle={lesson.title}
              visual={content.visual}
              cachedRasterUrl={cachedRasterUrl}
              isLoading={isGeneratingVisual}
              error={visualError}
              onRegenerate={handleGenerateVisual}
            />

            {sections.map((section, idx) => {
              const workedLines = (section.workedExample ?? "")
                .split(/\n+/)
                .map((l) => l.trim())
                .filter(Boolean);

              return (
                <section
                  key={section.heading || idx}
                  ref={(el) => {
                    sectionRefs.current[idx] = el;
                    if (newlyAddedFromIndex === idx) {
                      newSectionRef.current = el;
                    }
                  }}
                  className={
                    idx > 0 || content.openingDefinition || content.priorKnowledgeBridge
                      ? "border-t border-slate-100 pt-8"
                      : ""
                  }
                >
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, "0")}.
                    </span>
                    <h2 className="font-editorial text-xl font-semibold text-slate-900">
                      {section.heading}
                    </h2>
                  </div>

                  <div className="mt-3.5 max-w-[68ch] space-y-4 text-[15px] leading-[1.72] text-slate-700">
                    {(section.content ?? "")
                      .split(/\n{2,}/)
                      .filter((p) => p.trim().length > 0)
                      .map((para, pIdx) => (
                        <p key={pIdx}>{para.trim()}</p>
                      ))}
                  </div>

                  {section.codeOrFormula && (
                    <div className="mt-5 overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-100">
                      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs text-slate-400">
                        <span className="font-mono">
                          {section.codeOrFormula.label} · {section.codeOrFormula.language}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopySnippet(
                              `sec_${idx}`,
                              section.codeOrFormula?.snippet ?? ""
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                        >
                          {copiedKey === `sec_${idx}` ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-100">
                        <code>{section.codeOrFormula.snippet}</code>
                      </pre>
                    </div>
                  )}

                  {workedLines.length > 0 && (
                    <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 text-sm text-slate-700">
                      <p className="text-xs font-semibold text-blue-800 mb-2">
                        Worked Demonstration (Step-by-Step)
                      </p>
                      <div className="space-y-1.5 leading-relaxed">
                        {workedLines.map((line, lIdx) => {
                          const labeledMatch = line.match(
                            /^(Given|Approach|Method|Step-by-Step Resolution|Solution|Verification|Result):\s*(.+)$/i
                          );
                          if (labeledMatch) {
                            return (
                              <p key={lIdx}>
                                <span className="font-semibold text-slate-900">
                                  {labeledMatch[1]}:{" "}
                                </span>
                                <span>{labeledMatch[2]}</span>
                              </p>
                            );
                          }
                          return <p key={lIdx}>{line}</p>;
                        })}
                      </div>
                    </div>
                  )}

                  {section.commonMistake && (
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm text-amber-950">
                      <span className="font-semibold">Common Misconception & Correction: </span>
                      {section.commonMistake}
                    </div>
                  )}

                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    <span className="font-semibold text-slate-900">Core Principle: </span>
                    {section.keyInsight}
                  </div>
                </section>
              );
            })}

            {Array.isArray(content.keyTerminology) && content.keyTerminology.length > 0 && (
              <section className="border-t border-slate-200 pt-7">
                <h3 className="text-sm font-semibold text-slate-900">
                  Core Terminology
                </h3>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                  {content.keyTerminology.map((entry, tIdx) => (
                    <div
                      key={tIdx}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5"
                    >
                      <dt className="text-xs font-semibold text-slate-900">
                        {entry.term}
                      </dt>
                      <dd className="mt-1 text-xs leading-relaxed text-slate-700">
                        {entry.definition}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {Array.isArray(content.keyFactsSummary) && content.keyFactsSummary.length > 0 && (
              <section className="border-t border-slate-200 pt-7">
                <h3 className="text-sm font-semibold text-slate-900">
                  Verified Principles & Core Rules
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-slate-700">
                  {content.keyFactsSummary.map((fact, fIdx) => (
                    <li
                      key={fIdx}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                        aria-hidden="true"
                      />
                      <span>{fact}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Interactive Concept Explorer */}
          <InteractiveConceptExplorer
            key={lesson.id}
            title={content.conceptMapTitle || "Key Concepts"}
            nodes={conceptNodes}
          />

          {/* Case Study */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
            <p className="text-xs font-medium text-slate-500">Applied Case Study</p>
            <h3 className="mt-1 font-editorial text-xl font-semibold text-slate-900">
              {caseStudy.title}
            </h3>
            <p className="mt-3 max-w-[68ch] text-[15px] leading-relaxed text-slate-700">
              {caseStudy.scenario}
            </p>
            <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-slate-800">
              <span className="font-semibold text-blue-900">Takeaway: </span>
              {caseStudy.takeaway}
            </div>
          </section>

          {/* Personal Lesson Notes */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`notes-${lesson.id}`}
                className="text-sm font-semibold text-slate-900"
              >
                Personal Study Notes
              </label>
              <span className="text-xs text-slate-500">Saved automatically to your library</span>
            </div>
            <textarea
              id={`notes-${lesson.id}`}
              rows={3}
              maxLength={5000}
              value={noteValue}
              onChange={(e) =>
                onSaveNote(
                  lesson.id,
                  e.target.value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
                )
              }
              placeholder="Jot down mental models, questions, or takeaways from this lesson..."
              className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </section>

          <div className="space-y-3">
            {teachFurtherError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
              >
                <AlertCircle
                  className="h-4 w-4 shrink-0 text-red-700"
                  aria-hidden="true"
                />
                <span>{teachFurtherError}</span>
              </div>
            )}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center sm:justify-end gap-2.5 sm:gap-3">
              {onTeachFurther && (
                <button
                  type="button"
                  disabled={isTeachingFurther}
                  onClick={handleTeachFurtherClick}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-5 py-2.5 text-sm font-semibold text-blue-800 transition-colors hover:bg-blue-100 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isTeachingFurther ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Teaching Further...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Teach Further</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode("flashcards")}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
              >
                <span>Continue to Active Recall</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: Active Recall Flashcards */}
      {mode === "flashcards" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
          <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-editorial text-xl font-semibold text-slate-900">
                Active Recall Deck
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Recall the definition and an example before flipping the card.
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-slate-600 tabular-nums">
              {flashcards.length > 0
                ? `Card ${cardIndex + 1} of ${flashcards.length}`
                : "No flashcards"}
            </span>
          </div>

          {!activeCard ? (
            <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-6 sm:p-8 text-center">
              <p className="text-sm text-slate-600">
                No flashcards available for this lesson.
              </p>
              <button
                type="button"
                onClick={() => setMode("practice")}
                className="min-h-[44px] mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <span>Proceed to Practice &amp; Assessment</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="mt-5 sm:mt-6">
              <button
                type="button"
                onClick={() => setIsFlipped((prev) => !prev)}
                className="w-full min-h-[210px] sm:min-h-[240px] rounded-xl border border-slate-200 bg-slate-50 p-5 sm:p-8 text-left transition-colors duration-150 hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{isFlipped ? "Definition & Example" : "Concept Prompt"}</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-blue-700 shrink-0">
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isFlipped ? "Show Prompt" : "Reveal Answer"}</span>
                  </span>
                </div>

                {!isFlipped ? (
                  <div className="my-auto py-5 sm:py-6">
                    <p className="font-editorial text-xl sm:text-2xl font-semibold text-slate-900">
                      {activeCard.term}
                    </p>
                  </div>
                ) : (
                  <div className="my-auto py-4 space-y-4">
                    <p className="text-base leading-relaxed text-slate-900 font-medium">
                      {activeCard.definition}
                    </p>
                    <p className="rounded-lg border border-slate-200 bg-white p-3.5 text-sm text-slate-700">
                      <span className="font-semibold text-slate-900">Example: </span>
                      {activeCard.example}
                    </p>
                  </div>
                )}

                <span className="text-xs text-slate-400">Tap card to flip</span>
              </button>

              <div className="mt-5 sm:mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <button
                    type="button"
                    disabled={cardIndex === 0}
                    onClick={() => {
                      setCardIndex((prev) => Math.max(0, prev - 1));
                      setIsFlipped(false);
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 sm:px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Previous Card</span>
                  </button>
                  <button
                    type="button"
                    disabled={cardIndex >= flashcards.length - 1}
                    onClick={() => {
                      setCardIndex((prev) =>
                        Math.min(flashcards.length - 1, prev + 1)
                      );
                      setIsFlipped(false);
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 sm:px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <span>Next Card</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setMode("practice")}
                  className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  <span>Proceed to Practice &amp; Assessment</span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode 3: Applied Practice Exercise & Mastery Check Quiz */}
      {mode === "practice" && (
        <div className="space-y-5 sm:space-y-6">
          {/* Applied Practice */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
            <h2 className="font-editorial text-xl font-semibold text-slate-900">
              Applied Practice Exercise
            </h2>
            <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-700">
              {practiceExercise.prompt}
            </p>

            <div className="mt-4">
              <label
                htmlFor={`exercise-${lesson.id}`}
                className="block text-xs font-medium text-slate-600 mb-2"
              >
                Your Solution or Analysis
              </label>
              <textarea
                id={`exercise-${lesson.id}`}
                rows={4}
                maxLength={4000}
                value={studentAnswer}
                onChange={(e) => {
                  userTouchedPracticeRef.current = true;
                  setStudentAnswer(
                    e.target.value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
                  );
                }}
                placeholder="Draft your reasoning or solution here to receive AI rubric feedback..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-slate-400">
                Submitted answers are evaluated by AI for feedback — avoid sharing sensitive personal details.
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={handleEvaluateExercise}
                disabled={isEvaluating || studentAnswer.trim().length < 5}
                className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Evaluating...</span>
                  </>
                ) : (
                  <span>Submit for Rubric Feedback</span>
                )}
              </button>

              <button
                type="button"
                onClick={handleSavePracticeAttempt}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <CheckCircle2
                  className={`h-3.5 w-3.5 ${
                    practiceRecord ? "text-emerald-700" : "text-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {studentAnswer.trim().length > 0
                    ? practiceRecord
                      ? "Update Saved Practice"
                      : "Save Practice Attempt"
                    : practiceRecord
                      ? "Practice Marked Done"
                      : "Mark Practice Done"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowHint((prev) => !prev)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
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
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {showSolution ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{showSolution ? "Hide Sample Solution" : "View Sample Solution"}</span>
              </button>
            </div>

            {(practiceRecord || practiceSavedNotice) && (
              <p className="mt-3 text-xs text-emerald-700 font-medium">
                {practiceSavedNotice
                  ? "Practice attempt saved."
                  : `Saved to your course progress (${practiceRecord?.status}).`}
              </p>
            )}

            {evalError && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
              >
                {evalError}
              </div>
            )}

            {evalFeedback && (
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-800">
                  <CheckCircle2 className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  <span>Rubric Assessment: {evalFeedback.status}</span>
                </div>
                <p className="text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">Conceptual Strengths: </span>
                  {evalFeedback.strengths}
                </p>
                <p className="text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">Analytical Refinements: </span>
                  {evalFeedback.improvements}
                </p>
                <p className="text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">Recommended Next Step: </span>
                  {evalFeedback.nextStep}
                </p>
              </div>
            )}

            {showHint && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <span className="font-semibold text-slate-900">Hint: </span>
                {practiceExercise.hint}
              </div>
            )}

            {showSolution && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <p className="font-semibold text-slate-900 mb-1">Reference Solution</p>
                <p className="leading-relaxed whitespace-pre-line">
                  {practiceExercise.sampleSolution}
                </p>
              </div>
            )}
          </section>

          {/* Mastery Quiz */}
          <section
            ref={quizSectionRef}
            className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8 scroll-mt-20"
          >
            <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-editorial text-xl font-semibold text-slate-900">
                  Mastery Assessment
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Verify your conceptual accuracy and applied reasoning across this lesson.
                </p>
              </div>
              {quizSubmitted && (
                <div className="text-sm font-semibold text-slate-900 tabular-nums">
                  Score: {quizScore} / {quiz.length}
                </div>
              )}
            </div>

            <div className="mt-5 sm:mt-6 space-y-5 sm:space-y-6">
              {quiz.map((q, qIdx) => {
                const chosen = selectedAnswers[q.id];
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

                        if (quizSubmitted) {
                          if (isRightOption) {
                            optionStyle =
                              "border-emerald-300 bg-emerald-50 text-emerald-950 font-medium";
                          } else if (isSelected && !isRightOption) {
                            optionStyle =
                              "border-red-300 bg-red-50 text-red-950";
                          }
                        } else if (isSelected) {
                          optionStyle =
                            "border-blue-700 bg-blue-50 text-blue-950 font-medium";
                        }

                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() => {
                              userTouchedQuizRef.current = true;
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [q.id]: oIdx,
                              }));
                            }}
                            className={`min-h-[44px] flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 sm:px-4 py-2.5 text-left text-sm transition-colors ${optionStyle} ${
                              quizSubmitted ? "cursor-default" : "cursor-pointer"
                            }`}
                          >
                            <span>{opt}</span>
                            {quizSubmitted && isRightOption && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                <span>Correct</span>
                              </span>
                            )}
                            {quizSubmitted && isSelected && !isRightOption && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0">
                                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                                <span>Selected</span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted && (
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

            {quizSubmitted && (
              <div className="mt-6 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3.5 text-sm text-slate-800">
                <Quote
                  className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-xs font-semibold text-blue-900">Keep Going</p>
                  <p className="mt-0.5 italic text-slate-700">
                    “{getQuizEncouragementQuote(lesson.id, quizScore, quiz.length)}”
                  </p>
                </div>
              </div>
            )}

            {quizIncompletePrompt && (
              <div
                role="alert"
                className="mt-5 flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950"
              >
                <AlertCircle
                  className="h-4 w-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <span>{quizIncompletePrompt}</span>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
              {!quizSubmitted ? (
                <button
                  type="button"
                  disabled={!allQuestionsAnswered}
                  onClick={handleSubmitQuiz}
                  className="min-h-[44px] w-full sm:w-auto rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
                >
                  Check Answers
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRetakeQuiz}
                  className="min-h-[44px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Retake Quiz
                </button>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {hasPrev && (
                  <button
                    type="button"
                    onClick={onPrevLesson}
                    className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Previous Lesson</span>
                  </button>
                )}
                {hasNext && (
                  <button
                    type="button"
                    onClick={handleNextLessonClick}
                    className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <span>Next Lesson</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {!hasNext && onOpenFinalExam && (
                  <button
                    type="button"
                    disabled={!isCourseCompleted}
                    onClick={onOpenFinalExam}
                    title={
                      isCourseCompleted
                        ? "Start your Final Course Examination"
                        : "Complete all lessons in this course to unlock the Final Course Exam"
                    }
                    className={`min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                      isCourseCompleted
                        ? "bg-blue-700 text-white hover:bg-blue-800 cursor-pointer"
                        : "bg-slate-200 text-slate-500 cursor-not-allowed"
                    }`}
                  >
                    <span>
                      {isCourseCompleted
                        ? "Take Final Course Exam"
                        : "Complete All Lessons for Final Exam"}
                    </span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {showQuizRequiredModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          role="presentation"
          onClick={() => setShowQuizRequiredModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quiz-required-title"
            aria-describedby="quiz-required-description"
            onClick={(event) => event.stopPropagation()}
            className="w-full rounded-t-2xl border border-slate-200 bg-white p-5 pb-safe shadow-xl sm:max-w-md sm:rounded-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                  <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="quiz-required-title"
                    className="font-editorial text-lg font-semibold text-slate-900"
                  >
                    Take Course Quiz
                  </h2>
                  <p className="text-xs font-medium text-slate-500">
                    Module {lesson.moduleIndex} · Lesson {lesson.moduleIndex}.{lesson.lessonIndex}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close popup"
                onClick={() => setShowQuizRequiredModal(false)}
                className="inline-flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <p
              id="quiz-required-description"
              className="mt-4 text-sm leading-relaxed text-slate-600"
            >
              Take the quiz for <span className="font-semibold text-slate-900">{lesson.title}</span> before marking it as complete. Completing the quiz verifies your understanding and ensures no lesson is skipped.
            </p>

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowQuizRequiredModal(false)}
                className="min-h-[44px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleGoToCourseQuiz}
                className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
              >
                <span>Take Course Quiz</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
