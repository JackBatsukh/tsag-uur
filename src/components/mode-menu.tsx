"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { SpriteIcon } from "@/components/sprite-icon";

import { MODES } from "./modes";
import type { AppMode } from "./modes";

/**
 * Phone mode switcher: one button with the current mode, opening a list of
 * all modes. Built on <details>; the list is rendered only once it has been
 * opened, so the closed menu adds one button to the first load, not four
 * links and icons to hydrate. Outside tap or Escape closes it. Wide
 * screens use the tab row in AppBar instead.
 */
export function ModeMenu({ mode }: { readonly mode?: AppMode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [opened, setOpened] = useState(false);
  const current = MODES.find((item) => item.mode === mode);

  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const onPointerDown = (event: PointerEvent) => {
      if (details.open && !details.contains(event.target as Node)) details.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !details.open) return;
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <details ref={ref} className="mode-menu" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary aria-label={`Горим: ${current?.label ?? "сонгоогүй"}. Солих`}>
        {current ? <SpriteIcon name={current.icon} /> : null}
        <span>{current?.label ?? "Горим"}</span>
        <SpriteIcon name="chevron-down" className="mode-menu__chevron" />
      </summary>
      {opened ? <nav className="mode-menu__panel" aria-label="Горим">
        {MODES.map((item) => (
          // No prefetch: weak phones should not download other modes in the background.
          <Link
            key={item.mode}
            href={item.href}
            prefetch={false}
            aria-current={item.mode === mode ? "page" : undefined}
            onClick={() => { if (ref.current) ref.current.open = false; }}
          >
            <span className="mode-menu__icon"><SpriteIcon name={item.icon} /></span>
            <span className="mode-menu__text">
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </span>
            {item.mode === mode ? <SpriteIcon name="check" className="mode-menu__check" /> : null}
          </Link>
        ))}
      </nav> : null}
    </details>
  );
}
