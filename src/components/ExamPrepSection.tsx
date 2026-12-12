import React, { useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import type { CourseDepth, CourseLevel, ExamTrack } from "../types/course";
import { CourseGenerationProgress } from "./CourseGenerationProgress";

interface ExamPrepSectionProps {
  isGenerating: boolean;
  error: string | null;
  onGenerateExamCourse: (params: {
    topic: string;
    level: CourseLevel;
    depth: CourseDepth;
    goal?: string;
    examTrack: ExamTrack;
    examTimeline?: string;
    dailyHours?: string;
    explanationStyle?: string;
  }) => void;
  onDismissError: () => void;
}

const EXAM_BOARDS: { value: ExamTrack; label: string }[] = [
  { value: "JAMB", label: "JAMB UTME" },
  { value: "WAEC", label: "WAEC WASSCE" },
  { value: "NECO", label: "NECO SSCE" },
];

const SUBJECTS = [
  "English Language",
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Economics",
  "Government",
  "Literature in English",
  "Commerce",
  "Civic Education",
  "Agricultural Science",
  "CRS",
  "Further Mathematics",
  "Accounting",
  "Other",
];

const TIMELINES = [
  "Exam in 2 weeks",
  "Exam in 4 weeks",
  "Exam in 8 weeks",
  "Exam in 12 weeks",
];

const DAILY_HOURS = [
  "1 hour",
  "2 hours",
  "3 hours",
  "4 hours",
];

const EXPLANATION_STYLES = [
  "Simple, clear explanations",
  "Exam-focused & concise",
  "Deep step-by-step mastery",
];

export const ExamPrepSection: React.FC<ExamPrepSectionProps> = ({
  isGenerating,
  error,
  onGenerateExamCourse,
  onDismissError,
}) => {
  const [examTrack, setExamTrack] = useState<ExamTrack>("JAMB");
  const [subject, setSubject] = useState<string>("English Language");
  const [customSubject, setCustomSubject] = useState<string>("");
  const [hardTopics, setHardTopics] = useState<string>("");
  const [examTimeline, setExamTimeline] = useState<string>("Exam in 8 weeks");
  const [dailyHours, setDailyHours] = useState<string>("2 hours");
  const [explanationStyle, setExplanationStyle] = useState<string>(
    "Simple, clear explanations"
  );

  const stripControls = (v: string) =>
    v.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

  const effectiveSubject =
    subject === "Other" ? stripControls(customSubject).trim() : subject;

  const canSubmit = effectiveSubject.length >= 2 && !isGenerating;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const cleanedTopics = stripControls(hardTopics).trim();
    const rawCourseTopic = cleanedTopics
      ? `${examTrack} ${effectiveSubject}: ${cleanedTopics}`
      : `${examTrack} ${effectiveSubject}`;
    const courseTopic = rawCourseTopic.slice(0, 200).trim();

    const depth: CourseDepth =
      examTimeline === "Exam in 2 weeks"
        ? "Crash Course"
        : examTimeline === "Exam in 12 weeks"
        ? "Deep Mastery"
        : "Comprehensive";

    const goal = [
      `Target ${examTrack} ${effectiveSubject} exam preparation.`,
      cleanedTopics ? `Prioritize difficult topics: ${cleanedTopics}.` : "",
      `Timeline: ${examTimeline}, studying ${dailyHours} daily.`,
      `Explanation preference: ${explanationStyle}.`,
    ]
      .filter(Boolean)
      .join(" ");

    onGenerateExamCourse({
      topic: courseTopic,
      level: "Intermediate",
      depth,
      goal,
      examTrack,
      examTimeline,
      dailyHours,
      explanationStyle,
    });
  };

  return (
    <section id="exam-prep" className="py-8 sm:py-12 lg:py-16">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-2xl">
          <div className="text-center">
            <h1 className="font-editorial text-3xl font-semibold text-slate-900 sm:text-4xl text-balance">
              Exam Prep for JAMB, WAEC & NECO
            </h1>
            <p className="mt-2.5 text-sm text-slate-600">
              Build a tailored exam course and a weekly study plan just for you.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="mt-6 sm:mt-8 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-3.5"
          >
            {/* Row 1: Exam Board + Subject */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="relative">
                <label htmlFor="exam-board-select" className="sr-only">
                  Exam Board
                </label>
                <select
                  id="exam-board-select"
                  value={examTrack}
                  disabled={isGenerating}
                  onChange={(e) => {
                    setExamTrack(e.target.value as ExamTrack);
                    if (error) onDismissError();
                  }}
                  className="min-h-[48px] w-full appearance-none rounded-lg border border-slate-300 bg-white px-4 py-3 pr-10 text-base sm:text-sm font-medium text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 cursor-pointer"
                >
                  {EXAM_BOARDS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>

              <div className="relative">
                <label htmlFor="exam-subject-select" className="sr-only">
                  Subject
                </label>
                <select
                  id="exam-subject-select"
                  value={subject}
                  disabled={isGenerating}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    if (error) onDismissError();
                  }}
                  className="min-h-[48px] w-full appearance-none rounded-lg border border-slate-300 bg-white px-4 py-3 pr-10 text-base sm:text-sm font-medium text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 cursor-pointer"
                >
                  {SUBJECTS.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>
            </div>

            {subject === "Other" && (
              <div>
                <label htmlFor="custom-exam-subject" className="sr-only">
                  Custom Subject Name
                </label>
                <input
                  id="custom-exam-subject"
                  type="text"
                  maxLength={120}
                  value={customSubject}
                  disabled={isGenerating}
                  onChange={(e) => {
                    setCustomSubject(stripControls(e.target.value));
                    if (error) onDismissError();
                  }}
                  placeholder="Enter your subject name..."
                  className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            )}

            {/* Row 2: Hard Topics Input */}
            <div>
              <label htmlFor="hard-topics-input" className="sr-only">
                Topics you find hard
              </label>
              <input
                id="hard-topics-input"
                type="text"
                maxLength={150}
                value={hardTopics}
                disabled={isGenerating}
                onChange={(e) => {
                  setHardTopics(stripControls(e.target.value));
                  if (error) onDismissError();
                }}
                placeholder="Topics you find hard, e.g. quadratic equations, essay writing"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50"
              />
            </div>

            {/* Row 3: Timeline + Daily Hours + Explanation Style */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
              <div className="relative sm:col-span-4">
                <label htmlFor="exam-timeline-select" className="sr-only">
                  Exam Timeline
                </label>
                <select
                  id="exam-timeline-select"
                  value={examTimeline}
                  disabled={isGenerating}
                  onChange={(e) => setExamTimeline(e.target.value)}
                  className="min-h-[48px] w-full appearance-none rounded-lg border border-slate-300 bg-white px-3.5 py-3 pr-9 text-base sm:text-sm text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 cursor-pointer"
                >
                  {TIMELINES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>

              <div className="relative sm:col-span-3">
                <label htmlFor="daily-hours-select" className="sr-only">
                  Daily Study Hours
                </label>
                <select
                  id="daily-hours-select"
                  value={dailyHours}
                  disabled={isGenerating}
                  onChange={(e) => setDailyHours(e.target.value)}
                  className="min-h-[48px] w-full appearance-none rounded-lg border border-slate-300 bg-white px-3.5 py-3 pr-9 text-base sm:text-sm text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 cursor-pointer"
                >
                  {DAILY_HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>

              <div className="relative sm:col-span-5">
                <label htmlFor="explanation-style-select" className="sr-only">
                  Explanation Style
                </label>
                <select
                  id="explanation-style-select"
                  value={explanationStyle}
                  disabled={isGenerating}
                  onChange={(e) => setExplanationStyle(e.target.value)}
                  className="min-h-[48px] w-full appearance-none rounded-lg border border-slate-300 bg-white px-3.5 py-3 pr-9 text-base sm:text-sm text-slate-900 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 cursor-pointer"
                >
                  {EXPLANATION_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
              </div>
            </div>

            {/* Row 4: Full-Width Primary CTA */}
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-6 py-3.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Building your study course...</span>
                </>
              ) : (
                <span>Build my study course</span>
              )}
            </button>

            <CourseGenerationProgress
              active={isGenerating}
              label={`Building ${examTrack} ${effectiveSubject} study plan`}
            />

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
              >
                <span>{error}</span>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className="min-h-[44px] rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 whitespace-nowrap shrink-0 hover:bg-red-100 cursor-pointer"
                >
                  Try Again
                </button>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
};
