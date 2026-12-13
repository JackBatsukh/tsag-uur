import type { ReactNode } from "react";
import Link from "next/link";

import { SpriteIcon } from "@/components/sprite-icon";

import "./app-bar.css";

export type AppMode = "citizen" | "herder" | "farmer" | "researcher";

/**
 * `roomy` tabs are hidden on narrow phones (four tabs do not fit at 360 px)
 * unless they are the current page; phones reach them from the layers panel.
 */
const MODES: readonly { readonly mode: AppMode; readonly href: string; readonly label: string; readonly roomy?: boolean }[] = [
  { mode: "citizen", href: "/", label: "Иргэн" },
  { mode: "herder", href: "/herder", label: "Малчин" },
  { mode: "farmer", href: "/farmer", label: "Тариаланч" },
  { mode: "researcher", href: "/researcher", label: "Судлаач", roomy: true },
];

interface AppBarProps {
  /** The active mode tab; omitted on pages shared by all modes. */
  readonly mode?: AppMode;
  /** Brand action inside a single-page mode (e.g. Herder home); defaults to a link to "/". */
  readonly onBrandClick?: () => void;
  /** Mode-specific tools: search, status, toggles. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/**
 * The one top bar shared by every mode: brand, mode switcher, then the
 * mode's own tools. On phones the tools wrap to a second row.
 */
export function AppBar({ mode, onBrandClick, children, className = "" }: AppBarProps) {
  const brand = (
    <>
      <span className="app-bar__mark"><SpriteIcon name="brand" /></span>
      <span className="app-bar__name">Tsag-uur</span>
    </>
  );
  return (
    <header className={`app-bar ${className}`}>
      {onBrandClick ? (
        <button type="button" className="app-bar__brand" onClick={onBrandClick} aria-label="Tsag-uur — эхлэл">
          {brand}
        </button>
      ) : (
        <Link className="app-bar__brand" href="/" prefetch={false} aria-label="Tsag-uur — цаг агаарын газрын зураг">
          {brand}
        </Link>
      )}
      <nav className="mode-nav seg" aria-label="Горим">
        {MODES.map((item) => (
          // No prefetch: weak phones should not download other modes in the background.
          <Link
            key={item.mode}
            href={item.href}
            prefetch={false}
            className={item.roomy ? "mode-nav__roomy" : undefined}
            aria-current={item.mode === mode ? "page" : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {children ? <div className="app-bar__tools">{children}</div> : null}
    </header>
  );
}
