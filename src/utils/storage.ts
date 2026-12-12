import type { Course } from "../types/course";

const LEGACY_STORAGE_KEY = "scholia_courses_v1";
const STORAGE_KEY_PREFIX = "aprendiendo_courses_v1_";

function getScopedStorageKey(scope = "guest"): string {
  const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, "") || "guest";
  return `${STORAGE_KEY_PREFIX}${safeScope}`;
}

export function isValidCourseCandidate(value: unknown): value is Course {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  if (typeof c.id !== "string" || !c.id.trim()) return false;
  if (typeof c.title !== "string" || !c.title.trim()) return false;
  if (typeof c.topic !== "string" || !c.topic.trim()) return false;
  if (!Array.isArray(c.modules) || c.modules.length === 0) return false;
  if (!Array.isArray(c.completedLessonIds)) return false;
  return c.modules.every(
    (m) =>
      Boolean(m) &&
      typeof m === "object" &&
      typeof (m as Record<string, unknown>).id === "string" &&
      Array.isArray((m as Record<string, unknown>).lessons)
  );
}

function normalizeLoadedCourses(parsed: unknown): Course[] {
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isValidCourseCandidate).map((course: Course) => ({
    ...course,
    notes: course.notes && typeof course.notes === "object" ? course.notes : {},
    learningOutcomes: Array.isArray(course.learningOutcomes)
      ? course.learningOutcomes
      : [],
    prerequisites: Array.isArray(course.prerequisites)
      ? course.prerequisites
      : [],
    ...(course.finalExam
      ? {
          finalExam: {
            ...course.finalExam,
            passingScorePercent: 50,
          },
        }
      : {}),
    ...(course.finalExamResult
      ? {
          finalExamResult: {
            ...course.finalExamResult,
            passed: course.finalExamResult.percentage >= 50,
          },
        }
      : {}),
  }));
}

export function loadCourses(scope = "guest"): Course[] {
  try {
    const scopedKey = getScopedStorageKey(scope);
    let raw = localStorage.getItem(scopedKey);

    if (!raw && scope === "guest") {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        localStorage.setItem(scopedKey, legacyRaw);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        raw = legacyRaw;
      }
    }

    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return normalizeLoadedCourses(parsed);
  } catch {
    return [];
  }
}

export function stripHeavyVisualBlobs(course: Course): Course {
  const cleanVisual = (visual: Course["visual"]) => {
    if (!visual) return undefined;
    if (!visual.imageDataUrl) return visual;
    const { imageDataUrl: _omitted, ...rest } = visual;
    return rest;
  };

  return {
    ...course,
    ...(course.visual ? { visual: cleanVisual(course.visual) } : {}),
    modules: course.modules.map((mod) => ({
      ...mod,
      lessons: mod.lessons.map((les) =>
        les.content?.visual
          ? {
              ...les,
              content: {
                ...les.content,
                visual: cleanVisual(les.content.visual),
              },
            }
          : les
      ),
    })),
  };
}

export function saveCourses(courses: Course[], scope = "guest"): void {
  try {
    const compact = courses.map(stripHeavyVisualBlobs);
    localStorage.setItem(getScopedStorageKey(scope), JSON.stringify(compact));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearScopedCourses(scope: string): void {
  try {
    localStorage.removeItem(getScopedStorageKey(scope));
    if (scope === "guest") {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

