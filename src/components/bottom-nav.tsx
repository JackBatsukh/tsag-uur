import Link from "next/link";

import { SpriteIcon } from "@/components/sprite-icon";
import type { SpriteIconName } from "@/components/sprite-icon";

export interface BottomNavItem {
  readonly key: string;
  readonly label: string;
  readonly icon: SpriteIconName;
  /** A link (another page) or a button (a view inside this page). */
  readonly href?: string;
  readonly onSelect?: () => void;
  readonly active?: boolean;
  /** Emergency items (SOS) keep a red tone in every mode. */
  readonly tone?: "danger";
  readonly controls?: string;
}

/**
 * The one phone navigation bar, shared by every mode. Each mode passes its
 * own 3-5 items; the look, size (44 px+ targets) and placement are the same.
 * Hidden on wide screens, where the top bar and side panels take over.
 */
export function BottomNav({
  items,
  label,
  fixed = false,
  keepOnWide = false,
}: {
  readonly items: readonly BottomNavItem[];
  readonly label: string;
  /** Fixed to the viewport bottom, for pages that scroll as a whole. */
  readonly fixed?: boolean;
  /** Stay visible on wide screens (as a floating bar) when the page has no
      other way to reach these items, e.g. herder SOS. */
  readonly keepOnWide?: boolean;
}) {
  const className = ["bottom-nav", fixed ? "bottom-nav--fixed" : "", keepOnWide ? "bottom-nav--keep" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <nav className={className} aria-label={label}>
      {items.map((item) => {
        const content = (
          <>
            <SpriteIcon name={item.icon} />
            <span>{item.label}</span>
          </>
        );
        const common = {
          className: "bottom-nav__item",
          "data-tone": item.tone,
          "data-active": item.active ? "true" : undefined,
        };
        return item.href ? (
          <Link key={item.key} href={item.href} prefetch={false} aria-current={item.active ? "page" : undefined} {...common}>
            {content}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            onClick={item.onSelect}
            aria-pressed={item.active ?? false}
            aria-controls={item.controls}
            {...common}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
}
