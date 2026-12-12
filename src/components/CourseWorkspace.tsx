import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Loader2,
  Lock,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Send,
} from "lucide-react";
import type {
  Course,
  CourseVisual,
  ExamResult,
  LessonContent,
  LessonOutline,
  PracticeRecord,
  QuizRecord,
  TutorMessage,
} from "../types/course";
import {
  askLessonTutor,
  generateFinalCourseExam,
  generateLearningVisual,
  generateLessonContent,
  teachLessonFurther,
} from "../utils/api";
import { cacheRasterVisual, loadCachedRasterVisual } from "../utils/visualCache";
import { FinalCourseExamStage } from "./AssessmentStage";
import { CourseVisualStage } from "./CourseVisualStage";
import { LessonStage } from "./LessonStage";

export const FINAL_EXAM_LESSON_ID = "__final_exam__";

function hasUsableLessonContent(content?: LessonContent): boolean {
  return Boolean(
    content &&
      Array.isArray(content.sections) &&
      content.sections.some(
        (sec) => Boolean(sec && typeof sec.content === "string" && sec.content.trim().length > 0)
      )
  );
}

interface StageErrorBoundaryProps {
  resetKey: string;
  onRetry: () => void;
  onBackToSyllabus: () => void;
  children: React.ReactNode;
}

interface StageErrorBoundaryState {
  hasError: boolean;
}

class WorkspaceStageErrorBoundary extends React.Component<
  StageErrorBoundaryProps,
  StageErrorBoundaryState
> {
  state: StageErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): StageErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: StageErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-red-200 bg-white p-10 text-center">
          <h2 className="font-editorial text-xl font-semibold text-slate-900">
            Could not display this lesson
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            The saved lesson data was incomplete or interrupted. Reload it to continue
            learning cleanly.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRetry();
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reload Lesson</span>
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onBackToSyllabus();
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Back to Syllabus
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface CourseWorkspaceProps {
  course: Course;
  initialLessonId?: string | null;
  onClearInitialLesson?: () => void;
  onUpdateCourseById: (
    courseId: string,
    updater: (course: Course) => Course,
    options?: { immediate?: boolean; quizLessonId?: string }
  ) => void;
  onCreateAdvancedCourse: (concludedCourse: Course, weakAreas: string[]) => Promise<void>;
  onBackToLibrary: () => void;
}

type SidebarTab = "curriculum" | "tutor";

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  course,
  initialLessonId,
  onClearInitialLesson,
  onUpdateCourseById,
  onCreateAdvancedCourse,
  onBackToLibrary,
}) => {
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("curriculum");
  const [progressDrawerOpen, setProgressDrawerOpen] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const drawerTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const edgeTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Lesson loading state scoped by lessonId
  const [loadingLessonId, setLoadingLessonId] = useState<string | null>(null);
  const [lessonErrors, setLessonErrors] = useState<Record<string, string | null>>({});

  // Final exam loading state scoped by courseId
  const [generatingExamCourseId, setGeneratingExamCourseId] = useState<string | null>(null);
  const [examError, setExamError] = useState<string | null>(null);
  const isGeneratingExam = generatingExamCourseId === course.id;

  // Tutor state per lesson
  const [tutorHistories, setTutorHistories] = useState<Record<string, TutorMessage[]>>({});
  const [tutorInput, setTutorInput] = useState("");
  const [isAskingTutor, setIsAskingTutor] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);

  // Course overview visual state
  const [isGeneratingCourseVisual, setIsGeneratingCourseVisual] = useState(false);
  const [courseVisualError, setCourseVisualError] = useState<string | null>(null);
  const [cachedCourseRasterUrl, setCachedCourseRasterUrl] = useState<string | null>(null);
  const autoRequestedCourseVisualRef = useRef<Set<string>>(new Set());
  const autoRecoveredLessonsRef = useRef<Set<string>>(new Set());

  const activeCourseIdRef = useRef(course.id);
  activeCourseIdRef.current = course.id;

  // Initialize expanded modules & reset when switching courses
  useEffect(() => {
    const initialExpanded: Record<string, boolean> = {};
    course.modules.forEach((m, idx) => {
      const hasTargetLesson = initialLessonId
        ? m.lessons.some((l) => l.id === initialLessonId)
        : false;
      initialExpanded[m.id] = idx < 2 || hasTargetLesson;
    });
    autoRecoveredLessonsRef.current.clear();
    setExpandedModules(initialExpanded);
    setActiveLessonId(null);
    setLoadingLessonId(null);
    setLessonErrors({});
    setExamError(null);
    setTutorError(null);
    setIsAskingTutor(false);
    setSidebarTab("curriculum");
    setProgressDrawerOpen(false);
    setCourseVisualError(null);
    setIsGeneratingCourseVisual(false);
    setCachedCourseRasterUrl(null);
  }, [course.id]);

  useEffect(() => {
    if (!progressDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProgressDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [progressDrawerOpen]);

  // Flatten all lessons for prev/next navigation
  const allLessons: { moduleTitle: string; lesson: LessonOutline }[] = [];
  course.modules.forEach((mod) => {
    mod.lessons.forEach((les) => {
      allLessons.push({ moduleTitle: mod.title, lesson: les });
    });
  });

  const isFinalExamActive = activeLessonId === FINAL_EXAM_LESSON_ID;
  const activeEntryIndex =
    activeLessonId && !isFinalExamActive
      ? allLessons.findIndex((item) => item.lesson.id === activeLessonId)
      : -1;
  const activeEntry = activeEntryIndex >= 0 ? allLessons[activeEntryIndex] : null;

  const totalLessons = allLessons.length;
  const completedLessonIdsSet = new Set(allLessons.map((item) => item.lesson.id));
  const completedCount = course.completedLessonIds.filter((id) =>
    completedLessonIdsSet.has(id)
  ).length;
  const allLessonsCompleted = totalLessons > 0 && completedCount >= totalLessons;
  const progressPct =
    totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0;

  const saveLessonContent = (
    targetCourseId: string,
    lessonId: string,
    content: LessonContent
  ) => {
    onUpdateCourseById(targetCourseId, (latest) => ({
      ...latest,
      modules: latest.modules.map((mod) => ({
        ...mod,
        lessons: mod.lessons.map((les) =>
          les.id === lessonId ? { ...les, content } : les
        ),
      })),
    }));
  };

  const handleTeachFurther = async (
    lesson: LessonOutline,
    moduleTitle: string
  ): Promise<{ addedSectionsCount: number; addedQuizCount: number }> => {
    const targetCourseId = course.id;
    const existingHeadings = (lesson.content?.sections ?? [])
      .map((s) => s.heading)
      .filter(Boolean);
    const existingQuestions = (lesson.content?.quiz ?? [])
      .map((q) => q.question)
      .filter(Boolean);

    const expansion = await teachLessonFurther({
      course,
      moduleTitle,
      lesson,
      existingHeadings,
      existingQuestions,
    });

    onUpdateCourseById(
      targetCourseId,
      (latest) => ({
        ...latest,
        modules: latest.modules.map((mod) => ({
          ...mod,
          lessons: mod.lessons.map((les) => {
            if (les.id !== lesson.id || !les.content) return les;
            const currentSections = Array.isArray(les.content.sections)
              ? les.content.sections
              : [];
            const currentQuiz = Array.isArray(les.content.quiz)
              ? les.content.quiz
              : [];
            return {
              ...les,
              content: {
                ...les.content,
                sections: [...currentSections, ...expansion.sections],
                quiz: [...currentQuiz, ...expansion.quiz],
              },
            };
          }),
        })),
      }),
      { immediate: true }
    );

    return {
      addedSectionsCount: expansion.sections.length,
      addedQuizCount: expansion.quiz.length,
    };
  };

  const handleSaveLessonVisual = (
    targetCourseId: string,
    lessonId: string,
    visual: CourseVisual
  ) => {
    onUpdateCourseById(targetCourseId, (latest) => ({
      ...latest,
      modules: latest.modules.map((mod) => ({
        ...mod,
        lessons: mod.lessons.map((les) =>
          les.id === lessonId && les.content
            ? {
                ...les,
                content: {
                  ...les.content,
                  visual,
                },
              }
            : les
        ),
      })),
    }));
  };

  const handleGenerateCourseVisual = async () => {
    const targetCourseId = course.id;
    setIsGeneratingCourseVisual(true);
    setCourseVisualError(null);
    try {
      const visual = await generateLearningVisual({
        scope: "course",
        courseTitle: course.title,
        courseTopic: course.topic,
        courseLevel: course.level,
        discipline: course.discipline,
        examTrack: course.examTrack,
        lessonSummary: course.overview,
        keyConcepts: course.learningOutcomes.slice(0, 5),
      });
      if (visual.imageDataUrl) {
        void cacheRasterVisual(`${targetCourseId}:course`, visual.imageDataUrl);
        if (activeCourseIdRef.current === targetCourseId) {
          setCachedCourseRasterUrl(visual.imageDataUrl);
        }
      }
      onUpdateCourseById(targetCourseId, (latest) => ({
        ...latest,
        visual,
      }));
    } catch (err) {
      if (activeCourseIdRef.current === targetCourseId) {
        setCourseVisualError(
          err instanceof Error
            ? err.message
            : "Could not create a course illustration right now."
        );
      }
    } finally {
      if (activeCourseIdRef.current === targetCourseId) {
        setIsGeneratingCourseVisual(false);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (course.visual?.source === "openai" && !course.visual.imageDataUrl) {
      void loadCachedRasterVisual(`${course.id}:course`).then((url) => {
        if (!cancelled && url) setCachedCourseRasterUrl(url);
      });
    }
    if (!course.visual && !autoRequestedCourseVisualRef.current.has(course.id)) {
      autoRequestedCourseVisualRef.current.add(course.id);
      void handleGenerateCourseVisual();
    }
    return () => {
      cancelled = true;
    };
  }, [course.id, Boolean(course.visual)]);

  const handleOpenLesson = async (
    lesson: LessonOutline,
    moduleTitle: string,
    forceRegenerate = false
  ) => {
    const parentMod = course.modules.find((m) =>
      m.lessons.some((l) => l.id === lesson.id)
    );
    if (parentMod) {
      setExpandedModules((prev) =>
        prev[parentMod.id] ? prev : { ...prev, [parentMod.id]: true }
      );
    }
    setActiveLessonId(lesson.id);
    setProgressDrawerOpen(false);
    setLessonErrors((prev) => ({ ...prev, [lesson.id]: null }));
    setExamError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (!forceRegenerate && hasUsableLessonContent(lesson.content)) return;

    const targetCourseId = course.id;
    setLoadingLessonId(lesson.id);
    try {
      let content = await generateLessonContent({
        course,
        moduleTitle,
        lesson,
      });
      if (!hasUsableLessonContent(content)) {
        content = await generateLessonContent({
          course,
          moduleTitle,
          lesson,
        });
      }
      if (!hasUsableLessonContent(content)) {
        throw new Error(
          "This lesson returned incomplete sections. Please try loading it again."
        );
      }
      saveLessonContent(targetCourseId, lesson.id, content);
    } catch (err) {
      if (activeCourseIdRef.current === targetCourseId) {
        setLessonErrors((prev) => ({
          ...prev,
          [lesson.id]:
            err instanceof Error
              ? err.message
              : "Unable to generate this lesson right now. Please try again.",
        }));
      }
    } finally {
      if (activeCourseIdRef.current === targetCourseId) {
        setLoadingLessonId((curr) => (curr === lesson.id ? null : curr));
      }
    }
  };

  // Auto-recover if an active lesson ever loses its content (for example after a partial sync/reload)
  useEffect(() => {
    if (!activeEntry) return;
    const lessonId = activeEntry.lesson.id;
    if (
      hasUsableLessonContent(activeEntry.lesson.content) ||
      loadingLessonId === lessonId ||
      lessonErrors[lessonId] ||
      autoRecoveredLessonsRef.current.has(lessonId)
    ) {
      return;
    }
    autoRecoveredLessonsRef.current.add(lessonId);
    void handleOpenLesson(activeEntry.lesson, activeEntry.moduleTitle, true);
  }, [activeEntry, loadingLessonId, lessonErrors]);

  const handleOpenFinalExam = async () => {
    if (!allLessonsCompleted && !course.finalExamResult) return;
    setActiveLessonId(FINAL_EXAM_LESSON_ID);
    setProgressDrawerOpen(false);
    setExamError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (course.finalExam) return;

    const targetCourseId = course.id;
    setGeneratingExamCourseId(targetCourseId);
    try {
      const exam = await generateFinalCourseExam(course);
      onUpdateCourseById(targetCourseId, (latest) => ({
        ...latest,
        finalExam: exam,
      }));
    } catch (err) {
      if (activeCourseIdRef.current === targetCourseId) {
        setExamError(
          err instanceof Error
            ? err.message
            : "Unable to generate the final exam right now. Please try again."
        );
      }
    } finally {
      setGeneratingExamCourseId((curr) => (curr === targetCourseId ? null : curr));
    }
  };

  const handleSaveFinalExamResult = (result: ExamResult) => {
    onUpdateCourseById(
      course.id,
      (latest) => ({
        ...latest,
        finalExamResult: result,
      }),
      { immediate: true }
    );
  };

  const handleRetryActiveLesson = (forceRegenerate = false) => {
    if (!activeEntry) return;
    autoRecoveredLessonsRef.current.delete(activeEntry.lesson.id);
    void handleOpenLesson(
      activeEntry.lesson,
      activeEntry.moduleTitle,
      forceRegenerate
    );
  };

  const handleToggleComplete = (lessonId: string) => {
    onUpdateCourseById(
      course.id,
      (latest) => {
        const exists = latest.completedLessonIds.includes(lessonId);
        if (!exists) {
          const targetLesson = latest.modules
            .flatMap((mod) => mod.lessons)
            .find((les) => les.id === lessonId);
          const quizLen = Array.isArray(targetLesson?.content?.quiz)
            ? targetLesson.content.quiz.length
            : 0;
          const savedQuiz = latest.quizScores?.[lessonId];
          if (quizLen > 0 && (!savedQuiz || savedQuiz.total < quizLen)) {
            return latest;
          }
        }
        const updated = exists
          ? latest.completedLessonIds.filter((id) => id !== lessonId)
          : [...latest.completedLessonIds, lessonId];
        return { ...latest, completedLessonIds: updated };
      },
      { immediate: true }
    );
  };

  const handleSaveQuizRecord = (lessonId: string, record: QuizRecord) => {
    onUpdateCourseById(
      course.id,
      (latest) => ({
        ...latest,
        quizScores: {
          ...latest.quizScores,
          [lessonId]: record,
        },
      }),
      { immediate: true, quizLessonId: lessonId }
    );
  };

  const handleSavePracticeRecord = (lessonId: string, record: PracticeRecord) => {
    onUpdateCourseById(course.id, (latest) => ({
      ...latest,
      practiceRecords: {
        ...(latest.practiceRecords ?? {}),
        [lessonId]: record,
      },
    }));
  };

  const handleSaveNote = (lessonId: string, note: string) => {
    onUpdateCourseById(course.id, (latest) => ({
      ...latest,
      notes: {
        ...latest.notes,
        [lessonId]: note,
      },
    }));
  };

  // Open requested initial lesson or final exam when navigating directly from Dashboard
  useEffect(() => {
    if (!initialLessonId) return;
    if (initialLessonId === FINAL_EXAM_LESSON_ID) {
      void handleOpenFinalExam();
      onClearInitialLesson?.();
      return;
    }
    for (const mod of course.modules) {
      const target = mod.lessons.find((l) => l.id === initialLessonId);
      if (target) {
        setExpandedModules((prev) => ({ ...prev, [mod.id]: true }));
        void handleOpenLesson(target, mod.title);
        onClearInitialLesson?.();
        break;
      }
    }
  }, [course.id, initialLessonId]);

  const handleAskTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = tutorInput.trim();
    if (!q || isAskingTutor) return;

    const targetCourseId = course.id;
    const contextKey = activeEntry ? activeEntry.lesson.id : course.id;
    const currentHistory = tutorHistories[contextKey] ?? [];

    const userMsg: TutorMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: q,
    };

    const nextHistory = [...currentHistory, userMsg];
    setTutorHistories((prev) => ({ ...prev, [contextKey]: nextHistory }));
    setTutorInput("");
    setIsAskingTutor(true);
    setTutorError(null);

    try {
      const answer = await askLessonTutor({
        courseTitle: course.title,
        courseLevel: course.level,
        examTrack: course.examTrack,
        lessonTitle: activeEntry ? activeEntry.lesson.title : "Course Syllabus Overview",
        lessonSummary: activeEntry ? activeEntry.lesson.summary : course.overview,
        question: q,
        history: currentHistory,
      });

      const assistantMsg: TutorMessage = {
        id: `a_${Date.now()}`,
        role: "assistant",
        text: answer,
      };
      setTutorHistories((prev) => ({
        ...prev,
        [contextKey]: [...nextHistory, assistantMsg],
      }));
    } catch (err) {
      if (activeCourseIdRef.current === targetCourseId) {
        setTutorError(
          err instanceof Error ? err.message : "Unable to reach the lesson tutor right now."
        );
      }
    } finally {
      if (activeCourseIdRef.current === targetCourseId) {
        setIsAskingTutor(false);
      }
    }
  };

  const currentTutorKey = activeEntry ? activeEntry.lesson.id : course.id;
  const currentTutorMessages = tutorHistories[currentTutorKey] ?? [];

  const renderSidebarPanelBody = () => (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* Progress Header */}
      <div className="shrink-0 border-b border-slate-100 p-4 sm:p-5">
        <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
          <span className="font-semibold text-slate-900">Course Progress</span>
          <span>
            {completedCount}/{totalLessons} lessons ({progressPct}%)
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-blue-700 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Sidebar Tab Switcher */}
        <div className="mt-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSidebarTab("curriculum")}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              sidebarTab === "curriculum"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Curriculum</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab("tutor")}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              sidebarTab === "tutor"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI Tutor</span>
          </button>
        </div>
      </div>

      {sidebarTab === "curriculum" ? (
        <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100 pb-safe">
          <button
            type="button"
            onClick={() => {
              setActiveLessonId(null);
              setProgressDrawerOpen(false);
            }}
            className={`min-h-[44px] flex w-full items-center justify-between px-4 sm:px-5 py-3 text-left text-xs font-semibold transition-colors cursor-pointer ${
              activeLessonId === null
                ? "bg-blue-50/70 text-blue-800"
                : "text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span>Syllabus Overview</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>

          {course.modules.map((mod) => {
            const isOpen = expandedModules[mod.id] ?? true;
            return (
              <div key={mod.id}>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedModules((prev) => ({
                      ...prev,
                      [mod.id]: !isOpen,
                    }))
                  }
                  className="min-h-[48px] flex w-full items-center justify-between gap-2 px-4 sm:px-5 py-3 text-left transition-colors hover:bg-slate-50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="block font-mono text-[11px] text-slate-500 tabular-nums">
                      Module {String(mod.index).padStart(2, "0")}
                    </span>
                    <span className="block truncate text-xs font-semibold text-slate-900">
                      {mod.title}
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  )}
                </button>

                {isOpen && (
                  <div className="bg-slate-50/50 pb-2">
                    {mod.lessons.map((les) => {
                      const isActive = activeLessonId === les.id;
                      const isDone = course.completedLessonIds.includes(les.id);
                      return (
                        <button
                          key={les.id}
                          type="button"
                          onClick={() => handleOpenLesson(les, mod.title)}
                          className={`min-h-[44px] flex w-full items-start gap-2.5 px-4 sm:px-5 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                            isActive
                              ? "bg-blue-50 text-blue-900 font-semibold"
                              : "text-slate-700 hover:bg-slate-100/70"
                          }`}
                        >
                          {isDone ? (
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                isActive ? "text-blue-700" : "text-slate-300"
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="block leading-snug">
                              {mod.index}.{les.lessonIndex} {les.title}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-slate-500 tabular-nums font-normal">
                              {les.durationMinutes} min
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* Sidebar Final Course Exam Entry */}
          <button
            type="button"
            disabled={!allLessonsCompleted && !course.finalExamResult}
            onClick={handleOpenFinalExam}
            className={`min-h-[48px] flex w-full items-start gap-2.5 px-4 sm:px-5 py-3.5 text-left text-xs transition-colors ${
              isFinalExamActive
                ? "bg-blue-50 text-blue-900 font-semibold"
                : allLessonsCompleted || course.finalExamResult
                  ? "text-slate-800 hover:bg-slate-50 cursor-pointer"
                  : "text-slate-400 bg-slate-50/40 cursor-not-allowed"
            }`}
          >
            {course.finalExamResult ? (
              course.finalExamResult.percentage >= 50 ? (
                <Award
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                  aria-hidden="true"
                />
              )
            ) : allLessonsCompleted ? (
              <Award
                className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
                aria-hidden="true"
              />
            ) : (
              <Lock
                className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <span className="block font-semibold">Final Course Exam</span>
              <span className="mt-0.5 block text-[11px] text-slate-500 tabular-nums font-normal">
                {course.finalExamResult
                  ? course.finalExamResult.percentage >= 50
                    ? `Passed · ${course.finalExamResult.percentage}%`
                    : `Failed · ${course.finalExamResult.percentage}% (below 50%)`
                  : allLessonsCompleted
                    ? "Ready to take (50% to pass)"
                    : `Complete ${totalLessons - completedCount} more lesson${
                        totalLessons - completedCount === 1 ? "" : "s"
                      } to unlock`}
              </span>
            </div>
          </button>
        </div>
      ) : (
        /* Contextual Academic Instructor Panel */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-slate-100 bg-slate-50 px-4 sm:px-5 py-3">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {activeEntry ? activeEntry.lesson.title : course.title}
            </p>
            <p className="text-[11px] text-slate-500">
              Academic Instructor · Structured breakdowns, worked derivations, and edge cases.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {currentTutorMessages.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
                <p className="font-semibold text-slate-800">
                  Recommended study inquiries:
                </p>
                <div className="mt-2.5 space-y-2">
                  {[
                    "Break down the core mechanism of this lesson step by step.",
                    "What common analytical error do learners make here, and why?",
                    "Walk me through a structured real-world application of this concept.",
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setTutorInput(suggestion)}
                      className="min-h-[44px] block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 hover:border-blue-300 hover:text-blue-800 cursor-pointer"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              currentTutorMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg p-3 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "ml-6 bg-blue-700 text-white"
                      : "mr-4 border border-slate-200 bg-slate-50 text-slate-800 whitespace-pre-line space-y-2"
                  }`}
                >
                  {msg.role === "assistant"
                    ? msg.text.split(/\n{2,}/).map((block, bIdx) => {
                        const match = block.match(
                          /^(Direct Answer|Structured Breakdown|Illustrative Example|Takeaway & Check):\s*([\s\S]*)$/i
                        );
                        if (match) {
                          return (
                            <div key={bIdx}>
                              <span className="block font-semibold text-slate-900">
                                {match[1]}
                              </span>
                              <span>{match[2]}</span>
                            </div>
                          );
                        }
                        return <p key={bIdx}>{block}</p>;
                      })
                    : msg.text}
                </div>
              ))
            )}

            {isAskingTutor && (
              <div className="mr-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                <span>Thinking...</span>
              </div>
            )}

            {tutorError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {tutorError}
              </div>
            )}
          </div>

          <form
            onSubmit={handleAskTutor}
            className="border-t border-slate-200 bg-white p-3"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={1200}
                value={tutorInput}
                onChange={(e) =>
                  setTutorInput(
                    e.target.value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
                  )
                }
                placeholder="Ask a question about this lesson..."
                disabled={isAskingTutor}
                className="min-h-[44px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base sm:text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={isAskingTutor || !tutorInput.trim()}
                aria-label="Send question to tutor"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-blue-700 p-2 text-white transition-colors hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-8 lg:px-10">
      {/* Breadcrumb & Course Actions Strip */}
      <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 sm:pb-4">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-600 min-w-0">
          <button
            type="button"
            onClick={onBackToLibrary}
            className="min-h-[36px] inline-flex items-center font-medium text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
          >
            Library
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => setActiveLessonId(null)}
            className={`min-h-[36px] inline-flex items-center font-medium cursor-pointer truncate max-w-[160px] sm:max-w-md ${
              activeLessonId === null
                ? "text-slate-900"
                : "text-slate-600 hover:text-slate-900 hover:underline"
            }`}
          >
            <span className="truncate">{course.title}</span>
          </button>
          {activeEntry && (
            <>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-900 truncate max-w-[150px] sm:max-w-[240px]">
                {activeEntry.lesson.title}
              </span>
            </>
          )}
          {isFinalExamActive && (
            <>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-900">
                Final Course Examination
              </span>
            </>
          )}
        </div>

        {/* Desktop & Tablet Slidable Course Progress Triggers */}
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSidebarTab("curriculum");
              setProgressDrawerOpen(true);
            }}
            aria-expanded={progressDrawerOpen}
            aria-controls="course-progress-drawer"
            className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 transition-colors hover:border-blue-300 hover:bg-slate-50 cursor-pointer tabular-nums"
          >
            <PanelRightOpen className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
            <span>Course Progress</span>
            <span className="text-slate-500 font-medium">
              {completedCount}/{totalLessons} · {progressPct}%
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarTab("tutor");
              setProgressDrawerOpen(true);
            }}
            aria-expanded={progressDrawerOpen}
            aria-controls="course-progress-drawer"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs font-semibold text-blue-900 whitespace-nowrap shrink-0 transition-colors hover:bg-blue-100 cursor-pointer"
          >
            <MessageSquare className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
            <span>AI Tutor</span>
          </button>
        </div>
      </div>

      {/* Mobile Classroom Quick Controls (Slidable Progress & AI Tutor) */}
      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:hidden">
        <button
          type="button"
          onClick={() => {
            setSidebarTab("curriculum");
            setProgressDrawerOpen(true);
          }}
          aria-expanded={progressDrawerOpen}
          aria-controls="course-progress-drawer"
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 cursor-pointer tabular-nums"
        >
          <PanelRightOpen className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
          <span className="truncate">
            Progress ({completedCount}/{totalLessons})
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSidebarTab("tutor");
            setProgressDrawerOpen(true);
          }}
          aria-expanded={progressDrawerOpen}
          aria-controls="course-progress-drawer"
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2.5 text-xs font-semibold text-blue-900 shadow-xs hover:bg-blue-100 cursor-pointer"
        >
          <MessageSquare className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
          <span>Ask AI Tutor</span>
        </button>
      </div>

      {/* Full-Width Main Stage */}
      <div>
        <main className="min-w-0 w-full">
          {isFinalExamActive ? (
            isGeneratingExam ? (
              <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
                <Loader2
                  className="mx-auto h-8 w-8 animate-spin text-blue-700"
                  aria-hidden="true"
                />
                <p className="mt-4 font-mono text-xs text-blue-700">
                  Final Course Examination
                </p>
                <h2 className="mt-2 font-editorial text-2xl font-semibold text-slate-900">
                  Preparing Final Exam for “{course.title}”
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                  Building comprehensive questions across every module you studied (50%
                  required to pass)...
                </p>
              </div>
            ) : examError ? (
              <div className="rounded-xl border border-red-200 bg-white p-10 text-center">
                <h2 className="font-editorial text-xl font-semibold text-slate-900">
                  Could not load the final exam
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-red-700">{examError}</p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleOpenFinalExam}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>Try Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveLessonId(null)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Back to Syllabus
                  </button>
                </div>
              </div>
            ) : course.finalExam ? (
              <WorkspaceStageErrorBoundary
                resetKey={`${course.id}_exam`}
                onRetry={handleOpenFinalExam}
                onBackToSyllabus={() => setActiveLessonId(null)}
              >
                <FinalCourseExamStage
                  course={course}
                  courseId={course.id}
                  courseTitle={course.title}
                  exam={course.finalExam}
                  existingResult={course.finalExamResult}
                  onSaveResult={handleSaveFinalExamResult}
                  onCreateAdvancedCourse={onCreateAdvancedCourse}
                  onBackToSyllabus={() => setActiveLessonId(null)}
                />
              </WorkspaceStageErrorBoundary>
            ) : null
          ) : !activeEntry ? (
            /* Syllabus Overview View */
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  {course.examTrack && (
                    <>
                      <span className="font-semibold text-blue-700">
                        {course.examTrack} Exam Lecture
                      </span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{course.level}</span>
                  <span aria-hidden="true">·</span>
                  <span>{course.depth}</span>
                  <span aria-hidden="true">·</span>
                  <span>{course.modules.length} Modules</span>
                  <span aria-hidden="true">·</span>
                  <span>{totalLessons} Lessons</span>
                  <span aria-hidden="true">·</span>
                  <span>{course.totalEstimatedHours} hrs estimated</span>
                </div>

                <h1 className="mt-3 text-balance font-editorial text-3xl font-semibold text-slate-900 sm:text-4xl leading-tight">
                  {course.title}
                </h1>
                <p className="mt-2 text-base text-slate-600 leading-relaxed">
                  {course.subtitle}
                </p>

                {course.courseDefinition && (
                  <div className="mt-6 rounded-lg border border-blue-100 bg-blue-50/50 p-4 sm:p-5">
                    <h2 className="text-xs font-semibold text-blue-800">
                      Clear Definition
                    </h2>
                    <p className="mt-1.5 max-w-[68ch] text-sm leading-relaxed text-slate-800">
                      {course.courseDefinition}
                    </p>
                  </div>
                )}

                <div className="mt-6 border-t border-slate-100 pt-6">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Course Overview
                  </h2>
                  <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-700">
                    {course.overview}
                  </p>
                </div>

                <div className="mt-6">
                  <CourseVisualStage
                    figureLabel="Course Visual Guide"
                    subjectTitle={course.title}
                    visual={course.visual}
                    cachedRasterUrl={cachedCourseRasterUrl}
                    isLoading={isGeneratingCourseVisual}
                    error={courseVisualError}
                    onRegenerate={handleGenerateCourseVisual}
                  />
                </div>

                <div className="mt-6 grid grid-cols-1 gap-6 border-t border-slate-100 pt-6 md:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      What You Will Master
                    </h3>
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {course.learningOutcomes.map((outcome, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-blue-700"
                            aria-hidden="true"
                          />
                          <span>{outcome}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-5">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Target Audience
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                        {course.targetAudience}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Prerequisites
                      </h3>
                      <ul className="mt-1.5 space-y-1 text-sm text-slate-700">
                        {course.prerequisites.map((pre, idx) => (
                          <li key={idx}>• {pre}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                {allLessons.length > 0 && (
                  <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-6">
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenLesson(
                          allLessons[0].lesson,
                          allLessons[0].moduleTitle
                        )
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
                    >
                      <span>
                        {completedCount > 0 ? "Begin or Continue Lesson 1.1" : "Start Lesson 1.1"}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>

                    {allLessonsCompleted && (
                      <button
                        type="button"
                        onClick={handleOpenFinalExam}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition-colors hover:border-blue-700 hover:text-blue-700 cursor-pointer"
                      >
                        <Award className="h-4 w-4 text-blue-700" aria-hidden="true" />
                        <span>
                          {course.finalExamResult
                            ? "View or Retake Final Exam"
                            : "Take Final Course Exam"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Weekly Study Plan (when generated for Exam Prep) */}
              {course.weeklyStudyPlan && course.weeklyStudyPlan.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:p-8">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="font-editorial text-xl font-semibold text-slate-900">
                        Weekly Study Plan
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        {[course.examTimeline, course.dailyHours ? `${course.dailyHours}/day` : "", course.explanationStyle]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 divide-y divide-slate-100">
                    {course.weeklyStudyPlan.map((item, idx) => (
                      <div key={idx} className="py-4 first:pt-2 last:pb-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-blue-700">
                            {item.week}
                          </span>
                          <span className="text-xs text-slate-500">
                            {item.dailySchedule}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-900">
                          {item.focus}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          <span className="font-medium text-slate-800">Milestone: </span>
                          {item.milestone}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Full Syllabus Module Cards */}
              <section className="space-y-4">
                <h2 className="font-editorial text-2xl font-semibold text-slate-900">
                  Curriculum Syllabus
                </h2>
                {course.modules.map((mod) => (
                  <div
                    key={mod.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-mono text-xs font-medium text-blue-700 tabular-nums">
                        Module {String(mod.index).padStart(2, "0")}
                      </p>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {mod.lessons.length} Lessons
                      </span>
                    </div>
                    <h3 className="mt-1 font-editorial text-xl font-semibold text-slate-900">
                      {mod.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-slate-600">{mod.description}</p>

                    <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
                      {mod.lessons.map((les) => {
                        const done = course.completedLessonIds.includes(les.id);
                        return (
                          <div
                            key={les.id}
                            className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                                <span>
                                  Lesson {mod.index}.{les.lessonIndex}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{les.durationMinutes} min</span>
                                {done && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-emerald-700">
                                      Completed
                                    </span>
                                  </>
                                )}
                              </div>
                              <h4 className="mt-1 text-sm font-semibold text-slate-900">
                                {les.title}
                              </h4>
                              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                                {les.summary}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenLesson(les, mod.title)}
                              className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 transition-colors hover:border-blue-700 hover:text-blue-700 cursor-pointer self-start sm:self-center"
                            >
                              <span>{les.content ? "Open Lesson" : "Study Lesson"}</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* End-of-Course Final Exam Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span className="font-mono font-semibold text-blue-700">
                          Final Assessment
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Pass Mark: 50% (Below 50% fails the course)</span>
                      </div>
                      <h3 className="mt-1 font-editorial text-xl font-semibold text-slate-900">
                        Final Course Examination
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {course.finalExamResult
                          ? course.finalExamResult.percentage >= 50
                            ? `You passed with ${course.finalExamResult.percentage}% (${course.finalExamResult.score}/${course.finalExamResult.total} correct).`
                            : `You scored ${course.finalExamResult.percentage}% (${course.finalExamResult.score}/${course.finalExamResult.total}), which is below 50%. Review weak lessons and retake the exam.`
                          : allLessonsCompleted
                            ? "All lessons completed. Take the comprehensive exam to test what you have learned across the entire course."
                            : `Complete all ${totalLessons} lessons to unlock the final exam (${completedCount} of ${totalLessons} completed).`}
                      </p>
                    </div>

                    {course.finalExamResult ? (
                      <button
                        type="button"
                        onClick={handleOpenFinalExam}
                        className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center ${
                          course.finalExamResult.percentage >= 50
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "bg-red-700 text-white hover:bg-red-800"
                        }`}
                      >
                        {course.finalExamResult.percentage >= 50 ? (
                          <Award className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {course.finalExamResult.percentage >= 50
                            ? "Passed · Review Exam"
                            : "Failed · Retake Exam"}
                        </span>
                      </button>
                    ) : allLessonsCompleted ? (
                      <button
                        type="button"
                        onClick={handleOpenFinalExam}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 cursor-pointer self-start sm:self-center"
                      >
                        <span>Take Final Exam</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0 cursor-not-allowed self-start sm:self-center tabular-nums"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Locked ({completedCount}/{totalLessons})
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            </div>
          ) : lessonErrors[activeEntry.lesson.id] ? (
            /* Lesson Error State */
            <div className="rounded-xl border border-red-200 bg-white p-10 text-center">
              <h2 className="font-editorial text-xl font-semibold text-slate-900">
                Could not load this lesson
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-red-700">
                {lessonErrors[activeEntry.lesson.id]}
              </p>
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => handleRetryActiveLesson(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Try Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveLessonId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Back to Syllabus
                </button>
              </div>
            </div>
          ) : loadingLessonId === activeEntry.lesson.id ||
            !hasUsableLessonContent(activeEntry.lesson.content) ? (
            /* Lesson Generating State */
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
              <Loader2
                className="mx-auto h-8 w-8 animate-spin text-blue-700"
                aria-hidden="true"
              />
              <p className="mt-4 font-mono text-xs text-blue-700 tabular-nums">
                Module {activeEntry.lesson.moduleIndex} · Lesson{" "}
                {activeEntry.lesson.moduleIndex}.{activeEntry.lesson.lessonIndex}
              </p>
              <h2 className="mt-2 font-editorial text-2xl font-semibold text-slate-900">
                Preparing “{activeEntry.lesson.title}”
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                Drafting instructional sections, building the interactive concept map,
                active-recall flashcards, and mastery quiz...
              </p>
            </div>
          ) : (
            /* Active Lesson Stage */
            <WorkspaceStageErrorBoundary
              resetKey={`${course.id}_${activeEntry.lesson.id}`}
              onRetry={() => handleRetryActiveLesson(true)}
              onBackToSyllabus={() => setActiveLessonId(null)}
            >
              <LessonStage
                key={`${course.id}_${activeEntry.lesson.id}`}
                courseId={course.id}
                courseTitle={course.title}
                courseTopic={course.topic}
                courseLevel={course.level}
                courseDiscipline={course.discipline}
                examTrack={course.examTrack}
                moduleTitle={activeEntry.moduleTitle}
                lesson={activeEntry.lesson}
                isCompleted={course.completedLessonIds.includes(activeEntry.lesson.id)}
                isCourseCompleted={allLessonsCompleted}
                quizRecord={course.quizScores[activeEntry.lesson.id]}
                practiceRecord={course.practiceRecords?.[activeEntry.lesson.id]}
                noteValue={course.notes[activeEntry.lesson.id] ?? ""}
                onSaveNote={handleSaveNote}
                onSaveLessonVisual={handleSaveLessonVisual}
                onToggleComplete={handleToggleComplete}
                onSaveQuizRecord={handleSaveQuizRecord}
                onSavePracticeRecord={handleSavePracticeRecord}
                onTeachFurther={() =>
                  handleTeachFurther(activeEntry.lesson, activeEntry.moduleTitle)
                }
                onOpenFinalExam={handleOpenFinalExam}
                hasPrev={activeEntryIndex > 0}
                hasNext={activeEntryIndex < allLessons.length - 1}
                onPrevLesson={() => {
                  if (activeEntryIndex > 0) {
                    const prev = allLessons[activeEntryIndex - 1];
                    handleOpenLesson(prev.lesson, prev.moduleTitle);
                  }
                }}
                onNextLesson={() => {
                  if (activeEntryIndex < allLessons.length - 1) {
                    const next = allLessons[activeEntryIndex + 1];
                    handleOpenLesson(next.lesson, next.moduleTitle);
                  }
                }}
              />
            </WorkspaceStageErrorBoundary>
          )}
        </main>
      </div>

      {/* Desktop Right-Edge Slidable Pull Tab (when Course Progress panel is slid closed) */}
      {!progressDrawerOpen && (
        <button
          type="button"
          onClick={() => {
            setSidebarTab("curriculum");
            setProgressDrawerOpen(true);
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            edgeTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(e) => {
            const start = edgeTouchStartRef.current;
            edgeTouchStartRef.current = null;
            if (!start || e.changedTouches.length === 0) return;
            const touch = e.changedTouches[0];
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (dx < -30 && Math.abs(dx) > Math.abs(dy)) {
              setSidebarTab("curriculum");
              setProgressDrawerOpen(true);
            }
          }}
          aria-label="Slide open Course Progress"
          title="Slide open Course Progress & AI Tutor"
          className="hidden lg:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-1 rounded-l-xl border border-r-0 border-slate-200 bg-white/95 px-2.5 py-3.5 text-xs font-semibold text-slate-700 shadow-md backdrop-blur-xs transition-all hover:bg-slate-50 hover:text-blue-700 hover:pr-3.5 cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <span className="font-mono text-[11px] text-slate-900 tabular-nums">
            {progressPct}%
          </span>
        </button>
      )}

      {/* Slidable Course Progress, Curriculum & AI Tutor Drawer (Backdrop + Slide-Over Panel) */}
      <div
        aria-hidden={!progressDrawerOpen}
        onClick={() => setProgressDrawerOpen(false)}
        className={`fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px] transition-opacity duration-200 ${
          progressDrawerOpen
            ? "opacity-100"
            : "pointer-events-none opacity-0"
        }`}
      />

      <aside
        id="course-progress-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Course Progress, Curriculum, and AI Tutor"
        aria-hidden={!progressDrawerOpen}
        inert={!progressDrawerOpen ? true : undefined}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          drawerTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(e) => {
          const start = drawerTouchStartRef.current;
          drawerTouchStartRef.current = null;
          if (!start || e.changedTouches.length === 0) return;
          const touch = e.changedTouches[0];
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (dx > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            setProgressDrawerOpen(false);
          }
        }}
        className={`fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-[390px] sm:max-w-[430px] flex-col border-l border-slate-200 bg-white shadow-2xl transition-transform duration-200 ease-out ${
          progressDrawerOpen
            ? "translate-x-0"
            : "pointer-events-none translate-x-full"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="truncate font-editorial text-base font-semibold text-slate-900">
              {course.title}
            </p>
            <p className="text-[11px] text-slate-500">
              Swipe right or click Hide for full screen
            </p>
          </div>
          <button
            type="button"
            onClick={() => setProgressDrawerOpen(false)}
            aria-label="Slide out Course Progress"
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 hover:bg-slate-100 cursor-pointer"
          >
            <span>Hide</span>
            <PanelRightClose className="h-4 w-4 text-slate-600" aria-hidden="true" />
          </button>
        </div>

        {renderSidebarPanelBody()}
      </aside>
    </div>
  );
};
