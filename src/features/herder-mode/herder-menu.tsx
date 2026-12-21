import { SpriteIcon } from "@/components/sprite-icon";
import { ThemeSwitch } from "@/components/theme-switch";

import { SectionIcon, SectionRows, SECTIONS } from "./herder-sections";
import type { HerderView } from "./types";

const TILES: readonly HerderView[] = ["livestock", "hazards", "weather", "fire", "road", "person", "report", "sos"];

export function HerderMenu({ openView }: { readonly openView: (view: HerderView) => void }) {
  return <>
    <h1 className="menu-title">Цэс</h1>
    <SectionRows views={["profile", "notifications"]} openView={openView} label="Миний хэсэг" />
    <nav className="menu-tiles" aria-label="Бүх хэсэг">
      {TILES.map((view) => <button type="button" key={view} onClick={() => openView(view)}>
        <SectionIcon view={view} />
        <strong>{SECTIONS[view].title}</strong>
      </button>)}
    </nav>
    <section className="form-card settings-row" aria-label="Тохиргоо"><h2>Дэлгэцийн өнгө</h2><ThemeSwitch /></section>
    <p className="trust-line"><SpriteIcon name="info" />Tsag-uur аврах албыг орлохгүй. Амь насанд аюултай үед 105 руу залгана уу.</p>
  </>;
}
