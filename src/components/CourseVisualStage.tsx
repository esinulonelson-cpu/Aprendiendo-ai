import React, { useEffect, useId, useState } from "react";
import {
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RefreshCw,
  X,
} from "lucide-react";
import type { CourseVisual, VisualElement, VisualTone } from "../types/course";
import { ResilientImage } from "./ResilientImage";

interface CourseVisualStageProps {
  figureLabel: string;
  subjectTitle: string;
  visual?: CourseVisual;
  cachedRasterUrl?: string | null;
  isLoading: boolean;
  error?: string | null;
  onRegenerate: () => void;
}

const TONE_STYLES: Record<
  VisualTone,
  { bg: string; border: string; title: string; detail: string; dot: string }
> = {
  blue: {
    bg: "#EFF6FF",
    border: "#1D4ED8",
    title: "#1E3A8A",
    detail: "#334155",
    dot: "#1D4ED8",
  },
  emerald: {
    bg: "#ECFDF5",
    border: "#059669",
    title: "#065F46",
    detail: "#334155",
    dot: "#059669",
  },
  amber: {
    bg: "#FFFBEB",
    border: "#D97706",
    title: "#92400E",
    detail: "#334155",
    dot: "#D97706",
  },
  coral: {
    bg: "#FEF2F2",
    border: "#DC2626",
    title: "#991B1B",
    detail: "#334155",
    dot: "#DC2626",
  },
  violet: {
    bg: "#F5F3FF",
    border: "#7C3AED",
    title: "#5B21B6",
    detail: "#334155",
    dot: "#7C3AED",
  },
  slate: {
    bg: "#F8FAFC",
    border: "#475569",
    title: "#0F172A",
    detail: "#334155",
    dot: "#475569",
  },
};

const SAFE_SVG_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SAFE_SVG_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;
const SAFE_SVG_POINTS_RE = /^[0-9.,\s-]+$/;

function safeSvgColor(val: string | undefined, fallback: string, allowNone = true): string {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (allowNone && trimmed.toLowerCase() === "none") return "none";
  return SAFE_SVG_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function safeSvgPath(d: string | undefined): string {
  if (!d) return "";
  const trimmed = d.trim();
  return trimmed.length <= 600 && SAFE_SVG_PATH_RE.test(trimmed) ? trimmed : "";
}

function safeSvgPoints(points: string | undefined): string {
  if (!points) return "";
  const trimmed = points.trim();
  return trimmed.length <= 240 && SAFE_SVG_POINTS_RE.test(trimmed) ? trimmed : "";
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.slice(0, maxCharsPerLine);
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

const VectorIllustrationSvg: React.FC<{
  visual: CourseVisual;
  activeCalloutIdx: number | null;
  onSelectCallout: (idx: number | null) => void;
}> = ({ visual, activeCalloutIdx, onSelectCallout }) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const arrowId = `arrow_${uid}`;
  const gridId = `grid_${uid}`;

  const elements = visual.elements ?? [];
  const themeTint =
    visual.theme === "science"
      ? "#F0F9FF"
      : visual.theme === "tech"
        ? "#F8FAFC"
        : visual.theme === "math"
          ? "#FAF5FF"
          : visual.theme === "business"
            ? "#ECFDF5"
            : "#FFFBEB";

  return (
    <svg
      viewBox="0 0 800 440"
      role="img"
      aria-label={visual.alt || visual.title}
      className="h-auto w-full select-none rounded-lg border border-slate-200 bg-white"
    >
      <defs>
        <pattern
          id={gridId}
          width="32"
          height="32"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 32 0 L 0 0 0 32"
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="0.7"
            opacity="0.55"
          />
        </pattern>
        <marker
          id={arrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#334155" />
        </marker>
      </defs>

      <rect x="0" y="0" width="800" height="440" fill={themeTint} opacity="0.45" />
      <rect x="0" y="0" width="800" height="440" fill={`url(#${gridId})`} />

      {elements.map((el: VisualElement, idx: number) => {
        if (el.kind === "rect") {
          const textX = el.x + el.width / 2;
          const textY = el.sublabel ? el.y + el.height / 2 - 5 : el.y + el.height / 2 + 4;
          return (
            <g key={idx} opacity={el.opacity ?? 1}>
              <rect
                x={el.x}
                y={el.y}
                width={el.width}
                height={el.height}
                rx={el.rx ?? 10}
                fill={el.fill}
                stroke={el.stroke ?? "#1D4ED8"}
                strokeWidth={el.strokeWidth ?? 1.5}
                strokeDasharray={el.dashed ? "6 4" : undefined}
              />
              {el.label && (
                <text
                  x={textX}
                  y={textY}
                  textAnchor="middle"
                  fill={el.labelColor ?? "#0F172A"}
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {el.label}
                </text>
              )}
              {el.sublabel && (
                <text
                  x={textX}
                  y={textY + 16}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="10.5"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {el.sublabel}
                </text>
              )}
            </g>
          );
        }

        if (el.kind === "circle") {
          const textY = el.sublabel ? el.cy - 3 : el.cy + 4;
          return (
            <g key={idx} opacity={el.opacity ?? 1}>
              <circle
                cx={el.cx}
                cy={el.cy}
                r={el.r}
                fill={el.fill}
                stroke={el.stroke ?? "#0284C7"}
                strokeWidth={el.strokeWidth ?? 2}
                strokeDasharray={el.dashed ? "6 4" : undefined}
              />
              {el.label && (
                <text
                  x={el.cx}
                  y={textY}
                  textAnchor="middle"
                  fill={el.labelColor ?? "#0F172A"}
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {el.label}
                </text>
              )}
              {el.sublabel && (
                <text
                  x={el.cx}
                  y={textY + 15}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="10.5"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {el.sublabel}
                </text>
              )}
            </g>
          );
        }

        if (el.kind === "ellipse") {
          return (
            <g key={idx} opacity={el.opacity ?? 1}>
              <ellipse
                cx={el.cx}
                cy={el.cy}
                rx={el.rx}
                ry={el.ry}
                fill={el.fill}
                stroke={el.stroke ?? "#059669"}
                strokeWidth={el.strokeWidth ?? 2}
                strokeDasharray={el.dashed ? "6 4" : undefined}
              />
              {el.label && (
                <text
                  x={el.cx}
                  y={el.cy + 4}
                  textAnchor="middle"
                  fill={el.labelColor ?? "#0F172A"}
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {el.label}
                </text>
              )}
            </g>
          );
        }

        if (el.kind === "polygon") {
          const pts = safeSvgPoints(el.points);
          if (!pts) return null;
          return (
            <polygon
              key={idx}
              points={pts}
              fill={safeSvgColor(el.fill, "#EFF6FF")}
              stroke={safeSvgColor(el.stroke, "#1D4ED8")}
              strokeWidth={el.strokeWidth ?? 1.5}
              opacity={el.opacity ?? 1}
            />
          );
        }

        if (el.kind === "path") {
          const d = safeSvgPath(el.d);
          if (!d) return null;
          return (
            <path
              key={idx}
              d={d}
              fill={safeSvgColor(el.fill, "none")}
              stroke={safeSvgColor(el.stroke, "#1D4ED8", false)}
              strokeWidth={el.strokeWidth ?? 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={el.dashed ? "6 4" : undefined}
              opacity={el.opacity ?? 1}
              markerEnd={el.arrowEnd ? `url(#${arrowId})` : undefined}
            />
          );
        }

        if (el.kind === "line") {
          const midX = (el.x1 + el.x2) / 2;
          const midY = (el.y1 + el.y2) / 2 - 7;
          return (
            <g key={idx} opacity={el.opacity ?? 1}>
              <line
                x1={el.x1}
                y1={el.y1}
                x2={el.x2}
                y2={el.y2}
                stroke={el.stroke}
                strokeWidth={el.strokeWidth ?? 2}
                strokeLinecap="round"
                strokeDasharray={el.dashed ? "6 4" : undefined}
                markerEnd={el.arrowEnd ? `url(#${arrowId})` : undefined}
              />
              {el.label && (
                <text
                  x={midX}
                  y={midY}
                  textAnchor="middle"
                  fill="#334155"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {el.label}
                </text>
              )}
            </g>
          );
        }

        if (el.kind === "callout") {
          const tone = TONE_STYLES[el.tone] ?? TONE_STYLES.blue;
          const detailLines = el.detail ? wrapLines(el.detail, 26, 2) : [];
          const boxHeight = detailLines.length > 0 ? 34 + detailLines.length * 14 : 34;
          const anchorX =
            typeof el.pointerX === "number"
              ? el.pointerX < el.x
                ? el.x
                : el.pointerX > el.x + el.width
                  ? el.x + el.width
                  : el.x + el.width / 2
              : el.x + el.width / 2;
          const anchorY = el.y + boxHeight / 2;
          const isSelected = activeCalloutIdx === idx;

          return (
            <g
              key={idx}
              onClick={() => onSelectCallout(isSelected ? null : idx)}
              className="cursor-pointer"
            >
              {typeof el.pointerX === "number" && typeof el.pointerY === "number" && (
                <>
                  <line
                    x1={anchorX}
                    y1={anchorY}
                    x2={el.pointerX}
                    y2={el.pointerY}
                    stroke={tone.border}
                    strokeWidth={isSelected ? 2.2 : 1.5}
                    strokeDasharray="4 3"
                  />
                  <circle
                    cx={el.pointerX}
                    cy={el.pointerY}
                    r={4}
                    fill={tone.dot}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                </>
              )}
              <rect
                x={el.x}
                y={el.y}
                width={el.width}
                height={boxHeight}
                rx={8}
                fill={tone.bg}
                stroke={tone.border}
                strokeWidth={isSelected ? 2.2 : 1.3}
              />
              <text
                x={el.x + 10}
                y={el.y + 19}
                fill={tone.title}
                fontSize="11.5"
                fontWeight="700"
                fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
              >
                {el.title}
              </text>
              {detailLines.map((line, lineIdx) => (
                <text
                  key={lineIdx}
                  x={el.x + 10}
                  y={el.y + 34 + lineIdx * 13}
                  fill={tone.detail}
                  fontSize="10"
                  fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                >
                  {line}
                </text>
              ))}
            </g>
          );
        }

        if (el.kind === "label") {
          const fontSize = el.size === "lg" ? 15 : el.size === "sm" ? 11 : 12.5;
          const fontWeight =
            el.weight === "bold" ? "700" : el.weight === "normal" ? "400" : "600";
          return (
            <text
              key={idx}
              x={el.x}
              y={el.y}
              textAnchor={el.align ?? "middle"}
              fill={el.color ?? "#0F172A"}
              fontSize={fontSize}
              fontWeight={fontWeight}
              fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            >
              {el.text}
            </text>
          );
        }

        return null;
      })}
    </svg>
  );
};

export const CourseVisualStage: React.FC<CourseVisualStageProps> = ({
  figureLabel,
  subjectTitle,
  visual,
  cachedRasterUrl,
  isLoading,
  error,
  onRegenerate,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeCalloutIdx, setActiveCalloutIdx] = useState<number | null>(null);

  useEffect(() => {
    setActiveCalloutIdx(null);
  }, [visual?.generatedAt, subjectTitle]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded]);

  const rasterSrc = visual?.imageDataUrl || cachedRasterUrl || null;
  const hasVector = Boolean(visual?.elements && visual.elements.length > 0);
  const activeCallout =
    activeCalloutIdx !== null && visual?.elements?.[activeCalloutIdx]?.kind === "callout"
      ? visual.elements[activeCalloutIdx]
      : null;

  return (
    <section
      aria-label={`${figureLabel}: ${subjectTitle}`}
      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-mono font-medium text-blue-700">
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{figureLabel}</span>
            </span>
            {visual?.visualType && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{visual.visualType}</span>
              </>
            )}
          </div>
          <h3 className="mt-1 font-editorial text-lg font-semibold text-slate-900">
            {visual?.title || `Visual Guide: ${subjectTitle}`}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(rasterSrc || hasVector) && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Expand visual diagram"
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Expand</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRegenerate}
            disabled={isLoading}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isLoading ? "Illustrating..." : visual ? "New Visual" : "Generate Visual"}</span>
          </button>
        </div>
      </div>

      <div className="mt-4">
        {isLoading && !rasterSrc && !hasVector ? (
          <div className="flex aspect-[16/9] w-full flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-blue-700" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-slate-800">
              Creating visual illustration for “{subjectTitle}”...
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Building labeled concept visuals tailored to this topic.
            </p>
          </div>
        ) : error && !rasterSrc && !hasVector ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-center">
            <p className="text-sm text-slate-700">{error}</p>
            <button
              type="button"
              onClick={onRegenerate}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Generate Visual Guide</span>
            </button>
          </div>
        ) : rasterSrc ? (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            <ResilientImage
              src={rasterSrc}
              alt={visual?.alt || `Educational illustration for ${subjectTitle}`}
              fallbackTitle={subjectTitle}
              className="max-h-[420px] w-full object-contain bg-white"
            />
          </div>
        ) : visual && hasVector ? (
          <div className="relative">
            <VectorIllustrationSvg
              visual={visual}
              activeCalloutIdx={activeCalloutIdx}
              onSelectCallout={setActiveCalloutIdx}
            />
            {isLoading && (
              <div className="mt-2 flex items-center gap-2 text-xs text-blue-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Refreshing illustration...</span>
              </div>
            )}
          </div>
        ) : null}

        {activeCallout && activeCallout.kind === "callout" && (
          <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-slate-800">
            <span className="font-semibold text-blue-900">{activeCallout.title}: </span>
            <span>{activeCallout.detail || "Key visual element in this diagram."}</span>
          </div>
        )}

        {visual?.legend && visual.legend.length > 0 && !rasterSrc && (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
            {visual.legend.map((item, idx) => (
              <span key={idx} className="inline-flex items-center gap-1.5">
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 11 11"
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <rect
                    x="0.5"
                    y="0.5"
                    width="10"
                    height="10"
                    rx="2"
                    fill={safeSvgColor(item.color, "#1D4ED8", false)}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                </svg>
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        )}

        {visual?.caption && (
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            <span className="font-semibold text-slate-800">Visual Note: </span>
            {visual.caption}
          </p>
        )}
      </div>

      {/* Expanded Study Modal */}
      {expanded && (rasterSrc || (visual && hasVector)) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={visual?.title || subjectTitle}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6"
          onClick={() => setExpanded(false)}
        >
          <div
            className="w-full max-w-5xl max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-blue-700">{figureLabel}</p>
                <h4 className="mt-0.5 font-editorial text-lg sm:text-xl font-semibold text-slate-900">
                  {visual?.title || subjectTitle}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Close expanded visual"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4">
              {rasterSrc ? (
                <ResilientImage
                  src={rasterSrc}
                  alt={visual?.alt || `Educational illustration for ${subjectTitle}`}
                  fallbackTitle={subjectTitle}
                  className="max-h-[70vh] w-full rounded-lg border border-slate-200 object-contain bg-white"
                />
              ) : (
                visual && (
                  <VectorIllustrationSvg
                    visual={visual}
                    activeCalloutIdx={activeCalloutIdx}
                    onSelectCallout={setActiveCalloutIdx}
                  />
                )
              )}
            </div>

            {visual?.caption && (
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {visual.caption}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
