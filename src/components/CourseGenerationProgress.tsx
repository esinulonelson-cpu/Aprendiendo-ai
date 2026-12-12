import React, { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

interface CourseGenerationProgressProps {
  active: boolean;
  label?: string;
}

const STAGES = [
  "Structuring modules & prerequisites",
  "Sequencing lessons & key concepts",
  "Finalizing syllabus & opening workspace",
];

export const CourseGenerationProgress: React.FC<CourseGenerationProgressProps> = ({
  active,
  label = "Building your course",
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedMs(0);
      return;
    }
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 200);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;

  const activeStage = elapsedMs < 900 ? 0 : elapsedMs < 2200 ? 1 : 2;
  const barWidthClass =
    elapsedMs < 700
      ? "w-1/4"
      : elapsedMs < 1500
        ? "w-1/2"
        : elapsedMs < 2600
          ? "w-3/4"
          : "w-11/12";
  const secondsText = `${(elapsedMs / 1000).toFixed(1)}s`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-4 rounded-lg border border-blue-200 bg-blue-50/70 p-4"
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-900">
        <span className="inline-flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
          <span>{label}</span>
        </span>
        <span className="font-mono text-[11px] text-blue-700 tabular-nums">{secondsText}</span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
        <div
          className={`h-full rounded-full bg-blue-700 transition-all duration-500 ${barWidthClass}`}
        />
      </div>

      <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-3 text-[11px]">
        {STAGES.map((stage, idx) => {
          const isDone = idx < activeStage;
          const isCurrent = idx === activeStage;
          return (
            <li
              key={stage}
              className={`flex items-center gap-1.5 ${
                isDone
                  ? "text-emerald-800 font-medium"
                  : isCurrent
                    ? "text-blue-900 font-semibold"
                    : "text-slate-500"
              }`}
            >
              {isDone ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : isCurrent ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-blue-700" aria-hidden="true" />
              ) : (
                <span className="inline-block h-2 w-2 rounded-full bg-slate-300 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{stage}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
