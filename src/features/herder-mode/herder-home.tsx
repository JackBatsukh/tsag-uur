import { SpriteIcon, type SpriteIconName } from "@/components/sprite-icon";

import type { HerderView } from "./types";

/** The two main systems of Herder mode. */
const SYSTEMS: readonly { view: HerderView; icon: SpriteIconName; title: string; description: string; tone: string }[] = [
  { view: "livestock", icon: "livestock", title: "Мал хайх", description: "Салхи, малын төрлөөр хаана байж болохыг тооцно", tone: "ochre" },
  { view: "hazards", icon: "weather", title: "Цаг агаарын аюулт үзэгдэл", description: "Шуурга, хүйтэн, хүчтэй салхи, гал, замын нөхцөл", tone: "teal" },
];

const OTHER: readonly { view: HerderView; icon: SpriteIconName; title: string; description: string }[] = [
  { view: "person", icon: "person-search", title: "Хүн хайх", description: "Хайлтын төлөвлөгөө" },
  { view: "report", icon: "report", title: "Мэдээлэх, залруулах", description: "Зам, бэлчээр, аюулын тухай тэмдэглэл" },
];

export function HerderHome({ openView }: { readonly openView: (view: HerderView) => void }) {
  return <>
    <section className="home-hero" aria-labelledby="herder-home-title">
      <h1 id="herder-home-title">Танд юу хэрэгтэй вэ?</h1>
    </section>
    <section className="quick-actions quick-actions--systems" aria-label="Үндсэн хэсгүүд">
      {SYSTEMS.map((system) => <button className={`action-card action-card--system action-card--${system.tone}`} type="button" key={system.view} onClick={() => openView(system.view)}>
        <span className="action-card__icon"><SpriteIcon name={system.icon} /></span>
        <span><strong>{system.title}</strong><small>{system.description}</small></span>
        <SpriteIcon className="action-card__arrow" name="arrow" />
      </button>)}
    </section>
    <section className="emergency-bar" aria-label="Яаралтай тусламж">
      <a className="emergency-bar__call" href="tel:105"><SpriteIcon name="sos" /><span><strong>105 руу залгах</strong><small>Онцгой байдал · амь насанд аюултай үед</small></span></a>
      <button type="button" className="emergency-bar__more" onClick={() => openView("sos")}>Бусад дугаар, мессеж</button>
    </section>
    <h2 className="other-title">Бусад</h2>
    <div className="other-list">
      {OTHER.map((item) => <button className="report-row" type="button" key={item.view} onClick={() => openView(item.view)}>
        <SpriteIcon name={item.icon} />
        <span><strong>{item.title}</strong><small>{item.description}</small></span>
        <SpriteIcon className="report-row__arrow" name="arrow" />
      </button>)}
    </div>
    <p className="trust-line"><SpriteIcon name="info" />Tsag-uur аврах албыг орлохгүй. Амь насанд аюултай үед 105 руу залгана уу.</p>
  </>;
}
