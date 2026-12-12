import React, { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import type { InteractiveConceptNode } from "../types/course";

interface InteractiveConceptExplorerProps {
  title: string;
  nodes: InteractiveConceptNode[];
}

export const InteractiveConceptExplorer: React.FC<InteractiveConceptExplorerProps> = ({
  title,
  nodes,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [title, nodes]);

  if (!nodes || nodes.length === 0) return null;

  const safeIndex = Math.min(activeIndex, nodes.length - 1);
  const current = nodes[safeIndex];

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-3 sm:gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Interactive Concept Flow · Stage {safeIndex + 1} of {nodes.length}
          </p>
          <h3 className="mt-1 font-editorial text-lg font-semibold text-slate-900">
            {title}
          </h3>
        </div>

        {/* Step Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
            disabled={safeIndex === 0}
            aria-label="Previous concept stage"
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Previous</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setActiveIndex((prev) => Math.min(nodes.length - 1, prev + 1))
            }
            disabled={safeIndex === nodes.length - 1}
            aria-label="Next concept stage"
            className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <span>Next Step</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex(0)}
            disabled={safeIndex === 0}
            aria-label="Reset concept explorer"
            title="Reset to Stage 1"
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 sm:p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Connected Node Diagram Strip (horizontal scroll on mobile, wrap on sm+) */}
      <div className="mt-4 sm:mt-5 flex items-center gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {nodes.map((node, idx) => {
          const isActive = idx === safeIndex;
          const isVisited = idx < safeIndex;
          return (
            <React.Fragment key={node.id}>
              <button
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`min-h-[48px] shrink-0 rounded-lg border px-3.5 py-2 text-left transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? "border-blue-700 bg-blue-700 text-white shadow-xs"
                    : isVisited
                    ? "border-blue-200 bg-blue-50 text-blue-900 hover:border-blue-300"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <span
                  className={`block font-mono text-[11px] tabular-nums ${
                    isActive
                      ? "text-blue-100"
                      : isVisited
                      ? "text-blue-700"
                      : "text-slate-400"
                  }`}
                >
                  0{idx + 1} · {node.role}
                </span>
                <span className="mt-0.5 block text-xs font-semibold whitespace-nowrap">
                  {node.label}
                </span>
              </button>
              {idx < nodes.length - 1 && (
                <ArrowRight
                  className={`h-4 w-4 shrink-0 ${
                    idx < safeIndex ? "text-blue-600" : "text-slate-300"
                  }`}
                  aria-hidden="true"
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Range Slider Scrubber with explicit label & value */}
      <div className="mt-4 sm:mt-5 flex items-center gap-3 sm:gap-4">
        <label
          htmlFor="concept-stage-slider"
          className="text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 tabular-nums"
        >
          Stage Index: {safeIndex + 1} / {nodes.length}
        </label>
        <input
          id="concept-stage-slider"
          type="range"
          min={0}
          max={nodes.length - 1}
          step={1}
          value={safeIndex}
          onChange={(e) => setActiveIndex(Number(e.target.value))}
          className="h-8 w-full accent-blue-700 cursor-pointer"
        />
      </div>

      {/* Active Node Inspection Card */}
      <div className="mt-4 sm:mt-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-base font-semibold text-slate-900">
            {current.label}
          </h4>
          <span className="font-mono text-xs text-blue-700">
            Role: {current.role}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          {current.detail}
        </p>
        {current.relation && (
          <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Connection: </span>
            {current.relation}
          </div>
        )}
      </div>
    </section>
  );
};
