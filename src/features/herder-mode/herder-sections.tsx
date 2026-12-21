import { SpriteIcon } from "@/components/sprite-icon";
import type { SpriteIconName } from "@/components/sprite-icon";

import type { HerderView } from "./types";

export type SectionTone = "blue" | "ochre" | "red" | "orange" | "teal" | "violet" | "green" | "slate";

interface HerderSection {
  /** Full name: menu, side navigation, rows. */
  readonly title: string;
  /** Short name under a tab or shortcut icon. */
  readonly short: string;
  readonly hint: string;
  readonly icon: SpriteIconName;
  readonly tone: SectionTone;
}

/** Every herder screen once: tabs, shortcuts, side navigation and menu read this. */
export const SECTIONS: Readonly<Record<HerderView, HerderSection>> = {
  home: { title: "Нүүр", short: "Нүүр", hint: "", icon: "home", tone: "ochre" },
  livestock: { title: "Мал хайх", short: "Мал хайх", hint: "Хаана байж болохыг тооцно", icon: "livestock", tone: "ochre" },
  hazards: { title: "Аюулт үзэгдэл", short: "Аюул", hint: "Ойрын 24 цаг", icon: "alert", tone: "orange" },
  sos: { title: "Яаралтай тусламж", short: "Тусламж", hint: "Залгах, мессеж бэлдэх", icon: "sos", tone: "red" },
  weather: { title: "Цаг агаар", short: "Цаг агаар", hint: "Одоо ба дараагийн 24 цаг", icon: "partly", tone: "blue" },
  fire: { title: "Гал түймэр", short: "Гал", hint: "Хиймэл дагуулаас илэрсэн гал", icon: "fire", tone: "red" },
  road: { title: "Замын нөхцөл", short: "Зам", hint: "Явах, очих газрын цаг агаар", icon: "road", tone: "slate" },
  person: { title: "Хүн хайх", short: "Хүн хайх", hint: "Хайлтын төлөвлөгөө", icon: "person-search", tone: "violet" },
  report: { title: "Тэмдэглэл бичих", short: "Тэмдэглэл", hint: "Зам, бэлчээр, аюул", icon: "report", tone: "teal" },
  notifications: { title: "Мэдэгдэл", short: "Мэдэгдэл", hint: "Аюул ойртоход утсанд сануулна", icon: "bell", tone: "green" },
  profile: { title: "Миний мэдээлэл", short: "Миний", hint: "Итгэлтэй хүмүүс, байршил", icon: "person", tone: "blue" },
  menu: { title: "Цэс", short: "Цэс", hint: "Бүх хэсэг", icon: "menu", tone: "slate" },
};

/** Where "back" goes; screens not listed go to the home feed. */
export const PARENT: Partial<Readonly<Record<HerderView, HerderView>>> = {
  weather: "hazards",
  fire: "hazards",
  road: "hazards",
  person: "menu",
  report: "menu",
  profile: "menu",
};

export function isHerderView(value: string): value is HerderView {
  return Object.hasOwn(SECTIONS, value);
}

export function SectionIcon({ view }: { readonly view: HerderView }) {
  const section = SECTIONS[view];
  return <span className={`round-icon tone-${section.tone}`}><SpriteIcon name={section.icon} /></span>;
}

/** A card of rows, each opening one screen. */
export function SectionRows({ views, openView, label }: { readonly views: readonly HerderView[]; readonly openView: (view: HerderView) => void; readonly label: string }) {
  return <nav className="rows-card" aria-label={label}>
    {views.map((view) => <button className="nav-row" type="button" key={view} onClick={() => openView(view)}>
      <SectionIcon view={view} />
      <span><strong>{SECTIONS[view].title}</strong><small>{SECTIONS[view].hint}</small></span>
      <SpriteIcon className="nav-row__arrow" name="arrow" />
    </button>)}
  </nav>;
}
