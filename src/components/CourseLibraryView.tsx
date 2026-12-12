import React, { useState } from "react";
import { ArrowRight, BookOpen, Trash2 } from "lucide-react";
import type { Course } from "../types/course";
import { ResilientImage } from "./ResilientImage";

interface CourseLibraryViewProps {
  courses: Course[];
  onOpenCourse: (courseId: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onCreateNew: () => void;
}

function coverImageForDiscipline(discipline: Course["discipline"]): string {
  if (discipline === "humanities") {
    return "/src/assets/images/subject_humanities_editorial_1796095543378.jpg";
  }
  if (discipline === "quantitative") {
    return "/src/assets/images/subject_quantitative_lab_1796095544139.jpg";
  }
  return "/src/assets/images/subject_systems_engineering_1796095543461.jpg";
}

export const CourseLibraryView: React.FC<CourseLibraryViewProps> = ({
  courses,
  onOpenCourse,
  onDeleteCourse,
  onCreateNew,
}) => {
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 sm:py-12 lg:px-10">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900">
            Your Course Library
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Resume your active courses and track your lesson completion.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 cursor-pointer"
        >
          Architect New Course
        </button>
      </div>

      {courses.length === 0 ? (
        <div className="mt-8 sm:mt-12 rounded-xl border border-slate-200 bg-white p-6 sm:p-12 text-center">
          <BookOpen className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
          <h2 className="mt-4 font-editorial text-xl font-semibold text-slate-900">
            No courses in your library yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Type any subject in the Course Architect to generate a tailored syllabus with
            lessons, concept diagrams, flashcards, and quizzes.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-6 min-h-[44px] rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 cursor-pointer"
          >
            Create Your First Course
          </button>
        </div>
      ) : (
        <div className="mt-6 sm:mt-8 grid grid-cols-1 gap-6 sm:gap-8 md:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => {
            const validLessonIds = new Set(
              course.modules.flatMap((mod) => mod.lessons.map((l) => l.id))
            );
            const totalLessons = validLessonIds.size;
            const completedCount = course.completedLessonIds.filter((id) =>
              validLessonIds.has(id)
            ).length;
            const pct =
              totalLessons > 0
                ? Math.min(100, Math.round((completedCount / totalLessons) * 100))
                : 0;

            return (
              <article
                key={course.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div className="aspect-[16/9] w-full overflow-hidden border-b border-slate-100 bg-slate-100">
                  <ResilientImage
                    src={coverImageForDiscipline(course.discipline)}
                    alt={`${course.title} discipline illustration`}
                    fallbackTitle={course.topic}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between p-4 sm:p-6">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                      {course.examTrack && (
                        <>
                          <span className="font-semibold text-blue-700">{course.examTrack}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{course.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>{course.modules.length} Modules</span>
                      <span aria-hidden="true">·</span>
                      <span>{course.totalEstimatedHours} hrs</span>
                    </div>
                    <h2 className="mt-2 font-editorial text-xl font-semibold text-slate-900 leading-snug">
                      {course.title}
                    </h2>
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600">
                      {course.subtitle || course.overview}
                    </p>
                  </div>

                  <div className="mt-6">
                    <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                      <span>
                        {completedCount} of {totalLessons} lessons completed
                      </span>
                      <span className="font-semibold text-slate-900">{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-blue-700 transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <p className="mt-2.5 text-xs tabular-nums">
                      {course.finalExamResult ? (
                        <span
                          className={`font-semibold ${
                            course.finalExamResult.percentage >= 50
                              ? "text-emerald-700"
                              : "text-red-700"
                          }`}
                        >
                          Final Exam:{" "}
                          {course.finalExamResult.percentage >= 50 ? "Passed" : "Failed"} (
                          {course.finalExamResult.percentage}%)
                        </span>
                      ) : totalLessons > 0 && completedCount >= totalLessons ? (
                        <span className="font-semibold text-blue-700">
                          Final Exam: Ready to take
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          Final Exam: Unlocks after all lessons
                        </span>
                      )}
                    </p>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => onOpenCourse(course.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{completedCount > 0 ? "Resume Course" : "Start Learning"}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <div className="flex items-center gap-1">
                        {confirmingDeleteId === course.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingDeleteId(null);
                                onDeleteCourse(course.id);
                              }}
                              className="min-h-[44px] rounded-md bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingDeleteId(null)}
                              className="min-h-[44px] rounded-md border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmingDeleteId(course.id)}
                            aria-label={`Remove ${course.title} from library`}
                            title="Remove Course"
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-2 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
