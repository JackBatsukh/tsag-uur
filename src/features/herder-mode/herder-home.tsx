import dynamic from "next/dynamic";

import { SpriteIcon } from "@/components/sprite-icon";

import { SectionIcon, SECTIONS } from "./herder-sections";
import type { HerderView } from "./types";

/** Live cards load after the shortcuts are on screen; the box keeps their place. */
const HerderFeed = dynamic(() => import("./herder-feed").then((module) => module.HerderFeed), {
  ssr: false,
  loading: () => <div className="post post--loading" role="status">Уншиж байна…</div>,
});

const SHORTCUTS: readonly HerderView[] = ["livestock", "hazards", "weather", "fire", "person", "notifications"];

export function HerderHome({ openView }: { readonly openView: (view: HerderView) => void }) {
  return <>
    <h1 className="sr-only">Малчин горим</h1>
    <section className="composer" aria-label="Түргэн үйлдэл">
      <button type="button" className="composer__ask" onClick={() => openView("livestock")}>
        <SectionIcon view="livestock" />
        <span>Мал алга болсон уу?</span>
      </button>
      <div className="composer__actions">
        <a href="tel:105" className="composer__call"><SpriteIcon name="sos" /><span>105 залгах</span></a>
        <button type="button" onClick={() => openView("sos")}><SpriteIcon name="message" /><span>Мессеж</span></button>
        <button type="button" onClick={() => openView("weather")}><SpriteIcon name="partly" /><span>Цаг агаар</span></button>
      </div>
    </section>
    <nav className="shortcuts" aria-label="Хэсгүүд">
      {SHORTCUTS.map((view) => <button type="button" key={view} onClick={() => openView(view)}>
        <SectionIcon view={view} />
        <span>{SECTIONS[view].short}</span>
      </button>)}
    </nav>
    <HerderFeed openView={openView} />
  </>;
}
