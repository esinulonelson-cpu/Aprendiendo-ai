import React from "react";
import {
  BarChart3,
  BookMarked,
  Compass,
  FileCheck2,
  GraduationCap,
} from "lucide-react";
import type { AuthUser } from "../types/course";

export type AppView =
  | "auth"
  | "home"
  | "exam-prep"
  | "dashboard"
  | "library"
  | "workspace";

interface HeaderProps {
  activeView: AppView;
  hasActiveCourse: boolean;
  savedCoursesCount: number;
  authUser: AuthUser | null;
  onNavigate: (view: AppView, anchorId?: string) => void;
  onStartNewCourse: () => void;
  onOpenAuth: (mode: "signup" | "login") => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeView,
  hasActiveCourse,
  savedCoursesCount,
  authUser,
  onNavigate,
  onStartNewCourse,
  onOpenAuth,
  onOpenAccount,
  onLogout,
}) => {
  return (
    <>
      <header className="relative md:sticky md:top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:gap-6 sm:px-6 sm:py-3.5 lg:px-10">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className="font-editorial text-lg sm:text-xl font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-sm cursor-pointer"
          >
            Aprendiendo ai
          </button>

          {/* Zone 2: Clean single-line desktop navigation links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className={`whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer hover:text-slate-900 pb-0.5 ${
                activeView === "home"
                  ? "text-slate-900 border-b border-slate-900"
                  : "border-b border-transparent"
              }`}
            >
              Course Architect
            </button>
            <button
              type="button"
              onClick={() => onNavigate("exam-prep")}
              className={`whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer hover:text-slate-900 pb-0.5 ${
                activeView === "exam-prep"
                  ? "text-slate-900 border-b border-slate-900"
                  : "border-b border-transparent"
              }`}
            >
              Exam Prep
            </button>
            <button
              type="button"
              onClick={() => onNavigate("dashboard")}
              className={`whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer hover:text-slate-900 pb-0.5 ${
                activeView === "dashboard"
                  ? "text-slate-900 border-b border-slate-900"
                  : "border-b border-transparent"
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate("library")}
              className={`whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer hover:text-slate-900 pb-0.5 tabular-nums ${
                activeView === "library"
                  ? "text-slate-900 border-b border-slate-900"
                  : "border-b border-transparent"
              }`}
            >
              My Library ({savedCoursesCount})
            </button>
            {hasActiveCourse && (
              <button
                type="button"
                onClick={() => onNavigate("workspace")}
                className={`whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer hover:text-slate-900 pb-0.5 ${
                  activeView === "workspace"
                    ? "text-blue-700 border-b border-blue-700"
                    : "border-b border-transparent"
                }`}
              >
                Active Classroom
              </button>
            )}
          </nav>

          {/* Zone 3: Auth & Primary Action */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {authUser ? (
              <>
                <button
                  type="button"
                  onClick={onOpenAccount}
                  title="Account & privacy settings"
                  className="min-h-[44px] inline-flex items-center rounded-md px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 max-w-[115px] sm:max-w-[140px] truncate cursor-pointer"
                >
                  <span className="truncate">{authUser.fullName}</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[44px] inline-flex items-center px-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth("login")}
                  className="min-h-[44px] inline-flex items-center px-2 text-xs sm:text-sm font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth("signup")}
                  className="min-h-[44px] inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 sm:px-3.5 text-xs sm:text-sm font-medium text-slate-800 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 cursor-pointer"
                >
                  Sign up
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onStartNewCourse}
              className="hidden md:inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 cursor-pointer"
            >
              New Course
            </button>
          </div>
        </div>
      </header>

      {/* Fixed Mobile Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div
          className={`grid h-16 items-center ${
            hasActiveCourse ? "grid-cols-5" : "grid-cols-4"
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate("home")}
            className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
              activeView === "home"
                ? "text-blue-700 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Compass className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
              Architect
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("exam-prep")}
            className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
              activeView === "exam-prep"
                ? "text-blue-700 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileCheck2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
              Exam Prep
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("dashboard")}
            className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
              activeView === "dashboard"
                ? "text-blue-700 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BarChart3 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
              Progress
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("library")}
            className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
              activeView === "library"
                ? "text-blue-700 font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BookMarked className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-[10px] leading-none tracking-tight whitespace-nowrap tabular-nums">
              Library ({savedCoursesCount})
            </span>
          </button>

          {hasActiveCourse && (
            <button
              type="button"
              onClick={() => onNavigate("workspace")}
              className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
                activeView === "workspace"
                  ? "text-blue-700 font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <GraduationCap className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="text-[10px] leading-none tracking-tight whitespace-nowrap">
                Classroom
              </span>
            </button>
          )}
        </div>
      </nav>
    </>
  );
};

