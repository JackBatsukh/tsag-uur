import type { WeatherTimeStep } from "@/features/weather-data";

import {
  ChevronIcon,
  PauseIcon,
  PlayIcon,
} from "./explorer-icons";

interface ForecastTimelineProps {
  readonly timeSteps: readonly WeatherTimeStep[];
  readonly activeIndex: number;
  readonly isPlaying: boolean;
  readonly onActiveIndexChange: (index: number) => void;
  readonly onPlayingChange: (playing: boolean) => void;
}

/** Map time: play, step and a slider over the GFS time steps. */
export function ForecastTimeline({
  timeSteps,
  activeIndex,
  isPlaying,
  onActiveIndexChange,
  onPlayingChange,
}: ForecastTimelineProps) {
  const active = timeSteps[activeIndex];
  const maximum = Math.max(0, timeSteps.length - 1);

  return (
    <section className="timeline" aria-labelledby="timeline-title" data-sheet-nodrag="">
      <button
        type="button"
        className="timeline__play"
        onClick={() => onPlayingChange(!isPlaying)}
        aria-label={isPlaying ? "Цагийн хөдөлгөөнийг түр зогсоох" : "Цагийн хөдөлгөөнийг тоглуулах"}
        aria-pressed={isPlaying}
      >
        {isPlaying ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div className="timeline__main">
        <p className="timeline__now">
          <span id="timeline-title" className="sr-only">Газрын зургийн цаг</span>
          <strong className="num">{active?.labelMn ?? "—"}</strong>
          <span>УБ цаг · GFS</span>
        </p>
        <label className="sr-only" htmlFor="forecast-time-range">Газрын зургийн цаг сонгох</label>
        <input
          id="forecast-time-range"
          className="timeline__range"
          type="range"
          min={0}
          max={maximum}
          step={1}
          value={activeIndex}
          onChange={(event) => onActiveIndexChange(Number(event.target.value))}
          aria-valuetext={active?.labelMn}
          style={{ "--timeline-progress": `${maximum === 0 ? 0 : (activeIndex / maximum) * 100}%` } as React.CSSProperties}
        />
      </div>
      <div className="timeline__steps">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onActiveIndexChange(Math.max(0, activeIndex - 1))}
          disabled={activeIndex === 0}
          aria-label="Өмнөх цаг"
        >
          <ChevronIcon className="timeline__back" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onActiveIndexChange(Math.min(maximum, activeIndex + 1))}
          disabled={activeIndex === maximum}
          aria-label="Дараагийн цаг"
        >
          <ChevronIcon />
        </button>
      </div>
    </section>
  );
}
