import React, { useRef, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import type { CourseDepth, CourseLevel, ExamTrack } from "../types/course";
import { CourseGenerationProgress } from "./CourseGenerationProgress";
import { ResilientImage } from "./ResilientImage";

interface CourseArchitectHeroProps {
  isGenerating: boolean;
  error: string | null;
  onGenerateCourse: (params: {
    topic: string;
    level: CourseLevel;
    depth: CourseDepth;
    goal?: string;
    examTrack?: ExamTrack;
  }) => void;
  onDismissError: () => void;
  topicInputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const LEVELS: CourseLevel[] = ["Beginner", "Intermediate", "Advanced"];

const DEPTHS: { value: CourseDepth; meta: string }[] = [
  { value: "Crash Course", meta: "3 modules" },
  { value: "Comprehensive", meta: "5 modules" },
  { value: "Deep Mastery", meta: "6 modules" },
];

const CURATED_BLUEPRINTS: {
  title: string;
  disciplineLabel: string;
  level: CourseLevel;
  depth: CourseDepth;
  goal: string;
  summary: string;
}[] = [
  {
    title: "Distributed Systems & Consensus Protocols",
    disciplineLabel: "Systems Engineering",
    level: "Intermediate",
    depth: "Comprehensive",
    goal: "Understand replication, Raft leader election, and fault tolerance",
    summary:
      "Master state-machine replication, logical clocks, quorum consensus, and split-brain mitigation.",
  },
  {
    title: "Architectural Composition & Spatial Theory",
    disciplineLabel: "Design & Humanities",
    level: "Beginner",
    depth: "Comprehensive",
    goal: "Learn spatial proportion, daylighting principles, and structural clarity",
    summary:
      "Study tectonic form, natural illumination, material honesty, and spatial sequence from classic monographs.",
  },
  {
    title: "Bayesian Inference & Quantitative Modeling",
    disciplineLabel: "Quantitative Sciences",
    level: "Intermediate",
    depth: "Deep Mastery",
    goal: "Apply probabilistic reasoning, priors, and MCMC intuition to real data",
    summary:
      "Build fluency in prior selection, likelihood updating, credible intervals, and hierarchical models.",
  },
];

export const CourseArchitectHero: React.FC<CourseArchitectHeroProps> = ({
  isGenerating,
  error,
  onGenerateCourse,
  onDismissError,
  topicInputRef,
}) => {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const inputRef = topicInputRef ?? internalRef;

  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState<CourseLevel>("Intermediate");
  const [depth, setDepth] = useState<CourseDepth>("Comprehensive");
  const [goal, setGoal] = useState("");
  const [showGoalField, setShowGoalField] = useState(false);

  const stripControls = (v: string) =>
    v.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = stripControls(topic).trim();
    const cleanedGoal = stripControls(goal).trim();
    if (cleaned.length < 2 || isGenerating) return;
    onGenerateCourse({
      topic: cleaned,
      level,
      depth,
      goal: cleanedGoal || undefined,
    });
  };

  const handleSelectBlueprint = (bp: (typeof CURATED_BLUEPRINTS)[number]) => {
    setTopic(bp.title);
    setLevel(bp.level);
    setDepth(bp.depth);
    setGoal(bp.goal);
    setShowGoalField(true);
    inputRef.current?.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="bg-slate-50">
      {/* Split Editorial Hero + Course Composer */}
      <section className="mx-auto max-w-[1440px] px-4 pt-6 pb-10 sm:px-6 sm:pt-10 sm:pb-14 lg:px-10 lg:pt-14 lg:pb-16">
        <div className="grid grid-cols-1 gap-8 lg:gap-10 lg:grid-cols-12 lg:items-stretch">
          {/* Left Column: Course Composer */}
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <p className="text-xs font-medium text-slate-500 tracking-wide">
                Custom Curriculum Studio · On-Demand Mastery
              </p>
              <h1 className="mt-2.5 sm:mt-3 text-balance font-editorial text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl leading-[1.14]">
                Turn any subject into a structured course built for you.
              </h1>
              <p className="mt-3 sm:mt-4 max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600">
                Enter any topic you want to learn. Aprendiendo ai designs a progressive syllabus with
                deep lessons, interactive concept flows, active-recall flashcards, and graded
                practice.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="mt-6 sm:mt-8 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="course-topic-input"
                  className="block text-sm font-semibold text-slate-900"
                >
                  What do you want to learn?
                </label>
                <span
                  className={`text-xs tabular-nums ${
                    topic.length >= 5800 ? "font-medium text-amber-700" : "text-slate-400"
                  }`}
                >
                  {topic.length.toLocaleString()} / 6,000
                </span>
              </div>
              <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-end">
                <textarea
                  ref={inputRef}
                  id="course-topic-input"
                  rows={3}
                  maxLength={6000}
                  value={topic}
                  onChange={(e) => {
                    setTopic(stripControls(e.target.value));
                    if (error) onDismissError();
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder="e.g., Macroeconomic Policy, Rust Systems Programming, or paste your full syllabus, notes, or detailed learning prompt (up to 6,000 characters)..."
                  disabled={isGenerating}
                  required
                  className="min-h-[88px] max-h-[260px] flex-1 resize-y rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50"
                />
                <button
                  type="submit"
                  disabled={isGenerating || topic.trim().length < 2}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-6 py-3 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Architecting...</span>
                    </>
                  ) : (
                    <>
                      <span>Create Course</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>

              <CourseGenerationProgress
                active={isGenerating}
                label={`Creating "${
                  topic.trim().length > 64
                    ? `${topic.trim().slice(0, 64)}...`
                    : topic.trim() || "your course"
                }"`}
              />

              {error && (
                <div
                  role="alert"
                  className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                >
                  <span>{error}</span>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => {
                      const cleaned = topic.trim();
                      if (!cleaned) return;
                      onGenerateCourse({
                        topic: cleaned,
                        level,
                        depth,
                        goal: goal.trim() || undefined,
                      });
                    }}
                    className="min-h-[44px] rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 whitespace-nowrap shrink-0 hover:bg-red-100 cursor-pointer"
                  >
                    Try Again
                  </button>
                </div>
              )}

              {/* Segmented Controls Row */}
              <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium text-slate-500 mb-2">
                    Current Proficiency
                  </span>
                  <div
                    role="group"
                    aria-label="Current Proficiency"
                    className="grid grid-cols-3 gap-1 w-full rounded-lg bg-slate-100 p-1"
                  >
                    {LEVELS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        disabled={isGenerating}
                        onClick={() => setLevel(item)}
                        className={`min-h-[44px] rounded-md px-1.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium text-center truncate transition-colors duration-150 cursor-pointer ${
                          level === item
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-500 mb-2">
                    Curriculum Depth
                  </span>
                  <div
                    role="group"
                    aria-label="Curriculum Depth"
                    className="grid grid-cols-3 gap-1 w-full rounded-lg bg-slate-100 p-1"
                  >
                    {DEPTHS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        disabled={isGenerating}
                        onClick={() => setDepth(item.value)}
                        className={`min-h-[44px] rounded-md px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-center truncate transition-colors duration-150 cursor-pointer ${
                          depth === item.value
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {item.value}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Optional Personal Goal */}
              <div className="mt-4">
                {!showGoalField ? (
                  <button
                    type="button"
                    onClick={() => setShowGoalField(true)}
                    className="inline-flex min-h-[44px] items-center text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline cursor-pointer"
                  >
                    + Add a specific learning goal or background context
                  </button>
                ) : (
                  <div>
                    <label
                      htmlFor="course-goal-input"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      Learning Goal (Optional)
                    </label>
                    <input
                      id="course-goal-input"
                      type="text"
                      maxLength={500}
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      disabled={isGenerating}
                      placeholder="e.g., I know Python basics and want to build production APIs within 2 weeks"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>
                )}
              </div>
              <p className="mt-4 text-[11px] text-slate-400">
                Course prompts are processed by AI to build your syllabus — avoid entering sensitive personal details.
              </p>
            </form>
          </div>

          {/* Right Column: Editorial Study Image */}
          <div className="lg:col-span-5">
            <div className="relative h-52 sm:h-72 overflow-hidden rounded-xl border border-slate-200 bg-white lg:h-full lg:min-h-[340px]">
              <ResilientImage
                src="/src/assets/images/hero_atelier_study_1796095542683.jpg"
                alt="Scholarly oak study desk with linen-bound textbooks, brass compass, and grid notebook in natural daylight"
                fallbackTitle="Aprendiendo ai Study Atelier"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent p-4 sm:p-6">
                <p className="text-xs font-medium text-slate-200">
                  Structured Syllabus · Interactive Diagrams · Mastery Checks
                </p>
                <p className="mt-1 text-sm font-medium text-white">
                  Every course adapts to your exact starting level and depth preference.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Topic Blueprints Strip */}
      <section
        id="blueprints"
        className="border-t border-slate-200 bg-white py-10 sm:py-14"
      >
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl">
                Curated Starting Blueprints
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Select any blueprint below to load it into the Course Architect and customize it.
              </p>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {CURATED_BLUEPRINTS.map((bp) => (
              <article
                key={bp.title}
                className="flex flex-col rounded-xl border border-slate-200 bg-white transition-colors duration-150 hover:border-slate-300"
              >
                <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{bp.disciplineLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{bp.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>{bp.depth}</span>
                    </div>
                    <h3 className="mt-2 font-editorial text-lg font-semibold text-slate-900 leading-snug">
                      {bp.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {bp.summary}
                    </p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => handleSelectBlueprint(bp)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Load Blueprint</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Methodology Section */}
      <section
        id="methodology"
        className="border-t border-slate-200 bg-slate-50 py-10 sm:py-14"
      >
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
          <div className="max-w-2xl">
            <h2 className="font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl">
              How Every Course Is Structured
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Instead of flat summaries, Aprendiendo ai organizes each subject around cognitive
              scaffolding, visual mental models, and deliberate practice.
            </p>
          </div>

          <div className="mt-8 sm:mt-10 grid grid-cols-1 gap-6 sm:gap-8 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <p className="font-mono text-xs font-medium text-blue-700 tabular-nums">
                01. Curriculum Architecture
              </p>
              <h3 className="mt-2 text-base font-semibold text-slate-900">
                Progressive Module Sequencing
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Each syllabus maps measurable learning outcomes, prerequisites, and lesson arcs
                tailored to your chosen proficiency and time commitment.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <p className="font-mono text-xs font-medium text-blue-700 tabular-nums">
                02. Interactive Concept Maps
              </p>
              <h3 className="mt-2 text-base font-semibold text-slate-900">
                Visual Systems & Case Studies
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Lessons pair clear narrative prose and reference snippets with an interactive
                step-by-step Concept Explorer so you see how ideas connect.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <p className="font-mono text-xs font-medium text-blue-700 tabular-nums">
                03. Active Recall & Mastery
              </p>
              <h3 className="mt-2 text-base font-semibold text-slate-900">
                Flashcards, Practice & Tutor Feedback
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Reinforce retention with active-recall decks, submit written exercises for instant
                rubric evaluation, and ask your lesson tutor follow-up questions.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
