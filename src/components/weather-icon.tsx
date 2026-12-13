import { weatherIconFor } from "@/lib/weather-code";
import type { WeatherIconName } from "@/lib/weather-code";

interface WeatherIconProps {
  /** WMO weather code, or an icon name for conditions without a code (wind, dust). */
  readonly code?: number;
  readonly name?: WeatherIconName;
  readonly isDay?: boolean;
  /** Rendered size in px; the files are 64×64 vectors. */
  readonly size?: number;
  /** Spoken label; omit when the condition is already written next to it. */
  readonly label?: string;
  readonly className?: string;
  /** Set for the one above-the-fold hero icon only. */
  readonly priority?: boolean;
}

/**
 * A 3D-style weather icon from public/wx, as a cached <img>: no JS, no
 * inline SVG weight in the HTML, gradients that render the same in every
 * browser. Width and height are fixed so it never shifts the layout.
 */
export function WeatherIcon({ code, name, isDay = true, size = 48, label, className, priority = false }: WeatherIconProps) {
  const icon = name ?? weatherIconFor(code ?? -1, isDay);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny static SVG; next/image adds nothing here.
    <img
      className={className ? `wx-icon ${className}` : "wx-icon"}
      src={`/wx/${icon}.webp`}
      width={size}
      height={size}
      alt={label ?? ""}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
    />
  );
}
