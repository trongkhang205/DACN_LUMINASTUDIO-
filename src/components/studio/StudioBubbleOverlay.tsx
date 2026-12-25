"use client";

import React, { useEffect, useRef, useState } from "react";
import { TextBubble } from "@/models/mangaStudio";
import {
  computeAutoFitDomFontSize,
  resolveBubbleVisualStyle,
} from "@/lib/studio/bubble-contrast";

export type ResizeCorner = "nw" | "ne" | "sw" | "se";

interface StudioBubbleOverlayProps {
  bubbles: TextBubble[];
  selectedBubbleId: string | null;
  hasInpaintedBg: boolean;
  onSelectBubble: (bubbleId: string) => void;
  onBubbleMouseDown: (e: React.MouseEvent, bubble: TextBubble) => void;
  onResizeMouseDown: (e: React.MouseEvent, bubble: TextBubble, corner: ResizeCorner) => void;
}

function renderBubbleBackdrop(bubble: TextBubble, hasInpaintedBg: boolean) {
  const shape = bubble.shape || "oval";
  const opacity =
    shape === "sfx"
      ? 0
      : hasInpaintedBg && bubble.bgOpacity === undefined && !bubble.shape
      ? 0
      : bubble.bgOpacity ?? (shape === "caption" ? 0.96 : shape === "whisper" ? 0.90 : 0.95);

  if (shape === "sfx" || opacity <= 0.01) return null;

  const fill = bubble.backgroundColor || "#ffffff";
  const stroke = bubble.strokeColor || "#0f172a";
  const tail = bubble.tail || "none";

  // SVG vector shape ensures crisp oval / cloud / shout / caption + speech tail at any zoom
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
      aria-hidden="true"
    >
      {tail !== "none" && shape !== "caption" && (
        <polygon
          points={
            tail === "bottom-left"
              ? "24,82 8,116 42,88"
              : tail === "bottom-right"
              ? "58,88 92,116 76,82"
              : tail === "top-left"
              ? "24,18 8,-16 42,12"
              : "58,12 92,-16 76,18"
          }
          fill={fill}
          fillOpacity={opacity}
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}

      {(shape === "oval" || shape === "whisper") && (
        <ellipse
          cx="50"
          cy="50"
          rx="48.5"
          ry="48"
          fill={fill}
          fillOpacity={opacity}
          stroke={stroke}
          strokeWidth={shape === "whisper" ? "1.9" : "2.4"}
          strokeDasharray={shape === "whisper" ? "5,4" : undefined}
        />
      )}

      {shape === "caption" && (
        <rect
          x="1.5"
          y="1.5"
          width="97"
          height="97"
          rx="6"
          ry="6"
          fill={fill}
          fillOpacity={opacity}
          stroke={stroke}
          strokeWidth="2.4"
        />
      )}

      {shape === "shout" && (
        <polygon
          points="50,1 60,15 76,5 78,22 96,20 88,36 99,50 88,64 96,80 78,78 76,95 60,85 50,99 40,85 24,95 22,78 4,80 12,64 1,50 12,36 4,20 22,22 24,5 40,15"
          fill={fill}
          fillOpacity={opacity}
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}

      {shape === "cloud" && (
        <path
          d="M 22,82 C 6,82 2,66 10,54 C 2,42 10,22 26,20 C 32,6 54,4 64,16 C 80,12 96,24 92,42 C 100,56 94,76 78,80 C 72,94 48,96 38,86 C 32,90 26,86 22,82 Z"
          fill={fill}
          fillOpacity={opacity}
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

const CORNERS: { id: ResizeCorner; className: string; cursor: string }[] = [
  { id: "nw", className: "-top-1.5 -left-1.5", cursor: "nwse-resize" },
  { id: "ne", className: "-top-1.5 -right-1.5", cursor: "nesw-resize" },
  { id: "sw", className: "-bottom-1.5 -left-1.5", cursor: "nesw-resize" },
  { id: "se", className: "-bottom-1.5 -right-1.5", cursor: "nwse-resize" },
];

export function StudioBubbleOverlay({
  bubbles,
  selectedBubbleId,
  hasInpaintedBg,
  onSelectBubble,
  onBubbleMouseDown,
  onResizeMouseDown,
}: StudioBubbleOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [boxMetrics, setBoxMetrics] = useState<{ w: number; h: number }>({ w: 620, h: 880 });

  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setBoxMetrics({ w: rect.width, h: rect.height });
      }
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return (
    <div ref={overlayRef} className="absolute inset-0">
      {bubbles.map((bubble, bIdx) => {
        const isSelected = selectedBubbleId === bubble.id;
        const visual = resolveBubbleVisualStyle(bubble, hasInpaintedBg);
        const sc = visual.strokeColor;
        const textShadow = visual.needsTextStroke
          ? `-1.8px -1.8px 0 ${sc}, 1.8px -1.8px 0 ${sc}, -1.8px 1.8px 0 ${sc}, 1.8px 1.8px 0 ${sc}, 0 0 5px ${
              visual.isDarkBg ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.85)"
            }`
          : undefined;

        const liveBoxW = (bubble.width / 100) * boxMetrics.w;
        const liveBoxH = (bubble.height / 100) * boxMetrics.h;
        const isTightBox = !visual.hasOpaqueBackdrop || visual.isFloating;
        const fittedFontSize = computeAutoFitDomFontSize(
          bubble.translatedText || "",
          liveBoxW,
          liveBoxH,
          bubble.fontSize || 14,
          isTightBox
        );

        return (
          <div
            key={bubble.id}
            role="button"
            tabIndex={0}
            aria-label={`Khung thoại ${bubble.readingOrder || bIdx + 1}: ${bubble.translatedText || "Trống"}`}
            onMouseDown={(e) => onBubbleMouseDown(e, bubble)}
            onClick={(e) => {
              e.stopPropagation();
              onSelectBubble(bubble.id);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectBubble(bubble.id);
              }
            }}
            className={`absolute transition-shadow cursor-grab active:cursor-grabbing flex flex-col items-center justify-center ${
              isTightBox ? "px-1 py-0.5" : "px-2.5 py-1.5"
            } text-center select-none ${
              isSelected
                ? "ring-2 ring-pink-500 ring-offset-1 ring-offset-transparent z-20"
                : "hover:ring-1 hover:ring-dashed hover:ring-pink-400/90 z-10"
            }`}
            style={{
              left: `${bubble.x}%`,
              top: `${bubble.y}%`,
              width: `${bubble.width}%`,
              height: `${bubble.height}%`,
            }}
          >
            {renderBubbleBackdrop(bubble, hasInpaintedBg)}

            {isSelected && (
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 h-5 rounded-full bg-[#E91E8C] text-white text-[10px] font-bold flex items-center justify-center shadow pointer-events-none z-30">
                #{bubble.readingOrder || bIdx + 1}
              </span>
            )}

            <p
              className={`relative z-10 w-full max-h-full flex items-center justify-center leading-[1.15] font-sans ${
                bubble.shape === "whisper" ? "italic font-semibold" : "font-bold"
              } break-words pointer-events-none whitespace-pre-wrap`}
              style={{
                writingMode:bubble.vertical?"vertical-rl":"horizontal-tb",
                textOrientation:bubble.vertical?"upright":undefined,
                fontFamily:bubble.fontFamily,
                fontSize: `${fittedFontSize}px`,
                textAlign: bubble.alignment || "center",
                color: visual.textColor,
                textShadow,
              }}
            >
              {bubble.translatedText || "(Nhập thoại)"}
            </p>

            {/* 4 Corner Resize Handles when selected */}
            {isSelected &&
              CORNERS.map((corner) => (
                <div
                  key={corner.id}
                  role="presentation"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onResizeMouseDown(e, bubble, corner.id);
                  }}
                  style={{ cursor: corner.cursor }}
                  className={`absolute ${corner.className} w-3 h-3 rounded-sm bg-white border-2 border-[#E91E8C] shadow-sm z-30 hover:scale-125 transition-transform`}
                  title="Kéo góc để thay đổi kích thước khung"
                />
              ))}
          </div>
        );
      })}
    </div>
  );
}
