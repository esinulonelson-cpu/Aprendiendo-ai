import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  ALLOWED_DEPTHS,
  ALLOWED_EXAM_TRACKS,
  ALLOWED_LEVELS,
  checkSlidingRateLimit,
  csrfAndCorsMiddleware,
  getClientIp,
  isPlainObject,
  issueCsrfResponse,
  sanitizeSingleLine,
  sanitizeText,
  securityHeadersMiddleware,
} from "./server/security.ts";
import {
  createSupabaseAuthRouter,
  getSupabaseServerConfig,
  verifySupabaseBearerToken,
} from "./server/supabaseAuth.ts";
import { generateCourseOrLessonVisual } from "./server/visuals.ts";

const resolvedFilename =
  typeof import.meta !== "undefined" && import.meta.url
    ? fileURLToPath(import.meta.url)
    : typeof __filename !== "undefined"
      ? __filename
      : process.cwd();
const resolvedDirname = path.dirname(resolvedFilename);

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";
const SECONDARY_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const TERTIARY_FALLBACK_MODEL = "gemini-3.6-flash";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("AI_SERVICE_UNCONFIGURED");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isTransientError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes("503") ||
    message.includes("500") ||
    message.includes("429") ||
    message.includes("UNAVAILABLE") ||
    message.includes("RESOURCE_EXHAUSTED") ||
    message.includes("high demand") ||
    message.includes("ETIMEDOUT") ||
    message.includes("ECONNRESET") ||
    message.includes("INCOMPLETE_AI_PAYLOAD")
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("ETIMEDOUT: Upstream AI request timed out.")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithFallback(
  ai: GoogleGenAI,
  buildParams: (model: string, thinkingLevel: ThinkingLevel) => Parameters<GoogleGenAI["models"]["generateContent"]>[0],
  primaryThinking: ThinkingLevel = ThinkingLevel.LOW,
  preferFastModel = false
) {
  const attempts: {
    model: string;
    thinkingLevel: ThinkingLevel;
    delayAfterMs: number;
    timeoutMs: number;
  }[] = preferFastModel
    ? [
        { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, delayAfterMs: 200, timeoutMs: 14_000 },
        { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 18_000 },
        { model: SECONDARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 18_000 },
        { model: TERTIARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 0, timeoutMs: 20_000 },
      ]
    : [
        { model: PRIMARY_MODEL, thinkingLevel: primaryThinking, delayAfterMs: 200, timeoutMs: 22_000 },
        { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, delayAfterMs: 250, timeoutMs: 22_000 },
        { model: SECONDARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 24_000 },
        { model: TERTIARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 0, timeoutMs: 25_000 },
      ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const step = attempts[i];
    try {
      return await withTimeout(
        ai.models.generateContent(buildParams(step.model, step.thinkingLevel)),
        step.timeoutMs
      );
    } catch (err: unknown) {
      lastError = err;
      if (!isTransientError(err) || i === attempts.length - 1) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, step.delayAfterMs + jitter));
    }
  }
  throw lastError;
}

async function generateValidatedJsonWithFallback<T>(
  ai: GoogleGenAI,
  buildParams: (model: string, thinkingLevel: ThinkingLevel) => Parameters<GoogleGenAI["models"]["generateContent"]>[0],
  validateAndTransform: (parsed: Record<string, any>) => T | null,
  primaryThinking: ThinkingLevel = ThinkingLevel.LOW,
  preferFastModel = false
): Promise<T> {
  const attempts: {
    model: string;
    thinkingLevel: ThinkingLevel;
    delayAfterMs: number;
    timeoutMs: number;
  }[] = preferFastModel
    ? [
        { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, delayAfterMs: 200, timeoutMs: 15_000 },
        { model: PRIMARY_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 20_000 },
        { model: SECONDARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 20_000 },
        { model: TERTIARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 0, timeoutMs: 22_000 },
      ]
    : [
        { model: PRIMARY_MODEL, thinkingLevel: primaryThinking, delayAfterMs: 200, timeoutMs: 22_000 },
        { model: FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 24_000 },
        { model: SECONDARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 250, timeoutMs: 25_000 },
        { model: TERTIARY_FALLBACK_MODEL, thinkingLevel: ThinkingLevel.LOW, delayAfterMs: 0, timeoutMs: 25_000 },
      ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const step = attempts[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent(buildParams(step.model, step.thinkingLevel)),
        step.timeoutMs
      );
      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        throw new Error("INCOMPLETE_AI_PAYLOAD: Empty AI response.");
      }
      let parsed: Record<string, any>;
      try {
        parsed = parseModelJson<Record<string, any>>(rawText);
      } catch {
        throw new Error("INCOMPLETE_AI_PAYLOAD: Truncated or malformed JSON from AI.");
      }
      const transformed = validateAndTransform(parsed);
      if (!transformed) {
        throw new Error("INCOMPLETE_AI_PAYLOAD: Missing required content fields.");
      }
      return transformed;
    } catch (err: unknown) {
      lastError = err;
      if (!isTransientError(err) || i === attempts.length - 1) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, step.delayAfterMs + jitter));
    }
  }
  throw lastError;
}

function parseModelJson<T extends Record<string, unknown>>(rawText: string): T {
  let cleaned = (rawText ?? "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  }
  const parsed = JSON.parse(cleaned || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI response was not a valid JSON object.");
  }
  return parsed as T;
}

function extractRawErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "An unexpected error occurred.");
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      const nestedMsg = parsed?.error?.message ?? parsed?.message;
      const nestedStatus = parsed?.error?.status ?? parsed?.status;
      const nestedCode = parsed?.error?.code ?? parsed?.code;
      if (typeof nestedMsg === "string") {
        return `${nestedCode ?? ""} ${nestedStatus ?? ""} ${nestedMsg}`.trim();
      }
    } catch {
      // Fall back to raw string
    }
  }
  return raw;
}

function redactSecretStrings(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]");
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = extractRawErrorMessage(err);
  if (raw.includes("AI_SERVICE_UNCONFIGURED")) {
    return {
      status: 503,
      message: "The AI curriculum service is currently unavailable. Please try again later.",
    };
  }
  if (raw.includes("API_KEY_INVALID") || raw.includes("INVALID_ARGUMENT")) {
    return {
      status: 400,
      message: "The request could not be processed by the AI curriculum service.",
    };
  }
  if (raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 503,
      message: "The AI curriculum service is temporarily unavailable.",
    };
  }
  if (
    raw.includes("503") ||
    raw.includes("UNAVAILABLE") ||
    raw.includes("high demand")
  ) {
    return {
      status: 503,
      message:
        "The AI curriculum service is experiencing temporary high demand. Please wait a moment and try again.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message:
        "Rate limit or quota exceeded on the AI curriculum service. Please wait a moment and try again.",
    };
  }
  if (raw.includes("INCOMPLETE_AI_PAYLOAD")) {
    return {
      status: 502,
      message: "The AI curriculum service returned an incomplete response. Please try again.",
    };
  }
  console.error(
    "[api] Unexpected error:",
    err instanceof Error ? redactSecretStrings(`${err.name}: ${err.message}`) : "unknown_error"
  );
  return {
    status: 500,
    message: "An unexpected server error occurred. Please try again.",
  };
}

function moduleCountForDepth(depth: string): number {
  if (depth === "Crash Course") return 3;
  if (depth === "Deep Mastery") return 6;
  return 5;
}

function lessonsPerModuleForDepth(depth: string): number {
  if (depth === "Crash Course") return 2;
  if (depth === "Deep Mastery") return 3;
  return 3;
}

async function resolveAiCallerAndRateLimit(
  req: Request,
  res: Response,
  scope: string,
  authLimit: number,
  guestLimit: number,
  windowMs: number
): Promise<boolean> {
  let identity = `ip:${getClientIp(req)}`;
  let limit = guestLimit;

  if (req.headers.authorization) {
    const verified = await verifySupabaseBearerToken(req);
    if (!verified) {
      res.status(401).json({ error: "Your session has expired. Please log in again." });
      return false;
    }
    identity = `user:${verified.user.id}`;
    limit = authLimit;
  }

  return checkSlidingRateLimit(
    req,
    res,
    scope,
    limit,
    windowMs,
    "Too many AI generation requests. Please wait a few minutes and try again.",
    identity
  );
}

export async function createApp(
  options: { enableStaticAndVite?: boolean } = {}
): Promise<express.Express> {
  const { enableStaticAndVite = true } = options;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  const { url: supabaseOrigin } = getSupabaseServerConfig();
  app.use(securityHeadersMiddleware(supabaseOrigin));

  // Enforce strict CORS, origin validation, CSRF protection, and global throttling on /api
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    next();
  });
  app.use("/api", csrfAndCorsMiddleware);
  app.use("/api", (req, res, next) => {
    if (
      !checkSlidingRateLimit(
        req,
        res,
        "api-global",
        180,
        15 * 60 * 1000,
        "Too many API requests from this network. Please try again shortly."
      )
    ) {
      return;
    }
    next();
  });

  app.use(express.json({ limit: "256kb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get("/api/security/csrf", (req: Request, res: Response) => {
    const csrfToken = issueCsrfResponse(req, res);
    res.json({ csrfToken });
  });

  app.use("/api/auth", createSupabaseAuthRouter());

  app.post("/api/courses/generate", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "course-gen", 12, 6, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }
      const topic = sanitizeSingleLine(req.body.topic, 200);
      const rawLevel = sanitizeSingleLine(req.body.level, 40);
      const level = ALLOWED_LEVELS.has(rawLevel) ? rawLevel : "Intermediate";
      const rawDepth = sanitizeSingleLine(req.body.depth, 40);
      const depth = ALLOWED_DEPTHS.has(rawDepth) ? rawDepth : "Comprehensive";
      const goal = sanitizeSingleLine(req.body.goal, 500);
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack)
        ? rawExamTrack
        : undefined;
      const examTimeline = sanitizeSingleLine(req.body.examTimeline, 80);
      const dailyHours = sanitizeSingleLine(req.body.dailyHours, 40);
      const explanationStyle = sanitizeSingleLine(req.body.explanationStyle, 100);

      if (!topic || topic.length < 2 || topic.length > 200) {
        res.status(400).json({
          error: "Please provide a clear course topic between 2 and 200 characters.",
        });
        return;
      }

      const targetModules = moduleCountForDepth(depth);
      const lessonsPerMod = lessonsPerModuleForDepth(depth);
      const ai = getGeminiClient();

      const examGuidance = examTrack
        ? examTrack === "JAMB"
          ? `EXAM TRACK: Nigerian JAMB UTME preparation. Align every module and lesson strictly to the official JAMB UTME syllabus, emphasizing rapid conceptual mastery, high-frequency CBT objective patterns, calculations/shortcuts, and distractor traps.`
          : examTrack === "WAEC"
          ? `EXAM TRACK: West African Examinations Council (WAEC / WASSCE) preparation. Align every module and lesson strictly to the official WAEC WASSCE syllabus and marking scheme, covering both objective foundations and structured theory/essay precision.`
          : `EXAM TRACK: Nigerian National Examinations Council (NECO SSCE) preparation. Align every module and lesson strictly to the official NECO SSCE syllabus, clear definitions, worked theory derivations, and practical/objective exam readiness.`
        : "";

      const scheduleGuidance = examTrack
        ? [
            examTimeline ? `Exam Timeline: ${examTimeline}` : "",
            dailyHours ? `Daily Study Commitment: ${dailyHours} per day` : "",
            explanationStyle ? `Preferred Explanation Style: ${explanationStyle}` : "",
            `Also generate a practical weeklyStudyPlan (4-8 weekly milestones fitting the ${examTimeline || "exam timeline"} and ${dailyHours || "2 hours"} daily commitment, prioritizing any hard topics listed).`,
          ]
            .filter(Boolean)
            .join("\n")
        : "";

      const prompt = [
        `Design a rigorous, progressively scaffolded academic syllabus for:`,
        `Topic: "${topic}"`,
        `Skill Level: ${level}`,
        `Course Depth: ${depth} (Create exactly ${targetModules} sequential modules, each with ${lessonsPerMod} focused lessons).`,
        goal ? `Learner's Personal Goal: "${goal}"` : "",
        examGuidance,
        scheduleGuidance,
        `Curriculum Scaffolding Rules:`,
        `- Order modules chronologically from foundational principles and formal definitions (Module 1) through systematic analytical methods (middle modules) to applied synthesis and complex mastery integration (final module).`,
        `- Ensure each lesson builds logically on the previous lesson with distinct, measurable key concepts and zero redundancy.`,
        `- Keep every description, summary, and outcome concise (1 crisp, authoritative sentence each) so the syllabus is clear and scannable.`,
        `- Classify discipline strictly as: "systems", "humanities", or "quantitative".`,
      ]
        .filter(Boolean)
        .join("\n");

      const response = await generateWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are a senior university dean and instructional designer. Produce authoritative, tightly structured, progressively scaffolded syllabi tailored to the requested academic level, learner objective, and exam track.",
            thinkingConfig: { thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: "A crisp, authoritative course title.",
                },
                subtitle: {
                  type: Type.STRING,
                  description: "1 concise sentence describing what the learner will master.",
                },
                courseDefinition: {
                  type: Type.STRING,
                  description: "A clear, simple 1-2 sentence definition of this subject in plain words.",
                },
                overview: {
                  type: Type.STRING,
                  description: "2 concise sentences explaining the arc of the course.",
                },
                discipline: {
                  type: Type.STRING,
                  description: "One of: systems, humanities, quantitative",
                },
                targetAudience: {
                  type: Type.STRING,
                  description: "1 concise sentence describing who this course is for.",
                },
                prerequisites: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: "2-3 short prerequisites (or 'None' if beginner).",
                },
                learningOutcomes: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: "3-4 concise measurable outcomes starting with action verbs.",
                },
                totalEstimatedHours: {
                  type: Type.NUMBER,
                  description: "Realistic total study hours.",
                },
                modules: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      description: {
                        type: Type.STRING,
                        description: "1 concise sentence summarizing this module.",
                      },
                      lessons: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: { type: Type.STRING },
                            summary: {
                              type: Type.STRING,
                              description: "1 concise sentence describing the lesson scope.",
                            },
                            durationMinutes: { type: Type.INTEGER },
                            keyConcepts: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                              description: "3 concise core concepts covered.",
                            },
                          },
                          required: ["title", "summary", "durationMinutes", "keyConcepts"],
                        },
                      },
                    },
                    required: ["title", "description", "lessons"],
                  },
                },
                weeklyStudyPlan: {
                  type: Type.ARRAY,
                  description: "Optional weekly study schedule when exam timeline is provided.",
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      week: { type: Type.STRING, description: "e.g. Week 1 or Weeks 1-2" },
                      focus: { type: Type.STRING, description: "Core topics to tackle." },
                      dailySchedule: { type: Type.STRING, description: "Daily study split." },
                      milestone: { type: Type.STRING, description: "Weekly target." },
                    },
                    required: ["week", "focus", "dailySchedule", "milestone"],
                  },
                },
              },
              required: [
                "title",
                "subtitle",
                "courseDefinition",
                "overview",
                "discipline",
                "targetAudience",
                "prerequisites",
                "learningOutcomes",
                "totalEstimatedHours",
                "modules",
              ],
            },
          },
        }),
        ThinkingLevel.LOW,
        true
      );

      const rawText = (response.text ?? "{}").trim();
      const parsed = parseModelJson<Record<string, unknown>>(rawText);

      const discipline =
        parsed.discipline === "systems" ||
        parsed.discipline === "humanities" ||
        parsed.discipline === "quantitative"
          ? parsed.discipline
          : "systems";

      const courseId = `course_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const modules = Array.isArray(parsed.modules)
        ? parsed.modules
            .map((mod: Record<string, unknown>, mIdx: number) => {
              const lessonsRaw = Array.isArray(mod.lessons) ? mod.lessons : [];
              return {
                id: `${courseId}_m${mIdx + 1}`,
                index: mIdx + 1,
                title: String(mod.title ?? `Module ${mIdx + 1}`),
                description: String(mod.description ?? ""),
                lessons: lessonsRaw.map((les: Record<string, unknown>, lIdx: number) => ({
                  id: `${courseId}_m${mIdx + 1}_l${lIdx + 1}`,
                  moduleIndex: mIdx + 1,
                  lessonIndex: lIdx + 1,
                  title: String(les.title ?? `Lesson ${mIdx + 1}.${lIdx + 1}`),
                  summary: String(les.summary ?? ""),
                  durationMinutes: Number(les.durationMinutes) || 20,
                  keyConcepts: Array.isArray(les.keyConcepts)
                    ? les.keyConcepts.map((c) => String(c))
                    : [],
                })),
              };
            })
            .filter((mod) => mod.lessons.length > 0)
        : [];

      if (modules.length === 0) {
        res.status(502).json({
          error: "The AI could not build a complete syllabus for that topic. Please try again.",
        });
        return;
      }

      const weeklyStudyPlan =
        examTrack && Array.isArray(parsed.weeklyStudyPlan)
          ? parsed.weeklyStudyPlan.map((w: Record<string, unknown>) => ({
              week: String(w.week ?? ""),
              focus: String(w.focus ?? ""),
              dailySchedule: String(w.dailySchedule ?? ""),
              milestone: String(w.milestone ?? ""),
            }))
          : undefined;

      const course = {
        id: courseId,
        topic,
        title: String(parsed.title ?? topic),
        subtitle: String(parsed.subtitle ?? ""),
        courseDefinition: parsed.courseDefinition ? String(parsed.courseDefinition) : undefined,
        overview: String(parsed.overview ?? ""),
        discipline,
        level,
        depth,
        ...(examTrack ? { examTrack } : {}),
        ...(examTimeline ? { examTimeline } : {}),
        ...(dailyHours ? { dailyHours } : {}),
        ...(explanationStyle ? { explanationStyle } : {}),
        ...(weeklyStudyPlan && weeklyStudyPlan.length > 0 ? { weeklyStudyPlan } : {}),
        targetAudience: String(parsed.targetAudience ?? ""),
        prerequisites: Array.isArray(parsed.prerequisites)
          ? parsed.prerequisites.map((p: unknown) => String(p))
          : [],
        learningOutcomes: Array.isArray(parsed.learningOutcomes)
          ? parsed.learningOutcomes.map((o: unknown) => String(o))
          : [],
        totalEstimatedHours: Number(parsed.totalEstimatedHours) || targetModules * 1.5,
        createdAt: new Date().toISOString(),
        modules,
        completedLessonIds: [],
        quizScores: {},
        notes: {},
      };

      res.json({ course });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/lessons/generate", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "lesson-gen", 30, 15, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }
      const lessonId = sanitizeSingleLine(req.body.lessonId, 100);
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const courseTopic = sanitizeSingleLine(req.body.courseTopic, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack)
        ? rawExamTrack
        : undefined;
      const explanationStyle = sanitizeSingleLine(req.body.explanationStyle, 100);
      const moduleTitle = sanitizeSingleLine(req.body.moduleTitle, 250);
      const lessonTitle = sanitizeSingleLine(req.body.lessonTitle, 250);
      const lessonSummary = sanitizeText(req.body.lessonSummary, 1000);
      const keyConcepts = Array.isArray(req.body.keyConcepts)
        ? req.body.keyConcepts
            .slice(0, 12)
            .map((c: unknown) => sanitizeSingleLine(c, 120))
            .filter(Boolean)
        : [];

      if (!lessonId || !lessonTitle || !courseTitle) {
        res.status(400).json({ error: "Missing required lesson context." });
        return;
      }

      const ai = getGeminiClient();

      const examInstruction = examTrack
        ? `This is a ${examTrack} exam-preparation seminar. Align all definitions strictly to official ${examTrack} marking schemes, use relevant real-world scenarios from West African/Nigerian everyday life and industry, isolate high-frequency ${examTrack} distractor traps in commonMistake, and write examination-caliber quiz items.${explanationStyle ? ` Requested instructional framing: ${explanationStyle}.` : ""}`
        : `Ground theoretical concepts in rigorous, real-world analytical examples tailored precisely to ${courseLevel} mastery.`;

      const prompt = [
        `Deliver a highly structured, authoritative university-grade lesson on "${lessonTitle}".`,
        `Course: "${courseTitle}" (Subject: ${courseTopic}, Academic Level: ${courseLevel})`,
        `Module Context: "${moduleTitle}"`,
        `Lesson Scope: "${lessonSummary}"`,
        keyConcepts.length > 0 ? `Core Concepts to Synthesize: ${keyConcepts.join(", ")}` : "",
        examInstruction,
        `Pedagogical Structure & Professional Tone (Strictly Follow):`,
        `- Adopt the voice of a distinguished university lecturer and subject-matter specialist: precise, articulate, structured, respectful, and clear. Never use casual filler or conversational fluff; define any specialized term immediately upon first use.`,
        `- Aim for 600 to 800 words across the core instructional sections, worked demonstrations, and case analysis so every concept is taught thoroughly without unnecessary padding.`,
        `- Follow a strict 3-phase instructional progression across the 3 'sections':`,
        `  1. Section 1 (Conceptual Foundation): Establish the formal principle, governing framework, and why the mechanism exists.`,
        `  2. Section 2 (Systematic Mechanics): Explain the step-by-step analytical procedure, governing conditions, constraints, or formal notation.`,
        `  3. Section 3 (Applied Synthesis & Nuances): Connect concepts to practical decision-making, edge cases, or trade-offs.`,
        `- Inside every section's 'content', open with a clear topic thesis, develop the logical chain clearly across 2 well-organized paragraphs, and end with its analytical significance.`,
        `- Format every 'workedExample' cleanly in 4 labeled lines: "Given: ...", "Approach: ...", "Step-by-Step Resolution: ...", and "Verification: ..." (showing exact units and intermediate steps).`,
        `- In 'commonMistake', state both the exact misconception learners make and the precise corrective rule.`,
        `- CRITICAL: Never repeat the lesson title ("${lessonTitle}") as any section heading, and do not echo it in the opening line of a section.`,
        `Accuracy & Verification:`,
        `- Audit every calculation, scientific law, historical fact, grammar rule, and code snippet line-by-line for 100% accuracy.`,
        `- For every quiz item, ensure only one option is unambiguously defensible and confirm correctIndex matches that 0-based index.`,
        `Required Components:`,
        `0. openingDefinition (2-3 crisp sentences formally defining "${courseTopic}") and priorKnowledgeBridge (1-2 sentences connecting this lesson to prior concepts and explaining why it matters).`,
        `1. learningObjective: One measurable Bloom's-taxonomy outcome ("By the end of this lesson, you will be able to...").`,
        `2. sections: Exactly 3 progressive instructional sections following the 3 phases above.`,
        `3. keyTerminology: 3-4 concise, formal glossary definitions of technical terms introduced in this lesson.`,
        `4. keyFactsSummary: 3-5 verified governing principles, laws, or analytical rules.`,
        `5. conceptNodes (4-5 sequential stages), 1 applied caseStudy, 3 active-recall flashcards, 1 applied practiceExercise, and 3 rigorous application-focused quiz questions.`,
      ]
        .filter(Boolean)
        .join("\n");

      const normalizedLessonTitle = lessonTitle.trim().toLowerCase();
      const content = await generateValidatedJsonWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are a distinguished university professor and instructional architect. Teach with rigorous structure, clarity, and professional authority: establish formal definitions and prerequisite context first, progress systematically from foundations to mechanics to applied synthesis, structure every worked demonstration (Given / Approach / Step-by-Step Resolution / Verification), and verify every factual detail and quiz answer index.",
            thinkingConfig: { thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                openingDefinition: {
                  type: Type.STRING,
                  description: "A formal, crystal-clear 2-3 sentence definition of the course subject.",
                },
                priorKnowledgeBridge: {
                  type: Type.STRING,
                  description: "1-2 concise sentences explaining how this lesson builds on prior foundations and why it matters.",
                },
                learningObjective: {
                  type: Type.STRING,
                  description: "A measurable learning objective starting with an action verb.",
                },
                estimatedMinutes: { type: Type.INTEGER },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: {
                        type: Type.STRING,
                        description: "Distinct sub-topic heading that NEVER repeats the lesson title.",
                      },
                      content: {
                        type: Type.STRING,
                        description: "2 well-structured academic paragraphs (140-180 words) explaining the concept clearly and systematically.",
                      },
                      hasCodeOrFormula: { type: Type.BOOLEAN },
                      codeOrFormulaLabel: { type: Type.STRING },
                      codeOrFormulaLanguage: { type: Type.STRING },
                      codeOrFormulaSnippet: { type: Type.STRING },
                      workedExample: {
                        type: Type.STRING,
                        description: "Structured demonstration using labeled lines: Given, Approach, Step-by-Step Resolution, Verification.",
                      },
                      commonMistake: {
                        type: Type.STRING,
                        description: "Exact common misconception and the precise corrective principle.",
                      },
                      keyInsight: {
                        type: Type.STRING,
                        description: "1 authoritative synthesis sentence capturing the core rule.",
                      },
                    },
                    required: [
                      "heading",
                      "content",
                      "hasCodeOrFormula",
                      "workedExample",
                      "commonMistake",
                      "keyInsight",
                    ],
                  },
                },
                keyTerminology: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      definition: { type: Type.STRING },
                    },
                    required: ["term", "definition"],
                  },
                  description: "3-4 formal glossary definitions of key technical terms introduced in this lesson.",
                },
                keyFactsSummary: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: "3-5 exact verified principles, rules, or formulas.",
                },
                conceptMapTitle: {
                  type: Type.STRING,
                  description: "Short title for the interactive concept flow diagram.",
                },
                conceptNodes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING, description: "2-4 word node name." },
                      role: { type: Type.STRING, description: "Short stage role (e.g. Input, Mechanism, Output)." },
                      detail: { type: Type.STRING, description: "2 concise, accurate sentences explaining this concept step." },
                      relation: { type: Type.STRING, description: "How this connects to the next step." },
                    },
                    required: ["label", "role", "detail", "relation"],
                  },
                },
                caseStudy: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    scenario: { type: Type.STRING },
                    takeaway: { type: Type.STRING },
                  },
                  required: ["title", "scenario", "takeaway"],
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      term: { type: Type.STRING },
                      definition: { type: Type.STRING },
                      example: { type: Type.STRING },
                    },
                    required: ["term", "definition", "example"],
                  },
                },
                practiceExercise: {
                  type: Type.OBJECT,
                  properties: {
                    prompt: { type: Type.STRING },
                    hint: { type: Type.STRING },
                    sampleSolution: { type: Type.STRING },
                  },
                  required: ["prompt", "hint", "sampleSolution"],
                },
                quiz: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: ["question", "options", "correctIndex", "explanation"],
                  },
                },
              },
              required: [
                "openingDefinition",
                "priorKnowledgeBridge",
                "learningObjective",
                "estimatedMinutes",
                "sections",
                "keyTerminology",
                "keyFactsSummary",
                "conceptMapTitle",
                "conceptNodes",
                "caseStudy",
                "flashcards",
                "practiceExercise",
                "quiz",
              ],
            },
          },
        }),
        (parsed) => {
          const sections = Array.isArray(parsed.sections)
            ? parsed.sections
                .map((sec: Record<string, unknown>, idx: number) => {
                  const rawHeading = String(sec.heading ?? "").trim();
                  const heading =
                    !rawHeading || rawHeading.toLowerCase() === normalizedLessonTitle
                      ? `Section ${idx + 1}: Core Principle`
                      : rawHeading;
                  const body = String(sec.content ?? "").trim();
                  return {
                    heading,
                    content: body,
                    codeOrFormula:
                      sec.hasCodeOrFormula && sec.codeOrFormulaSnippet
                        ? {
                            label: String(sec.codeOrFormulaLabel ?? "Reference"),
                            language: String(sec.codeOrFormulaLanguage ?? "text"),
                            snippet: String(sec.codeOrFormulaSnippet ?? ""),
                          }
                        : undefined,
                    workedExample: sec.workedExample ? String(sec.workedExample) : undefined,
                    commonMistake: sec.commonMistake ? String(sec.commonMistake) : undefined,
                    keyInsight: String(sec.keyInsight ?? ""),
                  };
                })
                .filter((sec) => sec.content.length > 0)
            : [];

          if (sections.length === 0) {
            return null;
          }

          const keyTerminology = Array.isArray(parsed.keyTerminology)
            ? parsed.keyTerminology
                .filter(isPlainObject)
                .map((entry) => ({
                  term: sanitizeSingleLine(entry.term, 80),
                  definition: sanitizeText(entry.definition, 280),
                }))
                .filter((entry) => entry.term.length > 0 && entry.definition.length > 0)
                .slice(0, 6)
            : [];

          const keyFactsSummary = Array.isArray(parsed.keyFactsSummary)
            ? parsed.keyFactsSummary.map((f: unknown) => String(f)).filter(Boolean)
            : [];

          const conceptNodes = Array.isArray(parsed.conceptNodes)
            ? parsed.conceptNodes.map((node: Record<string, unknown>, idx: number) => ({
                id: `${lessonId}_node_${idx + 1}`,
                label: String(node.label ?? `Step ${idx + 1}`),
                role: String(node.role ?? "Concept"),
                detail: String(node.detail ?? ""),
                relation: String(node.relation ?? ""),
              }))
            : [];

          const flashcards = Array.isArray(parsed.flashcards)
            ? parsed.flashcards.map((card: Record<string, unknown>, idx: number) => ({
                id: `${lessonId}_fc_${idx + 1}`,
                term: String(card.term ?? ""),
                definition: String(card.definition ?? ""),
                example: String(card.example ?? ""),
              }))
            : [];

          const quiz = Array.isArray(parsed.quiz)
            ? parsed.quiz
                .map((q: Record<string, unknown>, idx: number) => {
                  const options = Array.isArray(q.options)
                    ? q.options.map((o) => String(o).trim()).filter(Boolean)
                    : [];
                  const rawIdx = Number(q.correctIndex) || 0;
                  const safeIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), rawIdx));
                  return {
                    id: `${lessonId}_q_${idx + 1}`,
                    question: String(q.question ?? "").trim(),
                    options,
                    correctIndex: safeIdx,
                    explanation: String(q.explanation ?? "").trim(),
                  };
                })
                .filter((q) => q.question.length > 0 && q.options.length >= 2)
            : [];

          return {
            lessonId,
            openingDefinition: parsed.openingDefinition
              ? String(parsed.openingDefinition).trim()
              : undefined,
            priorKnowledgeBridge: parsed.priorKnowledgeBridge
              ? String(parsed.priorKnowledgeBridge).trim()
              : undefined,
            learningObjective:
              String(parsed.learningObjective ?? "").trim() ||
              lessonSummary ||
              `Analyze and apply the core principles of ${lessonTitle}.`,
            estimatedMinutes: Number(parsed.estimatedMinutes) || 20,
            sections,
            ...(keyTerminology.length > 0 ? { keyTerminology } : {}),
            keyFactsSummary,
            conceptMapTitle: String(parsed.conceptMapTitle ?? "Concept Flow"),
            conceptNodes,
            caseStudy: {
              title: String(parsed.caseStudy?.title ?? "Applied Case Study"),
              scenario: String(parsed.caseStudy?.scenario ?? lessonSummary ?? ""),
              takeaway: String(parsed.caseStudy?.takeaway ?? ""),
            },
            flashcards,
            practiceExercise: {
              prompt: String(
                parsed.practiceExercise?.prompt ??
                  `Analyze and demonstrate the core principles from ${lessonTitle}.`
              ),
              hint: String(
                parsed.practiceExercise?.hint ??
                  "Anchor your reasoning in the formal definitions and worked demonstrations above."
              ),
              sampleSolution: String(parsed.practiceExercise?.sampleSolution ?? ""),
            },
            quiz,
          };
        },
        ThinkingLevel.LOW
      );

      res.json({ content });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/lessons/teach-further", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "lesson-teach-further", 30, 15, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }

      const lessonId = sanitizeSingleLine(req.body.lessonId, 100);
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const courseTopic = sanitizeSingleLine(req.body.courseTopic, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack) ? rawExamTrack : undefined;
      const explanationStyle = sanitizeSingleLine(req.body.explanationStyle, 100);
      const moduleTitle = sanitizeSingleLine(req.body.moduleTitle, 250);
      const lessonTitle = sanitizeSingleLine(req.body.lessonTitle, 250);
      const lessonSummary = sanitizeText(req.body.lessonSummary, 1000);

      const existingHeadings = Array.isArray(req.body.existingHeadings)
        ? req.body.existingHeadings
            .slice(0, 16)
            .map((h: unknown) => sanitizeSingleLine(h, 160))
            .filter(Boolean)
        : [];
      const existingQuestions = Array.isArray(req.body.existingQuestions)
        ? req.body.existingQuestions
            .slice(0, 20)
            .map((q: unknown) => sanitizeSingleLine(q, 240))
            .filter(Boolean)
        : [];

      if (!lessonId || !lessonTitle || !courseTitle) {
        res.status(400).json({ error: "Missing required lesson context." });
        return;
      }

      const ai = getGeminiClient();
      const examInstruction = examTrack
        ? `Maintain authentic ${examTrack} exam rigor, marking-scheme precision, and West African/Nigerian contextual applications.${explanationStyle ? ` Requested framing: ${explanationStyle}.` : ""}`
        : `Provide authoritative analytical depth and rigorous worked illustrations calibrated to ${courseLevel} level.`;

      const prompt = [
        `Conduct an advanced seminar extension ("Teach Further") that deepens mastery of "${lessonTitle}".`,
        `Course: "${courseTitle}" (Topic: ${courseTopic || courseTitle}, Academic Level: ${courseLevel})`,
        moduleTitle ? `Module: "${moduleTitle}"` : "",
        lessonSummary ? `Lesson Scope: "${lessonSummary}"` : "",
        existingHeadings.length > 0
          ? `Already Covered Sections (DO NOT repeat; advance beyond these into deeper theory, boundary conditions, comparative trade-offs, and multi-step applications):\n- ${existingHeadings.join("\n- ")}`
          : "",
        existingQuestions.length > 0
          ? `Existing Quiz Items (DO NOT duplicate these):\n- ${existingQuestions.join("\n- ")}`
          : "",
        examInstruction,
        `Pedagogical Requirements:`,
        `1. Provide exactly 2 progressive deeper teaching sections (150-190 words of structured academic prose each):`,
        `   - Section A: Theoretical Nuance, Boundary Conditions, or Underlying Rationale.`,
        `   - Section B: Multi-Step Application, Comparative Analysis, or Complex Problem Resolution.`,
        `2. Structure each 'workedExample' clearly with "Given: ...", "Approach: ...", "Step-by-Step Resolution: ...", and "Verification: ...".`,
        `3. Never repeat "${lessonTitle}" or any existing section heading as a heading.`,
        `4. Write EXACTLY 2 analytical multiple-choice quiz questions (4 options each, 0-based correctIndex, authoritative step-by-step explanation) directly assessing these 2 deeper sections.`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const normalizedLessonTitle = lessonTitle.trim().toLowerCase();
      const idBatch = Date.now().toString(36);

      const expansion = await generateValidatedJsonWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are a senior academic lecturer conducting an advanced seminar extension. Deliver 2 rigorous, tightly structured deeper instructional sections with verified step-by-step worked demonstrations and exactly 2 analytical multiple-choice questions testing those deeper insights.",
            thinkingConfig: { thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: { type: Type.STRING },
                      content: { type: Type.STRING },
                      hasCodeOrFormula: { type: Type.BOOLEAN },
                      codeOrFormulaLabel: { type: Type.STRING },
                      codeOrFormulaLanguage: { type: Type.STRING },
                      codeOrFormulaSnippet: { type: Type.STRING },
                      workedExample: { type: Type.STRING },
                      commonMistake: { type: Type.STRING },
                      keyInsight: { type: Type.STRING },
                    },
                    required: [
                      "heading",
                      "content",
                      "hasCodeOrFormula",
                      "workedExample",
                      "commonMistake",
                      "keyInsight",
                    ],
                  },
                },
                quiz: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: ["question", "options", "correctIndex", "explanation"],
                  },
                },
              },
              required: ["sections", "quiz"],
            },
          },
        }),
        (parsed) => {
          const sections = Array.isArray(parsed.sections)
            ? parsed.sections
                .slice(0, 3)
                .map((sec: Record<string, unknown>, idx: number) => {
                  const rawHeading = String(sec.heading ?? "").trim();
                  const heading =
                    !rawHeading || rawHeading.toLowerCase() === normalizedLessonTitle
                      ? `Deeper Exploration ${idx + 1}`
                      : rawHeading;
                  const body = String(sec.content ?? "").trim();
                  return {
                    heading,
                    content: body,
                    codeOrFormula:
                      sec.hasCodeOrFormula && sec.codeOrFormulaSnippet
                        ? {
                            label: String(sec.codeOrFormulaLabel ?? "Reference"),
                            language: String(sec.codeOrFormulaLanguage ?? "text"),
                            snippet: String(sec.codeOrFormulaSnippet ?? ""),
                          }
                        : undefined,
                    workedExample: sec.workedExample ? String(sec.workedExample) : undefined,
                    commonMistake: sec.commonMistake ? String(sec.commonMistake) : undefined,
                    keyInsight: String(sec.keyInsight ?? ""),
                  };
                })
                .filter((sec) => sec.content.length > 0)
            : [];

          const quiz = Array.isArray(parsed.quiz)
            ? parsed.quiz
                .map((q: Record<string, unknown>, idx: number) => {
                  const options = Array.isArray(q.options)
                    ? q.options.map((o) => String(o).trim()).filter(Boolean)
                    : [];
                  const rawIdx = Number(q.correctIndex) || 0;
                  const safeIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), rawIdx));
                  return {
                    id: `${lessonId}_q_tf_${idBatch}_${idx + 1}`,
                    question: String(q.question ?? "").trim(),
                    options,
                    correctIndex: safeIdx,
                    explanation: String(q.explanation ?? "").trim(),
                  };
                })
                .filter((q) => q.question.length > 0 && q.options.length >= 2)
                .slice(0, 2)
            : [];

          if (sections.length === 0 || quiz.length < 2) {
            return null;
          }

          return { sections, quiz };
        },
        ThinkingLevel.LOW,
        true
      );

      res.json(expansion);
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/lessons/ask", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "lesson-ask", 30, 15, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack)
        ? rawExamTrack
        : undefined;
      const lessonTitle = sanitizeSingleLine(req.body.lessonTitle, 250);
      const lessonSummary = sanitizeText(req.body.lessonSummary, 1000);
      const question = sanitizeText(req.body.question, 1200);
      const history = Array.isArray(req.body.history) ? req.body.history : [];

      if (!question || question.length > 1200) {
        res.status(400).json({ error: "Please enter a valid question under 1200 characters." });
        return;
      }

      const ai = getGeminiClient();

      const recentHistory = history
        .slice(-6)
        .filter(isPlainObject)
        .map(
          (m) =>
            `${m.role === "user" ? "Student" : "Tutor"}: ${sanitizeText(m.text, 1500)}`
        )
        .join("\n");

      const prompt = [
        `Course: ${courseTitle} (${courseLevel}${examTrack ? `, ${examTrack} Exam Prep` : ""})`,
        `Current Lesson: ${lessonTitle}`,
        lessonSummary ? `Lesson Focus: ${lessonSummary}` : "",
        recentHistory ? `Recent Conversation:\n${recentHistory}` : "",
        `Student Question: ${question}`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const response = await generateWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are an authoritative, supportive university instructor mentoring a student one-on-one. Always verify every fact, formula, and derivation before answering. Structure every reply cleanly in plain text (avoid raw markdown asterisks ** or # headings) using these exact four labeled sections separated by blank lines:\nDirect Answer: <1-2 clear, decisive sentences answering the question>\nStructured Breakdown:\n1. <first key principle or step>\n2. <second key principle or step>\n3. <third step or boundary condition if relevant>\nIllustrative Example: <1 concrete, domain-accurate worked illustration>\nTakeaway & Check: <1 concise principle summary or brief comprehension check question>",
            thinkingConfig: { thinkingLevel },
          },
        }),
        ThinkingLevel.LOW
      );

      const answerText = (response.text ?? "").trim();
      if (!answerText) {
        res.status(502).json({
          error: "The tutor could not generate an answer for that question. Please try rephrasing.",
        });
        return;
      }

      res.json({ answer: answerText });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/lessons/evaluate-exercise", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "lesson-eval", 20, 10, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const lessonTitle = sanitizeSingleLine(req.body.lessonTitle, 250);
      const exercisePrompt = sanitizeText(req.body.exercisePrompt, 2000);
      const sampleSolution = sanitizeText(req.body.sampleSolution, 4000);
      const studentAnswer = sanitizeText(req.body.studentAnswer, 4000);

      if (!studentAnswer || studentAnswer.length < 5 || studentAnswer.length > 4000) {
        res.status(400).json({
          error: "Please write a solution attempt between 5 and 4000 characters.",
        });
        return;
      }

      const ai = getGeminiClient();

      const prompt = [
        `Course: ${courseTitle}`,
        `Lesson: ${lessonTitle}`,
        `Practice Prompt: ${exercisePrompt}`,
        `Reference Solution: ${sampleSolution}`,
        `Student's Attempt: ${studentAnswer}`,
        `Evaluate the student's response constructively against the core principles in the reference solution.`,
      ].join("\n\n");

      const response = await generateWithFallback(ai, (model, thinkingLevel) => ({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            "You are a senior academic examiner evaluating a student's applied practice response against a formal rubric. Maintain a professional, constructive, encouraging tone. Assess conceptual accuracy, logical methodology, and completeness: clearly identify what principles the student applied correctly in 'strengths', specify any analytical gap or misconception with a corrective explanation in 'improvements', and provide one concrete next study action in 'nextStep'.",
          thinkingConfig: { thinkingLevel },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              status: {
                type: Type.STRING,
                description: "One of: Strong Understanding, Developing, Needs Revision",
              },
              strengths: { type: Type.STRING },
              improvements: { type: Type.STRING },
              nextStep: { type: Type.STRING },
            },
            required: ["status", "strengths", "improvements", "nextStep"],
          },
        },
      }));

      const feedback = parseModelJson<Record<string, unknown>>(response.text ?? "{}");
      res.json({ feedback });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/courses/final-exam/generate", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "final-exam", 10, 5, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const courseTopic = sanitizeSingleLine(req.body.courseTopic, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack)
        ? rawExamTrack
        : undefined;
      const modules = Array.isArray(req.body.modules)
        ? req.body.modules.slice(0, 10).filter(isPlainObject)
        : [];

      if (!courseTitle || modules.length === 0) {
        res.status(400).json({ error: "Missing course curriculum details to generate the final exam." });
        return;
      }

      const ai = getGeminiClient();

      const curriculumSummary = modules
        .map((mod, idx: number) => {
          const modIndex = Number(mod.index) || idx + 1;
          const modTitle = sanitizeSingleLine(mod.title, 200) || `Module ${modIndex}`;
          const modDesc = sanitizeText(mod.description, 400);
          const lessons = Array.isArray(mod.lessons)
            ? mod.lessons
                .slice(0, 10)
                .filter(isPlainObject)
                .map((les, lIdx: number) => {
                  const lesTitle = sanitizeSingleLine(les.title, 200) || `Lesson ${lIdx + 1}`;
                  const lesSummary = sanitizeText(les.summary, 400);
                  const concepts = Array.isArray(les.keyConcepts)
                    ? les.keyConcepts
                        .slice(0, 10)
                        .map((c) => sanitizeSingleLine(c, 80))
                        .filter(Boolean)
                        .join(", ")
                    : "";
                  return `  - ${modIndex}.${Number(les.lessonIndex) || lIdx + 1} ${lesTitle}: ${lesSummary}${concepts ? ` (Key concepts: ${concepts})` : ""}`;
                })
                .join("\n")
            : "";
          return `Module ${modIndex}: ${modTitle}\n${modDesc}\n${lessons}`;
        })
        .join("\n\n");

      const prompt = [
        `Create a comprehensive Final Course Examination to test the student's mastery of everything they learned in this course.`,
        `Course: "${courseTitle}" (Topic: ${courseTopic || courseTitle}, Level: ${courseLevel})`,
        examTrack ? `Exam Track: ${examTrack} (match authentic ${examTrack} exam rigor and style).` : "",
        `Course Curriculum Covered:`,
        curriculumSummary,
        `Requirements:`,
        `1. Generate 10 high-quality multiple-choice questions (4 distinct options per question) distributed across all modules in the course.`,
        `2. Set moduleReference on each question to the module it tests (e.g., "Module 1: ...").`,
        `3. Verify every fact, formula, calculation, and rule so ONLY ONE option is unambiguously correct and correctIndex matches the 0-based index.`,
        `4. Write clear, student-friendly explanations for each question.`,
        `5. Include 1 integrative capstonePrompt (with capstoneHint and capstoneSampleSolution) that ties multiple modules together.`,
        `6. Passing score is 50% (students who score below 50% fail the course).`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const response = await generateWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are a chief examiner designing a fair, rigorous, crystal-clear final course exam. Verify every question, calculation, and correct answer index carefully so there are zero ambiguities.",
            thinkingConfig: { thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: "Title of the final examination.",
                },
                overview: {
                  type: Type.STRING,
                  description: "2 concise sentences explaining what the exam tests and the 50% passing mark.",
                },
                estimatedMinutes: { type: Type.INTEGER },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      moduleReference: {
                        type: Type.STRING,
                        description: "The module name or number this question tests.",
                      },
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: [
                      "moduleReference",
                      "question",
                      "options",
                      "correctIndex",
                      "explanation",
                    ],
                  },
                },
                capstonePrompt: { type: Type.STRING },
                capstoneHint: { type: Type.STRING },
                capstoneSampleSolution: { type: Type.STRING },
              },
              required: [
                "title",
                "overview",
                "estimatedMinutes",
                "questions",
                "capstonePrompt",
                "capstoneHint",
                "capstoneSampleSolution",
              ],
            },
          },
        }),
        ThinkingLevel.LOW
      );

      const rawText = (response.text ?? "{}").trim();
      const parsed = parseModelJson<Record<string, unknown>>(rawText);

      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
            .map((q: Record<string, unknown>, idx: number) => {
              const options = Array.isArray(q.options)
                ? q.options.map((o) => String(o).trim()).filter(Boolean)
                : [];
              const rawIdx = Number(q.correctIndex) || 0;
              const safeIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), rawIdx));
              return {
                id: `final_q_${Date.now()}_${idx + 1}`,
                moduleReference: String(q.moduleReference ?? "Course Review"),
                question: String(q.question ?? "").trim(),
                options,
                correctIndex: safeIdx,
                explanation: String(q.explanation ?? "").trim(),
              };
            })
            .filter((q) => q.question.length > 0 && q.options.length >= 2)
        : [];

      if (questions.length === 0) {
        res.status(502).json({
          error: "Unable to generate valid exam questions. Please try again.",
        });
        return;
      }

      const exam = {
        title: String(parsed.title ?? `Final Course Exam: ${courseTitle}`),
        overview: String(
          parsed.overview ??
            "This comprehensive exam tests your understanding across all modules of the course. A score of 50% or higher is required to pass."
        ),
        estimatedMinutes: Number(parsed.estimatedMinutes) || 20,
        passingScorePercent: 50,
        questions,
        capstonePrompt: String(parsed.capstonePrompt ?? ""),
        capstoneHint: String(parsed.capstoneHint ?? ""),
        capstoneSampleSolution: String(parsed.capstoneSampleSolution ?? ""),
      };

      res.json({ exam });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/courses/final-exam/performance-report", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "exam-report", 20, 10, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }

      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const courseTopic = sanitizeSingleLine(req.body.courseTopic, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";

      if (!courseTitle) {
        res.status(400).json({ error: "Missing course details for performance report." });
        return;
      }

      const finalScore = Math.max(0, Number(req.body.finalExamScore) || 0);
      const finalTotal = Math.max(1, Number(req.body.finalExamTotal) || 1);
      const finalPct = Math.min(100, Math.max(0, Number(req.body.finalExamPercentage) || 0));
      const passed = Boolean(req.body.passed);

      const quizScore = Math.max(0, Number(req.body.totalQuizScore) || 0);
      const quizTotal = Math.max(0, Number(req.body.totalQuizPossible) || 0);
      const quizPct = quizTotal > 0 ? Math.round((quizScore / quizTotal) * 100) : 0;

      const moduleBreakdown = Array.isArray(req.body.moduleBreakdown)
        ? req.body.moduleBreakdown
            .slice(0, 12)
            .filter(isPlainObject)
            .map((m) => ({
              moduleRef: sanitizeSingleLine(m.moduleRef, 160),
              correct: Math.max(0, Number(m.correct) || 0),
              total: Math.max(1, Number(m.total) || 1),
            }))
            .filter((m) => m.moduleRef)
        : [];

      const missedQuestions = Array.isArray(req.body.missedQuestions)
        ? req.body.missedQuestions
            .slice(0, 10)
            .filter(isPlainObject)
            .map((q) => ({
              moduleReference: sanitizeSingleLine(q.moduleReference, 140),
              question: sanitizeText(q.question, 240),
            }))
            .filter((q) => q.question)
        : [];

      const lessonQuizSummary = Array.isArray(req.body.lessonQuizSummary)
        ? req.body.lessonQuizSummary
            .slice(0, 20)
            .filter(isPlainObject)
            .map((l) => ({
              lessonTitle: sanitizeSingleLine(l.lessonTitle, 160),
              score: Math.max(0, Number(l.score) || 0),
              total: Math.max(1, Number(l.total) || 1),
            }))
            .filter((l) => l.lessonTitle)
        : [];

      const ai = getGeminiClient();

      const prompt = [
        `Write a formal, encouraging, insightful academic performance evaluation for a student who just completed the Final Course Examination.`,
        `Course: "${courseTitle}" (Topic: ${courseTopic || courseTitle}, Level: ${courseLevel})`,
        `Final Exam Result: ${finalScore}/${finalTotal} (${finalPct}% — ${passed ? "Passed" : "Did Not Pass; 50% required"})`,
        quizTotal > 0
          ? `Cumulative Lesson Quiz Score across course: ${quizScore}/${quizTotal} (${quizPct}%)`
          : `Lesson Quiz Record: No prior lesson quizzes recorded`,
        moduleBreakdown.length > 0
          ? `Final Exam Breakdown by Area:\n${moduleBreakdown
              .map((m) => `- ${m.moduleRef}: ${m.correct}/${m.total}`)
              .join("\n")}`
          : "",
        lessonQuizSummary.length > 0
          ? `Lesson Quiz Scores:\n${lessonQuizSummary
              .map((l) => `- ${l.lessonTitle}: ${l.score}/${l.total}`)
              .join("\n")}`
          : "",
        missedQuestions.length > 0
          ? `Topics Missed on Final Exam:\n${missedQuestions
              .map((q) => `- [${q.moduleReference}] ${q.question}`)
              .join("\n")}`
          : `Missed Topics: None — achieved a clean score on the final exam.`,
        `Instructions:`,
        `- overallStatement: 2-3 polished, professional sentences summarizing the student's academic standing, referencing both their final exam result and lesson quiz consistency.`,
        `- strengths: 2-4 crisp bullet statements naming the specific modules, lessons, or skills where the student performed strongly.`,
        `- weaknesses: 2-4 crisp, constructive bullet statements naming specific areas of weakness to reinforce (or advanced stretch refinements if they scored 100%).`,
        `- recommendation: 1-2 clear sentences advising their immediate next study step.`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const report = await generateValidatedJsonWithFallback(
        ai,
        (model, thinkingLevel) => ({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              "You are a senior academic dean writing a formal, personalized end-of-course performance evaluation. Be specific to the student's actual module and quiz data, accurate, fair, and constructive.",
            thinkingConfig: { thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overallStatement: { type: Type.STRING },
                strengths: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                weaknesses: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                recommendation: { type: Type.STRING },
              },
              required: ["overallStatement", "strengths", "weaknesses", "recommendation"],
            },
          },
        }),
        (parsed) => {
          const overallStatement = String(parsed.overallStatement ?? "").trim();
          const strengths = Array.isArray(parsed.strengths)
            ? parsed.strengths.map((s: unknown) => String(s).trim()).filter(Boolean)
            : [];
          const weaknesses = Array.isArray(parsed.weaknesses)
            ? parsed.weaknesses.map((w: unknown) => String(w).trim()).filter(Boolean)
            : [];
          const recommendation = String(parsed.recommendation ?? "").trim();

          if (!overallStatement || strengths.length === 0 || weaknesses.length === 0) {
            return null;
          }
          return {
            overallStatement,
            strengths: strengths.slice(0, 4),
            weaknesses: weaknesses.slice(0, 4),
            recommendation:
              recommendation ||
              "Continue building on your strongest foundations while revisiting any missed concepts.",
            generatedAt: new Date().toISOString(),
          };
        },
        ThinkingLevel.LOW,
        true
      );

      res.json({ report });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post("/api/lessons/visual", async (req: Request, res: Response) => {
    if (!(await resolveAiCallerAndRateLimit(req, res, "lesson-visual", 45, 20, 15 * 60 * 1000))) {
      return;
    }
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: "Invalid request payload." });
        return;
      }

      const rawScope = sanitizeSingleLine(req.body.scope, 16).toLowerCase();
      const scope = rawScope === "course" ? "course" : "lesson";
      const courseTitle = sanitizeSingleLine(req.body.courseTitle, 250);
      const courseTopic = sanitizeSingleLine(req.body.courseTopic, 250);
      const rawCourseLevel = sanitizeSingleLine(req.body.courseLevel, 40);
      const courseLevel = ALLOWED_LEVELS.has(rawCourseLevel) ? rawCourseLevel : "Intermediate";
      const discipline = sanitizeSingleLine(req.body.discipline, 40);
      const rawExamTrack = sanitizeSingleLine(req.body.examTrack, 20).toUpperCase();
      const examTrack = ALLOWED_EXAM_TRACKS.has(rawExamTrack) ? rawExamTrack : undefined;
      const moduleTitle = sanitizeSingleLine(req.body.moduleTitle, 250);
      const lessonTitle = sanitizeSingleLine(req.body.lessonTitle, 250);
      const lessonSummary = sanitizeText(req.body.lessonSummary, 800);
      const keyConcepts = Array.isArray(req.body.keyConcepts)
        ? req.body.keyConcepts
            .slice(0, 8)
            .map((c: unknown) => sanitizeSingleLine(c, 100))
            .filter(Boolean)
        : [];

      if (!courseTitle || (scope === "lesson" && !lessonTitle)) {
        res.status(400).json({ error: "Missing course or lesson details for visual generation." });
        return;
      }

      const ai = getGeminiClient();
      const visual = await generateCourseOrLessonVisual(
        ai,
        {
          scope,
          courseTitle,
          courseTopic: courseTopic || courseTitle,
          courseLevel,
          discipline: discipline || undefined,
          examTrack,
          moduleTitle: moduleTitle || undefined,
          lessonTitle: lessonTitle || undefined,
          lessonSummary: lessonSummary || undefined,
          keyConcepts,
        },
        generateWithFallback,
        parseModelJson
      );

      res.json({ visual });
    } catch (err: unknown) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API route not found." });
  });

  // Generic error handler prevents malformed JSON / oversized payload stack trace leaks
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { type?: string; status?: number };
    if (errObj?.type === "entity.too.large" || errObj?.status === 413) {
      res.status(413).json({ error: "Request payload exceeds the maximum allowed size." });
      return;
    }
    if (err instanceof SyntaxError && errObj?.status === 400) {
      res.status(400).json({ error: "Malformed JSON request body." });
      return;
    }
    res.status(500).json({ error: "An unexpected server error occurred." });
  });

  if (enableStaticAndVite) {
    if (process.env.NODE_ENV !== "production") {
      const vitePkg = "vite";
      const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(resolvedDirname, "dist");
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  return app;
}

export async function startServer() {
  const app = await createApp({ enableStaticAndVite: true });
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Aprendiendo ai server listening on http://localhost:${PORT}`);
  });
}

if (
  !process.env.VERCEL &&
  !process.env.VERCEL_ENV &&
  !process.env.NETLIFY &&
  !process.env.AWS_LAMBDA_FUNCTION_NAME
) {
  startServer().catch((err) => {
    console.error(
      "Failed to start server:",
      err instanceof Error ? redactSecretStrings(err.message) : "unknown_error"
    );
    process.exit(1);
  });
}
