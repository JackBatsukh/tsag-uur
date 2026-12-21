import { SpriteIcon } from "@/components/sprite-icon";

import { PARENT, SectionIcon, SECTIONS } from "./herder-sections";
import type { HerderView } from "./types";

const TABS: readonly HerderView[] = ["home", "livestock", "hazards", "sos", "menu"];
const WIDE: readonly HerderView[] = ["home", "livestock", "hazards", "sos", "weather", "fire", "road", "person", "report", "notifications", "profile"];

/**
 * One list, two shapes (herder.css): five fixed tabs at the bottom of a
 * phone, a full side column from 900 px. A tab also lights up for the
 * screens below it.
 */
export function HerderNav({ view, openView }: { readonly view: HerderView; readonly openView: (view: HerderView) => void }) {
  const parent = PARENT[view] ?? (view === "notifications" ? "menu" : view);
  return <nav className="herder-nav" aria-label="Үндсэн цэс">
    {[...WIDE, "menu" as const].map((item) => {
      const place = !TABS.includes(item) ? "wide" : item === "menu" ? "phone" : "both";
      return <button
        key={item}
        type="button"
        className="herder-nav__item"
        data-place={place}
        data-tone={item === "sos" ? "danger" : undefined}
        aria-current={view === item ? "page" : parent === item ? "true" : undefined}
        onClick={() => openView(item)}
      >
        <SpriteIcon className="herder-nav__tab-icon" name={SECTIONS[item].icon} />
        <SectionIcon view={item} />
        <span className="herder-nav__short">{SECTIONS[item].short}</span>
        <span className="herder-nav__title">{SECTIONS[item].title}</span>
      </button>;
    })}
  </nav>;
}

const NUMBERS = [["105", "Онцгой байдал"], ["103", "Түргэн"], ["102", "Цагдаа"], ["101", "Гал түймэр"]] as const;

/** Right column on desktops (hidden below 1200 px): the emergency numbers. */
export function EmergencyRail() {
  return <aside className="herder-rail" aria-label="Яаралтай дугаар">
    <h2>Яаралтай дугаар</h2>
    {NUMBERS.map(([number, label]) => <a key={number} href={`tel:${number}`}>
      <span className="round-icon tone-red"><SpriteIcon name="sos" /></span>
      <span><strong>{number}</strong><small>{label}</small></span>
    </a>)}
  </aside>;
}
