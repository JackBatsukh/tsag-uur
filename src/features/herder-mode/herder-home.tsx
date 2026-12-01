import { SpriteIcon, type SpriteIconName } from "@/components/sprite-icon";

import type { HerderView } from "./types";

// Ordered by urgency: emergency first, then search, then conditions.
const ACTIONS: readonly { view: HerderView; icon: SpriteIconName; title: string; description: string; tone: string }[] = [
  { view: "sos", icon: "sos", title: "SOS тусламж", description: "101 · 102 · 103 · 105, SMS, байршил", tone: "red" },
  { view: "livestock", icon: "livestock", title: "Мал хайх", description: "Хаана байж болохыг газрын зураг дээр", tone: "ochre" },
  { view: "person", icon: "person-search", title: "Хүн хайх", description: "Хайлтын дотоод төлөвлөгөө", tone: "blue" },
  { view: "weather", icon: "weather", title: "Цаг агаар", description: "Одоо ба 24 цаг", tone: "teal" },
  { view: "fire", icon: "fire", title: "Гал түймэр", description: "Хиймэл дагуулын дулааны цэг", tone: "orange" },
  { view: "road", icon: "road", title: "Замын сэрэмжлүүлэг", description: "Хоёр цэгийн хоорондох төлөв", tone: "violet" },
];

export function HerderHome({ online, openView }: { readonly online: boolean; readonly openView: (view: HerderView) => void }) {
  return <>
    <section className="home-hero" aria-labelledby="herder-home-title">
      <h1 id="herder-home-title">Танд юу хэрэгтэй вэ?</h1>
      {online ? null : <div className="network-pill is-offline" role="status"><span />Офлайн — дуудлага, ноорог ажиллана</div>}
    </section>
    <section className="quick-actions" aria-label="Үндсэн үйлдлүүд">{ACTIONS.map((action) => <button className={`action-card action-card--${action.tone}`} type="button" key={action.view} onClick={() => openView(action.view)}><span className="action-card__icon"><SpriteIcon name={action.icon} /></span><span><strong>{action.title}</strong><small>{action.description}</small></span><SpriteIcon className="action-card__arrow" name="arrow" /></button>)}</section>
    <button className="report-row" type="button" onClick={() => openView("report")}>
      <SpriteIcon name="report" />
      <span><strong>Мэдээлэх, залруулах</strong><small>Зам, бэлчээр, аюулын талаарх ноорог</small></span>
      <SpriteIcon className="report-row__arrow" name="arrow" />
    </button>
    <p className="trust-line"><SpriteIcon name="info" />Tsag-uur аврах албыг орлохгүй. Амь насанд аюултай үед 105 руу залгана уу.</p>
  </>;
}
