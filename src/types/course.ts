export type CourseLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export type CourseDepth = 'Crash Course' | 'Comprehensive' | 'Deep Mastery';

export type CourseDiscipline = 'systems' | 'humanities' | 'quantitative';

export type ExamTrack = 'JAMB' | 'WAEC' | 'NECO';

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface Flashcard {
  id: string;
  term: string;
  definition: string;
  example: string;
}

export interface InteractiveConceptNode {
  id: string;
  label: string;
  role: string;
  detail: string;
  relation: string;
}

export interface LessonSection {
  heading: string;
  content: string;
  codeOrFormula?: {
    label: string;
    language: string;
    snippet: string;
  };
  workedExample?: string;
  commonMistake?: string;
  keyInsight: string;
}

export type VisualTone = "blue" | "emerald" | "amber" | "coral" | "slate" | "violet";

export type VisualElement =
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      rx?: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      dashed?: boolean;
      label?: string;
      sublabel?: string;
      labelColor?: string;
    }
  | {
      kind: "circle";
      cx: number;
      cy: number;
      r: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      dashed?: boolean;
      label?: string;
      sublabel?: string;
      labelColor?: string;
    }
  | {
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
      dashed?: boolean;
      label?: string;
      labelColor?: string;
    }
  | {
      kind: "path";
      d: string;
      fill?: string;
      stroke: string;
      strokeWidth?: number;
      opacity?: number;
      dashed?: boolean;
      arrowEnd?: boolean;
    }
  | {
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      strokeWidth?: number;
      opacity?: number;
      dashed?: boolean;
      arrowEnd?: boolean;
      label?: string;
    }
  | {
      kind: "polygon";
      points: string;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
    }
  | {
      kind: "callout";
      x: number;
      y: number;
      width: number;
      title: string;
      detail?: string;
      tone: VisualTone;
      pointerX?: number;
      pointerY?: number;
    }
  | {
      kind: "label";
      x: number;
      y: number;
      text: string;
      size?: "sm" | "md" | "lg";
      weight?: "normal" | "semibold" | "bold";
      align?: "start" | "middle" | "end";
      color?: string;
    };

export interface VisualLegendItem {
  label: string;
  color: string;
}

export interface CourseVisual {
  source: "diagram" | "openai";
  title: string;
  caption: string;
  alt: string;
  visualType: "diagram" | "process" | "anatomy" | "chart" | "timeline" | "architecture";
  theme: "science" | "tech" | "humanities" | "math" | "business";
  elements?: VisualElement[];
  legend?: VisualLegendItem[];
  imageDataUrl?: string;
  generatedAt: string;
}

export interface TerminologyEntry {
  term: string;
  definition: string;
}

export interface LessonContent {
  lessonId: string;
  openingDefinition?: string;
  priorKnowledgeBridge?: string;
  learningObjective: string;
  estimatedMinutes: number;
  visual?: CourseVisual;
  sections: LessonSection[];
  keyTerminology?: TerminologyEntry[];
  keyFactsSummary?: string[];
  conceptMapTitle: string;
  conceptNodes: InteractiveConceptNode[];
  caseStudy: {
    title: string;
    scenario: string;
    takeaway: string;
  };
  flashcards: Flashcard[];
  practiceExercise: {
    prompt: string;
    hint: string;
    sampleSolution: string;
  };
  quiz: QuizQuestion[];
}

export interface LessonOutline {
  id: string;
  moduleIndex: number;
  lessonIndex: number;
  title: string;
  summary: string;
  durationMinutes: number;
  keyConcepts: string[];
  content?: LessonContent;
}

export interface ModuleAssessment {
  title: string;
  instructions: string;
  passingScore: number;
  questions: QuizQuestion[];
}

export interface CourseModule {
  id: string;
  index: number;
  title: string;
  description: string;
  lessons: LessonOutline[];
  quiz?: ModuleAssessment;
}

export interface QuizRecord {
  score: number;
  total: number;
  answers: Record<string, number>;
  submittedAt: string;
}

export interface PracticeRecord {
  attempt: string;
  status: string;
  feedback?: {
    status: string;
    strengths: string;
    improvements: string;
    nextStep: string;
  };
  updatedAt: string;
}

export interface CourseExamQuestion extends QuizQuestion {
  moduleReference: string;
}

export interface CourseExam {
  title: string;
  overview: string;
  estimatedMinutes: number;
  passingScorePercent: number;
  questions: CourseExamQuestion[];
  capstonePrompt: string;
  capstoneHint: string;
  capstoneSampleSolution: string;
}

export interface ExamPerformanceReport {
  overallStatement: string;
  strengths: string[];
  weaknesses: string[];
  recommendation: string;
  generatedAt: string;
}

export interface ExamResult {
  score: number;
  total: number;
  percentage: number;
  passed: boolean;
  answers: Record<string, number>;
  submittedAt: string;
  capstoneAttempt?: string;
  capstoneFeedback?: {
    status: string;
    strengths: string;
    improvements: string;
    nextStep: string;
  };
  performanceReport?: ExamPerformanceReport;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface WeeklyPlanItem {
  week: string;
  focus: string;
  dailySchedule: string;
  milestone: string;
}

export interface Course {
  id: string;
  topic: string;
  title: string;
  subtitle: string;
  courseDefinition?: string;
  overview: string;
  visual?: CourseVisual;
  discipline: CourseDiscipline;
  level: CourseLevel;
  depth: CourseDepth;
  examTrack?: ExamTrack;
  examTimeline?: string;
  dailyHours?: string;
  explanationStyle?: string;
  weeklyStudyPlan?: WeeklyPlanItem[];
  targetAudience: string;
  prerequisites: string[];
  learningOutcomes: string[];
  totalEstimatedHours: number;
  createdAt: string;
  modules: CourseModule[];
  completedLessonIds: string[];
  quizScores: Record<string, QuizRecord>;
  practiceRecords?: Record<string, PracticeRecord>;
  moduleQuizScores?: Record<string, QuizRecord>;
  finalExam?: CourseExam;
  finalExamResult?: ExamResult;
  notes: Record<string, string>;
}

export interface AuthUser {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  emailVerified: boolean;
  authProvider: "password" | "google";
  createdAt: string;
}
