"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

// Styles: bottom-sheet.css, imported by the page that uses the sheet
// (src/app/page.tsx) so they ship in that page's single stylesheet.

export type SheetSnap = "closed" | "peek" | "half" | "full";

const SNAPS: readonly SheetSnap[] = ["closed", "peek", "half", "full"];
const SNAP_LABELS: Record<SheetSnap, string> = { closed: "хаалттай", peek: "жижиг", half: "дунд", full: "бүтэн" };
// Visible height when closed: just the grip, kept at a 44 px touch target.
const CLOSED_PX = 44;
const WIDE_QUERY = "(min-width: 56.25rem)";
// Pixels a finger must move before the gesture counts as a drag, not a tap.
const DRAG_SLOP = 8;
// How far ahead (ms) a flick's velocity carries the sheet when choosing a snap.
const FLING_MS = 160;

interface BottomSheetProps {
  readonly id?: string;
  readonly label: string;
  readonly snap: SheetSnap;
  readonly onSnapChange: (snap: SheetSnap) => void;
  /** Visible from "peek" up; at "closed" only the grip shows. */
  readonly header: ReactNode;
  /** Floats just above the sheet's top edge and moves with it (map controls). */
  readonly above?: ReactNode;
  readonly children: ReactNode;
  /** Marks server-rendered default content (see explorer.css). */
  readonly serverDefault?: boolean;
}

/** Visible height (px) of each snap. Mirrors the CSS in bottom-sheet.css. */
function visibleHeights(sheet: HTMLElement): Record<SheetSnap, number> {
  const height = sheet.offsetHeight;
  const peek = Number.parseFloat(getComputedStyle(sheet).getPropertyValue("--sheet-peek")) || 120;
  return { closed: CLOSED_PX, peek, half: Math.min(height, Math.max(peek + 176, height * 0.55)), full: height };
}

/**
 * Phone bottom sheet with four snaps (closed / peek / half / full) over the
 * map; "closed" leaves only the grip so the whole map is visible.
 * Drag the top area (or the whole sheet below "full"); flicks are honoured.
 * The grip is a button for keyboard and screen-reader users, and keyboard
 * focus inside the body opens it fully. On wide screens the same markup is
 * a plain scrolling side panel and none of the gesture code runs.
 */
export function BottomSheet({ id, label, snap, onSnapChange, header, above, children, serverDefault = false }: BottomSheetProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef(snap);
  const onSnapRef = useRef(onSnapChange);

  useEffect(() => {
    snapRef.current = snap;
    onSnapRef.current = onSnapChange;
  });

  // The peek height is the grip plus whatever the header needs.
  useEffect(() => {
    const sheet = sheetRef.current;
    const head = headerRef.current;
    if (!sheet || !head || !("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(() => {
      sheet.style.setProperty("--sheet-peek", `${Math.ceil(head.offsetTop + head.offsetHeight)}px`);
    });
    observer.observe(head);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const wide = window.matchMedia(WIDE_QUERY);
    let gesture: {
      pointerId: number;
      startX: number;
      startY: number;
      startOffset: number;
      lastY: number;
      lastTime: number;
      velocity: number;
      dragging: boolean;
    } | null = null;
    let suppressClick = false;

    const currentOffset = () => new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;

    const onPointerDown = (event: PointerEvent) => {
      if (wide.matches || event.button !== 0) return;
      const target = event.target as Element;
      // A full sheet scrolls its body natively; only the top area drags it.
      if (snapRef.current === "full" && target.closest(".sheet__body")) return;
      if (target.closest("input, textarea, select, [data-sheet-nodrag]")) return;
      gesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startOffset: currentOffset(),
        lastY: event.clientY,
        lastTime: event.timeStamp,
        velocity: 0,
        dragging: false,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (!gesture.dragging) {
        if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return;
        // Sideways first: leave it to horizontal scrollers (hourly strip).
        if (Math.abs(dx) > Math.abs(dy)) {
          gesture = null;
          return;
        }
        gesture.dragging = true;
        sheet.setPointerCapture(event.pointerId);
        sheet.dataset.dragging = "true";
      }
      const heights = visibleHeights(sheet);
      const maxOffset = heights.full - heights.closed;
      const offset = Math.min(maxOffset, Math.max(0, gesture.startOffset + dy));
      const elapsed = event.timeStamp - gesture.lastTime;
      if (elapsed > 0) gesture.velocity = (event.clientY - gesture.lastY) / elapsed;
      gesture.lastY = event.clientY;
      gesture.lastTime = event.timeStamp;
      sheet.style.transform = `translate3d(0, ${offset}px, 0)`;
    };

    const finish = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      const wasDragging = gesture.dragging;
      const velocity = gesture.velocity;
      gesture = null;
      if (!wasDragging) return;
      suppressClick = true;
      const heights = visibleHeights(sheet);
      const projectedVisible = heights.full - (currentOffset() + velocity * FLING_MS);
      let best: SheetSnap = "half";
      for (const candidate of SNAPS) {
        if (Math.abs(heights[candidate] - projectedVisible) < Math.abs(heights[best] - projectedVisible)) best = candidate;
      }
      delete sheet.dataset.dragging;
      // Dropping the inline transform lets the CSS transition run from the
      // finger's position to the chosen snap.
      sheet.style.transform = "";
      if (best !== snapRef.current) onSnapRef.current(best);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    };

    // Keyboard focus moving into a hidden part of the sheet opens it fully.
    const onFocusIn = (event: FocusEvent) => {
      if (wide.matches || snapRef.current === "full") return;
      const target = event.target as Element;
      if (target.closest(".sheet__body") && target.matches(":focus-visible")) onSnapRef.current("full");
    };

    sheet.addEventListener("pointerdown", onPointerDown);
    sheet.addEventListener("pointermove", onPointerMove);
    sheet.addEventListener("pointerup", finish);
    sheet.addEventListener("pointercancel", finish);
    sheet.addEventListener("click", onClickCapture, true);
    sheet.addEventListener("focusin", onFocusIn);
    return () => {
      sheet.removeEventListener("pointerdown", onPointerDown);
      sheet.removeEventListener("pointermove", onPointerMove);
      sheet.removeEventListener("pointerup", finish);
      sheet.removeEventListener("pointercancel", finish);
      sheet.removeEventListener("click", onClickCapture, true);
      sheet.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  const step = (direction: 1 | -1) => {
    const index = SNAPS.indexOf(snap) + direction;
    const next = SNAPS[Math.min(SNAPS.length - 1, Math.max(0, index))]!;
    if (next !== snap) onSnapChange(next);
  };

  return (
    <section ref={sheetRef} id={id} className="sheet" data-snap={snap} data-server-default={serverDefault || undefined} aria-label={label}>
      {above ? <div className="sheet__above">{above}</div> : null}
      <button
        type="button"
        className="sheet__grip"
        aria-label={`${label}: ${SNAP_LABELS[snap]}. Хэмжээг өөрчлөх`}
        aria-expanded={snap === "full"}
        onClick={() => onSnapChange(snap === "full" ? "half" : snap === "half" ? "full" : "half")}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") { event.preventDefault(); step(1); }
          if (event.key === "ArrowDown") { event.preventDefault(); step(-1); }
        }}
      >
        <span aria-hidden="true" />
      </button>
      <div ref={headerRef} className="sheet__header">{header}</div>
      <div className="sheet__body">{children}</div>
    </section>
  );
}
