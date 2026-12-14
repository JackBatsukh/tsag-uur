import type { SpriteIconName } from "@/components/sprite-icon";

/** The app's modes, shared by the wide tab row and the phone mode menu. */
export type AppMode = "citizen" | "herder" | "farmer" | "researcher";

export const MODES: readonly {
  readonly mode: AppMode;
  readonly href: string;
  readonly label: string;
  readonly icon: SpriteIconName;
  readonly description: string;
}[] = [
  { mode: "citizen", href: "/", label: "Иргэн", icon: "weather", description: "Цаг агаар, газрын зураг" },
  { mode: "herder", href: "/herder", label: "Малчин", icon: "livestock", description: "SOS, мал хайх, гал түймэр" },
  { mode: "farmer", href: "/farmer", label: "Тариаланч", icon: "sprout", description: "Талбайн зөвлөмж" },
  { mode: "researcher", href: "/researcher", label: "Судлаач", icon: "flask", description: "Удахгүй" },
];
