import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { isPlainObject, sanitizeSingleLine, sanitizeText } from "./security.ts";

export type VisualTone = "blue" | "emerald" | "amber" | "coral" | "slate" | "violet";

export interface VisualRequestContext {
  scope: "course" | "lesson";
  courseTitle: string;
  courseTopic: string;
  courseLevel: string;
  discipline?: string;
  examTrack?: string;
  moduleTitle?: string;
  lessonTitle?: string;
  lessonSummary?: string;
  keyConcepts?: string[];
}

export interface SanitizedCourseVisual {
  source: "diagram" | "openai";
  title: string;
  caption: string;
  alt: string;
  visualType: "diagram" | "process" | "anatomy" | "chart" | "timeline" | "architecture";
  theme: "science" | "tech" | "humanities" | "math" | "business";
  elements?: Record<string, unknown>[];
  legend?: { label: string; color: string }[];
  imageDataUrl?: string;
  generatedAt: string;
}

const ALLOWED_VISUAL_TYPES = new Set([
  "diagram",
  "process",
  "anatomy",
  "chart",
  "timeline",
  "architecture",
]);

const ALLOWED_THEMES = new Set([
  "science",
  "tech",
  "humanities",
  "math",
  "business",
]);

const ALLOWED_TONES = new Set<VisualTone>([
  "blue",
  "emerald",
  "amber",
  "coral",
  "slate",
  "violet",
]);

const SAFE_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;
const SAFE_POINTS_RE = /^[0-9.,\s-]+$/;
const BASE64_RE = /^[A-Za-z0-9+/=\r\n]+$/;

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 10) / 10));
}

const NAMED_SCHOLARLY_COLORS: Record<string, string> = {
  blue: "#1D4ED8",
  lightblue: "#EFF6FF",
  sky: "#0284C7",
  cyan: "#0891B2",
  teal: "#0D9488",
  emerald: "#059669",
  green: "#059669",
  lightgreen: "#ECFDF5",
  amber: "#D97706",
  yellow: "#EAB308",
  orange: "#EA580C",
  coral: "#DC2626",
  red: "#DC2626",
  violet: "#7C3AED",
  purple: "#7C3AED",
  slate: "#334155",
  gray: "#475569",
  grey: "#475569",
  black: "#0F172A",
  white: "#FFFFFF",
};

function sanitizeColor(val: unknown, fallback: string, allowNone = true): string {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim();
  if (allowNone && trimmed.toLowerCase() === "none") return "none";
  if (SAFE_HEX_RE.test(trimmed)) return trimmed;
  const named = NAMED_SCHOLARLY_COLORS[trimmed.toLowerCase().replace(/[\s_-]+/g, "")];
  if (named) return named;
  return fallback;
}

function sanitizePathData(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const cleaned = val.trim();
  if (!cleaned || cleaned.length > 600) return null;
  if (!SAFE_PATH_RE.test(cleaned)) return null;
  if (!/[Mm]/.test(cleaned)) return null;
  return cleaned;
}

function sanitizePolygonPoints(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const cleaned = val.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length > 240) return null;
  if (!SAFE_POINTS_RE.test(cleaned)) return null;
  return cleaned;
}

function sanitizeVisualElement(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const rawKind = sanitizeSingleLine(raw.kind, 20).toLowerCase();
  const kind = rawKind === "arrow" ? "line" : rawKind;

  if (kind === "rect" || kind === "box") {
    const x = clampNum(raw.x, 12, 740, 80);
    const y = clampNum(raw.y, 16, 400, 80);
    const width = clampNum(raw.width ?? raw.w, 20, Math.max(20, 788 - x), 130);
    const height = clampNum(raw.height ?? raw.h, 20, Math.max(20, 424 - y), 56);
    const label = sanitizeSingleLine(raw.label ?? raw.title ?? raw.text, 42);
    const sublabel = sanitizeSingleLine(raw.sublabel ?? raw.detail, 48);
    return {
      kind: "rect",
      x,
      y,
      width,
      height,
      rx: clampNum(raw.rx, 0, 28, 10),
      fill: sanitizeColor(raw.fill, "#EFF6FF"),
      stroke: sanitizeColor(raw.stroke, "#1D4ED8"),
      strokeWidth: clampNum(raw.strokeWidth, 0, 6, 1.5),
      opacity: clampNum(raw.opacity, 0.15, 1, 1),
      dashed: Boolean(raw.dashed),
      ...(label ? { label } : {}),
      ...(sublabel ? { sublabel } : {}),
      ...(raw.labelColor
        ? { labelColor: sanitizeColor(raw.labelColor, "#0F172A", false) }
        : {}),
    };
  }

  if (kind === "circle") {
    const r = clampNum(raw.r, 6, 175, 36);
    const cx = clampNum(raw.cx ?? raw.x, r + 10, 790 - r, 400);
    const cy = clampNum(raw.cy ?? raw.y, r + 10, 430 - r, 220);
    const label = sanitizeSingleLine(raw.label ?? raw.title ?? raw.text, 38);
    const sublabel = sanitizeSingleLine(raw.sublabel ?? raw.detail, 42);
    return {
      kind: "circle",
      cx,
      cy,
      r,
      fill: sanitizeColor(raw.fill, "#EFF6FF"),
      stroke: sanitizeColor(raw.stroke, "#0284C7"),
      strokeWidth: clampNum(raw.strokeWidth, 0, 6, 2),
      opacity: clampNum(raw.opacity, 0.15, 1, 1),
      dashed: Boolean(raw.dashed),
      ...(label ? { label } : {}),
      ...(sublabel ? { sublabel } : {}),
      ...(raw.labelColor
        ? { labelColor: sanitizeColor(raw.labelColor, "#0F172A", false) }
        : {}),
    };
  }

  if (kind === "ellipse") {
    const rx = clampNum(raw.rx, 10, 280, 90);
    const ry = clampNum(raw.ry, 10, 175, 55);
    const cx = clampNum(raw.cx ?? raw.x, rx + 10, 790 - rx, 400);
    const cy = clampNum(raw.cy ?? raw.y, ry + 10, 430 - ry, 220);
    const label = sanitizeSingleLine(raw.label ?? raw.title ?? raw.text, 38);
    return {
      kind: "ellipse",
      cx,
      cy,
      rx,
      ry,
      fill: sanitizeColor(raw.fill, "#ECFDF5"),
      stroke: sanitizeColor(raw.stroke, "#059669"),
      strokeWidth: clampNum(raw.strokeWidth, 0, 6, 2),
      opacity: clampNum(raw.opacity, 0.15, 1, 1),
      dashed: Boolean(raw.dashed),
      ...(label ? { label } : {}),
      ...(raw.labelColor
        ? { labelColor: sanitizeColor(raw.labelColor, "#0F172A", false) }
        : {}),
    };
  }

  if (kind === "path") {
    const d = sanitizePathData(raw.d);
    if (!d) return null;
    return {
      kind: "path",
      d,
      fill: sanitizeColor(raw.fill, "none"),
      stroke: sanitizeColor(raw.stroke, "#1D4ED8"),
      strokeWidth: clampNum(raw.strokeWidth, 1, 8, 2.5),
      opacity: clampNum(raw.opacity, 0.2, 1, 1),
      dashed: Boolean(raw.dashed),
      arrowEnd: Boolean(raw.arrowEnd),
    };
  }

  if (kind === "line") {
    const x1 = clampNum(raw.x1 ?? raw.x, 12, 788, 100);
    const y1 = clampNum(raw.y1 ?? raw.y, 12, 428, 220);
    const x2 = clampNum(raw.x2 ?? raw.pointerX, 12, 788, Math.min(760, x1 + 120));
    const y2 = clampNum(raw.y2 ?? raw.pointerY, 12, 428, y1);
    const label = sanitizeSingleLine(raw.label ?? raw.text, 34);
    return {
      kind: "line",
      x1,
      y1,
      x2,
      y2,
      stroke: sanitizeColor(raw.stroke, "#334155", false),
      strokeWidth: clampNum(raw.strokeWidth, 1, 6, 2),
      opacity: clampNum(raw.opacity, 0.25, 1, 1),
      dashed: Boolean(raw.dashed),
      arrowEnd: rawKind === "arrow" ? true : Boolean(raw.arrowEnd),
      ...(label ? { label } : {}),
    };
  }

  if (kind === "polygon") {
    const points = sanitizePolygonPoints(raw.points);
    if (!points) return null;
    return {
      kind: "polygon",
      points,
      fill: sanitizeColor(raw.fill, "#EFF6FF"),
      stroke: sanitizeColor(raw.stroke, "#1D4ED8"),
      strokeWidth: clampNum(raw.strokeWidth, 0, 5, 1.5),
      opacity: clampNum(raw.opacity, 0.15, 1, 1),
    };
  }

  if (kind === "callout") {
    const title = sanitizeSingleLine(raw.title ?? raw.label ?? raw.text, 34);
    if (!title) return null;
    const width = clampNum(raw.width ?? raw.w, 125, 225, 168);
    const x = clampNum(raw.x, 16, 784 - width, 32);
    const y = clampNum(raw.y, 18, 365, 40);
    const rawTone = sanitizeSingleLine(raw.tone, 16).toLowerCase() as VisualTone;
    const tone: VisualTone = ALLOWED_TONES.has(rawTone) ? rawTone : "blue";
    const detail = sanitizeSingleLine(raw.detail ?? raw.sublabel, 76);
    const pxRaw = raw.pointerX ?? raw.x2;
    const pyRaw = raw.pointerY ?? raw.y2;
    const hasPointer = typeof pxRaw === "number" && typeof pyRaw === "number";
    return {
      kind: "callout",
      x,
      y,
      width,
      title,
      ...(detail ? { detail } : {}),
      tone,
      ...(hasPointer
        ? {
            pointerX: clampNum(pxRaw, 20, 780, 400),
            pointerY: clampNum(pyRaw, 20, 420, 220),
          }
        : {}),
    };
  }

  if (kind === "label" || kind === "text") {
    const text = sanitizeSingleLine(raw.text ?? raw.label ?? raw.title, 56);
    if (!text) return null;
    const rawSize = sanitizeSingleLine(raw.size, 10);
    const rawWeight = sanitizeSingleLine(raw.weight, 12);
    const rawAlign = sanitizeSingleLine(raw.align, 10);
    return {
      kind: "label",
      x: clampNum(raw.x ?? raw.cx, 20, 780, 400),
      y: clampNum(raw.y ?? raw.cy, 20, 425, 40),
      text,
      size: rawSize === "lg" || rawSize === "sm" ? rawSize : "md",
      weight:
        rawWeight === "bold" || rawWeight === "normal" ? rawWeight : "semibold",
      align:
        rawAlign === "start" || rawAlign === "end" ? rawAlign : "middle",
      color: sanitizeColor(raw.color ?? raw.fill ?? raw.stroke, "#0F172A", false),
    };
  }

  return null;
}

async function tryOpenAiCourseImage(
  ctx: VisualRequestContext
): Promise<SanitizedCourseVisual | null> {
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openAiKey) return null;

  const subjectLine =
    ctx.scope === "lesson" && ctx.lessonTitle
      ? `"${ctx.lessonTitle}" in the course "${ctx.courseTitle}" (${ctx.courseTopic})`
      : `the course "${ctx.courseTitle}" (${ctx.courseTopic})`;

  const focusHints = [
    ctx.lessonSummary ? `Key focus: ${ctx.lessonSummary}` : "",
    ctx.keyConcepts && ctx.keyConcepts.length > 0
      ? `Core concepts: ${ctx.keyConcepts.slice(0, 5).join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join(". ");

  const prompt = [
    `Clean, crisp, textbook-quality educational illustration representing ${subjectLine}.`,
    focusHints,
    `Style: high-resolution scholarly editorial illustration or scientific diagram on a clean light slate background, clear visual hierarchy, legible educational composition, zero cluttered watermarks.`,
  ]
    .filter(Boolean)
    .join(" ");

  const callOpenAi = async (
    body: Record<string, unknown>
  ): Promise<string | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const json = (await response.json().catch(() => null)) as {
        data?: Array<{ b64_json?: string }>;
      } | null;
      const b64 = json?.data?.[0]?.b64_json;
      if (!b64 || !BASE64_RE.test(b64)) return null;
      return `data:image/png;base64,${b64.replace(/\s+/g, "")}`;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  let dataUrl = await callOpenAi({
    model: "gpt-image-1",
    prompt,
    n: 1,
    size: "1536x1024",
    quality: "low",
  });

  if (!dataUrl) {
    dataUrl = await callOpenAi({
      model: "dall-e-3",
      prompt,
      n: 1,
      size: "1024x1024",
      response_format: "b64_json",
    });
  }

  if (!dataUrl) return null;

  const title =
    ctx.scope === "lesson" && ctx.lessonTitle
      ? ctx.lessonTitle
      : ctx.courseTitle;

  return {
    source: "openai",
    title: sanitizeSingleLine(title, 90),
    caption: sanitizeText(
      ctx.lessonSummary ||
        `Visual illustration for ${ctx.courseTopic} (${ctx.courseLevel}).`,
      240
    ),
    alt: sanitizeSingleLine(`Educational illustration for ${title}`, 140),
    visualType: "diagram",
    theme: "science",
    imageDataUrl: dataUrl,
    generatedAt: new Date().toISOString(),
  };
}

const TONE_FILL_BG: Record<VisualTone, string> = {
  blue: "#EFF6FF",
  emerald: "#ECFDF5",
  amber: "#FFFBEB",
  coral: "#FEF2F2",
  violet: "#F5F3FF",
  slate: "#F8FAFC",
};

const TONE_STROKE: Record<VisualTone, string> = {
  blue: "#1D4ED8",
  emerald: "#059669",
  amber: "#D97706",
  coral: "#DC2626",
  violet: "#7C3AED",
  slate: "#334155",
};

function resolveTone(val: unknown): VisualTone {
  const s = sanitizeSingleLine(val, 20).toLowerCase();
  if (s === "green" || s === "emerald" || s === "teal") return "emerald";
  if (s === "amber" || s === "yellow" || s === "orange") return "amber";
  if (s === "coral" || s === "red") return "coral";
  if (s === "violet" || s === "purple") return "violet";
  if (s === "slate" || s === "gray" || s === "grey") return "slate";
  return "blue";
}

export async function generateCourseOrLessonVisual(
  ai: GoogleGenAI,
  ctx: VisualRequestContext,
  generateWithFallback: (
    ai: GoogleGenAI,
    buildParams: (
      model: string,
      thinkingLevel: ThinkingLevel
    ) => Parameters<GoogleGenAI["models"]["generateContent"]>[0],
    primaryThinking?: ThinkingLevel,
    preferFastModel?: boolean
  ) => Promise<{ text?: string }>,
  parseModelJson: <T extends Record<string, unknown>>(rawText: string) => T
): Promise<SanitizedCourseVisual> {
  // Optional OpenAI raster image generation when OPENAI_API_KEY is configured with credits
  const openAiVisual = await tryOpenAiCourseImage(ctx);
  if (openAiVisual) {
    return openAiVisual;
  }

  const subjectTarget =
    ctx.scope === "lesson" && ctx.lessonTitle
      ? `Lesson "${ctx.lessonTitle}" (Module: "${ctx.moduleTitle || "Core Module"}") inside Course "${ctx.courseTitle}"`
      : `Course "${ctx.courseTitle}" (Topic: "${ctx.courseTopic}")`;

  const prompt = [
    `Design a clear, expressive, textbook-grade educational illustration/diagram on an 800x440 coordinate canvas for a student studying ${subjectTarget}.`,
    `Level: ${ctx.courseLevel}${ctx.discipline ? ` · Discipline: ${ctx.discipline}` : ""}${ctx.examTrack ? ` · ${ctx.examTrack} Exam Prep` : ""}`,
    ctx.lessonSummary ? `Focus Summary: ${ctx.lessonSummary}` : "",
    ctx.keyConcepts && ctx.keyConcepts.length > 0
      ? `Key Concepts to Illustrate Visually: ${ctx.keyConcepts.slice(0, 6).join(", ")}`
      : "",
    `Canvas Layout & Design Rules (800 x 440 viewBox):`,
    `1. Draw the central visual model in x: 220..580, y: 55..385 using 'shapes' (6 to 11 shapes):`,
    `   - kind="ellipse" or "circle": x,y is the top-left bounding box corner, width and height are the full width/height (e.g., x:260, y:100, width:280, height:220 draws a large cell/organ/atom centered at 400,210).`,
    `   - kind="rect": x,y,width,height draws rounded structural blocks, bars, stages, or layers.`,
    `   - kind="path": provide valid SVG path 'd' inside x:220..580, y:55..385 for curves, waves, parabola arcs, DNA strands, or organ outlines.`,
    `   - kind="polygon": provide 'points' string for triangles, prisms, or pyramids.`,
    `   - Choose semantic tone colors: "blue", "emerald", "amber", "coral", "violet", or "slate". Keep every shape label short (<= 24 chars) or empty "" if it is an outer frame.`,
    `2. Add 3 to 6 directional 'connectors' (arrows, axes, or flow lines) with exact fromX, fromY, toX, toY, arrow=true, and short labels (e.g. "H2O", "Sunlight", "Input", "Slope m").`,
    `3. Place 3 to 4 'callouts' in the outer margins (left margin x: 20..30 or right margin x: 595..610, spaced vertically at y: 45, 165, 285 so they NEVER overlap!) with pointerX, pointerY pointing straight onto the target part in the center.`,
    `4. Include 2 to 4 legend items and a clear 1-2 sentence caption in simple, everyday English explaining what the diagram teaches.`,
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
          "You are an expert educational illustrator. Create clear, well-spaced diagrams on an 800x440 canvas where shapes, arrows, and margin notes never overlap, and always write labels, callouts, and captions in simple, everyday English so anyone can understand easily.",
        thinkingConfig: { thinkingLevel },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: "Short, simple figure title.",
            },
            caption: {
              type: Type.STRING,
              description: "1-2 simple, everyday English sentences explaining what the visual shows.",
            },
            alt: {
              type: Type.STRING,
              description: "Simple description of the diagram.",
            },
            visualType: {
              type: Type.STRING,
              description: "One of: diagram, process, anatomy, chart, timeline, architecture",
            },
            theme: {
              type: Type.STRING,
              description: "One of: science, tech, humanities, math, business",
            },
            shapes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  kind: {
                    type: Type.STRING,
                    description: "One of: rect, circle, ellipse, path, polygon",
                  },
                  x: { type: Type.NUMBER, description: "Left X coordinate (40..720)" },
                  y: { type: Type.NUMBER, description: "Top Y coordinate (35..380)" },
                  width: { type: Type.NUMBER, description: "Box width (24..420)" },
                  height: { type: Type.NUMBER, description: "Box height (24..320)" },
                  tone: {
                    type: Type.STRING,
                    description: "One of: blue, emerald, amber, coral, violet, slate",
                  },
                  filled: { type: Type.BOOLEAN },
                  label: {
                    type: Type.STRING,
                    description: "Short label inside shape (<=24 chars) or empty string.",
                  },
                  d: {
                    type: Type.STRING,
                    description: "Optional SVG path data only when kind='path'.",
                  },
                  points: {
                    type: Type.STRING,
                    description: "Optional SVG polygon points only when kind='polygon'.",
                  },
                },
                required: ["kind", "x", "y", "width", "height", "tone", "filled", "label"],
              },
            },
            connectors: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fromX: { type: Type.NUMBER },
                  fromY: { type: Type.NUMBER },
                  toX: { type: Type.NUMBER },
                  toY: { type: Type.NUMBER },
                  tone: {
                    type: Type.STRING,
                    description: "One of: blue, emerald, amber, coral, violet, slate",
                  },
                  arrow: { type: Type.BOOLEAN },
                  dashed: { type: Type.BOOLEAN },
                  label: {
                    type: Type.STRING,
                    description: "Short edge label (<=20 chars) or empty string.",
                  },
                },
                required: ["fromX", "fromY", "toX", "toY", "tone", "arrow", "dashed", "label"],
              },
            },
            callouts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER, description: "Left margin ~20 or right margin ~600" },
                  y: { type: Type.NUMBER, description: "Vertical position (30..330)" },
                  title: { type: Type.STRING, description: "Short callout heading (<=26 chars)" },
                  detail: { type: Type.STRING, description: "Concise 1-line note (<=55 chars)" },
                  tone: {
                    type: Type.STRING,
                    description: "One of: blue, emerald, amber, coral, violet, slate",
                  },
                  pointerX: { type: Type.NUMBER, description: "Target X on central diagram" },
                  pointerY: { type: Type.NUMBER, description: "Target Y on central diagram" },
                },
                required: ["x", "y", "title", "detail", "tone", "pointerX", "pointerY"],
              },
            },
            legend: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  tone: {
                    type: Type.STRING,
                    description: "One of: blue, emerald, amber, coral, violet, slate",
                  },
                },
                required: ["label", "tone"],
              },
            },
          },
          required: ["title", "caption", "alt", "visualType", "theme", "shapes", "connectors", "callouts", "legend"],
        },
      },
    }),
    ThinkingLevel.LOW,
    true
  );

  const parsed = parseModelJson<Record<string, unknown>>(response.text ?? "{}");
  const rawType = sanitizeSingleLine(parsed.visualType, 20).toLowerCase();
  const rawTheme = sanitizeSingleLine(parsed.theme, 20).toLowerCase();

  const elements: Record<string, unknown>[] = [];

  if (Array.isArray(parsed.shapes)) {
    for (const raw of parsed.shapes.slice(0, 14)) {
      if (!isPlainObject(raw)) continue;
      const kind = sanitizeSingleLine(raw.kind, 16).toLowerCase();
      const tone = resolveTone(raw.tone);
      const fill = raw.filled ? TONE_FILL_BG[tone] : "none";
      const stroke = TONE_STROKE[tone];
      const label = sanitizeSingleLine(raw.label, 34);
      const x = clampNum(raw.x, 20, 740, 260);
      const y = clampNum(raw.y, 24, 390, 120);
      const width = clampNum(raw.width, 20, Math.max(20, 780 - x), 140);
      const height = clampNum(raw.height, 20, Math.max(20, 416 - y), 80);

      if (kind === "path") {
        const d = sanitizePathData(raw.d);
        if (d) {
          elements.push({
            kind: "path",
            d,
            fill,
            stroke,
            strokeWidth: 2.5,
            opacity: 1,
            dashed: false,
            arrowEnd: false,
          });
        }
        continue;
      }

      if (kind === "polygon") {
        const points = sanitizePolygonPoints(raw.points);
        if (points) {
          elements.push({
            kind: "polygon",
            points,
            fill,
            stroke,
            strokeWidth: 2,
            opacity: 0.95,
          });
        }
        continue;
      }

      if (kind === "circle") {
        const r = clampNum(Math.min(width, height) / 2, 8, 175, 40);
        elements.push({
          kind: "circle",
          cx: clampNum(x + width / 2, r + 10, 790 - r, 400),
          cy: clampNum(y + height / 2, r + 10, 430 - r, 220),
          r,
          fill: fill === "none" ? "#FFFFFF" : fill,
          stroke,
          strokeWidth: 2,
          opacity: 1,
          dashed: false,
          ...(label ? { label } : {}),
        });
        continue;
      }

      if (kind === "ellipse") {
        const rx = clampNum(width / 2, 12, 260, 110);
        const ry = clampNum(height / 2, 12, 175, 75);
        elements.push({
          kind: "ellipse",
          cx: clampNum(x + width / 2, rx + 10, 790 - rx, 400),
          cy: clampNum(y + height / 2, ry + 10, 430 - ry, 220),
          rx,
          ry,
          fill: fill === "none" ? "#FFFFFF" : fill,
          stroke,
          strokeWidth: 2,
          opacity: 1,
          dashed: false,
          ...(label ? { label } : {}),
        });
        continue;
      }

      elements.push({
        kind: "rect",
        x,
        y,
        width,
        height,
        rx: 10,
        fill: fill === "none" ? "#FFFFFF" : fill,
        stroke,
        strokeWidth: 1.8,
        opacity: 1,
        dashed: false,
        ...(label ? { label } : {}),
      });
    }
  }

  if (Array.isArray(parsed.connectors)) {
    for (const raw of parsed.connectors.slice(0, 10)) {
      if (!isPlainObject(raw)) continue;
      const tone = resolveTone(raw.tone);
      const label = sanitizeSingleLine(raw.label, 28);
      elements.push({
        kind: "line",
        x1: clampNum(raw.fromX, 16, 784, 200),
        y1: clampNum(raw.fromY, 16, 424, 220),
        x2: clampNum(raw.toX, 16, 784, 400),
        y2: clampNum(raw.toY, 16, 424, 220),
        stroke: TONE_STROKE[tone],
        strokeWidth: 2.2,
        opacity: 1,
        dashed: Boolean(raw.dashed),
        arrowEnd: raw.arrow !== false,
        ...(label ? { label } : {}),
      });
    }
  }

  if (Array.isArray(parsed.callouts)) {
    for (const raw of parsed.callouts.slice(0, 6)) {
      if (!isPlainObject(raw)) continue;
      const sanitized = sanitizeVisualElement({
        kind: "callout",
        x: raw.x,
        y: raw.y,
        width: 174,
        title: raw.title,
        detail: raw.detail,
        tone: resolveTone(raw.tone),
        pointerX: raw.pointerX,
        pointerY: raw.pointerY,
      });
      if (sanitized) elements.push(sanitized);
    }
  }

  const legend = Array.isArray(parsed.legend)
    ? parsed.legend
        .slice(0, 5)
        .filter(isPlainObject)
        .map((item) => ({
          label: sanitizeSingleLine(item.label, 36),
          color: TONE_STROKE[resolveTone(item.tone)],
        }))
        .filter((item) => item.label.length > 0)
    : [];

  const fallbackTitle =
    ctx.scope === "lesson" && ctx.lessonTitle ? ctx.lessonTitle : ctx.courseTitle;

  return {
    source: "diagram",
    title: sanitizeSingleLine(parsed.title, 90) || sanitizeSingleLine(fallbackTitle, 90),
    caption:
      sanitizeText(parsed.caption, 260) ||
      `Visual guide illustrating key relationships in ${fallbackTitle}.`,
    alt:
      sanitizeSingleLine(parsed.alt, 140) ||
      sanitizeSingleLine(`Educational diagram for ${fallbackTitle}`, 140),
    visualType: (ALLOWED_VISUAL_TYPES.has(rawType)
      ? rawType
      : "diagram") as SanitizedCourseVisual["visualType"],
    theme: (ALLOWED_THEMES.has(rawTheme)
      ? rawTheme
      : "science") as SanitizedCourseVisual["theme"],
    elements,
    legend,
    generatedAt: new Date().toISOString(),
  };
}
