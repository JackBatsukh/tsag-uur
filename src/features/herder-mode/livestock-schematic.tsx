import { compassLabelMn } from "@/features/location/places";

import "./livestock.css";
import type { LivestockEstimate, LonLat } from "./livestock-estimate";
import type { LivestockSighting } from "./types";

const KM_PER_DEGREE = 111.32;
const SIZE = 320;
const PERCENT = (probability: number) => `${Math.round(probability * 100)}%`;

/** One-line answer, e.g. "16 км зүүн тийш" or "сүүлд харсан газрын ойролцоо". */
export function estimateHeadline(estimate: LivestockEstimate): string {
  return estimate.centre.distanceKm < 0.5
    ? "сүүлд харсан газрын ойролцоо"
    : `сүүлд харсан газраас ${estimate.centre.distanceKm.toFixed(estimate.centre.distanceKm < 10 ? 1 : 0)} км ${compassLabelMn(estimate.centre.bearingDegrees)} тийш`;
}

export function formatAreaKm2(value: number): string {
  return `${value.toFixed(value < 10 ? 1 : 0)} км²`;
}

const ABLATIVE_MN: Readonly<Record<string, string>> = {
  хойд: "хойдоос",
  зүүн: "зүүнээс",
  өмнөд: "өмнөдөөс",
  баруун: "баруунаас",
};

/** "баруунаас", "зүүн хойдоос": where the wind comes from. */
export function windFromLabelMn(fromDegrees: number): string {
  const words = compassLabelMn(fromDegrees).split(" ");
  const last = words.pop() ?? "";
  return [...words, ABLATIVE_MN[last] ?? last].join(" ");
}

function niceScaleKm(maxKm: number): number {
  for (const step of [0.5, 1, 2, 5, 10, 20, 50, 100]) if (step >= maxKm / 4) return step;
  return 100;
}

/** Arrow pointing the way the wind blows (downwind), drawn north-up. */
export function WindArrow({ fromDegrees, size = 28 }: { readonly fromDegrees: number; readonly size?: number }) {
  return (
    <svg className="livestock-wind-arrow" width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
      <g transform={`rotate(${(fromDegrees + 180) % 360})`}>
        <path d="M0 9V-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M-5 -2 0 -9 5 -2Z" fill="currentColor" />
      </g>
    </svg>
  );
}

interface SchematicProps {
  readonly estimate: LivestockEstimate;
  readonly previousSightings?: readonly LivestockSighting[];
}

/**
 * Tile-free north-up sketch of the estimate: rings, search limit, sightings,
 * scale and wind. Used in Lite Mode and on the herder screen.
 */
export function LivestockSchematic({ estimate, previousSightings = [] }: SchematicProps) {
  const kmPerLongitude = KM_PER_DEGREE * Math.max(0.2, Math.cos((estimate.origin.latitude * Math.PI) / 180));
  const toKm = ([longitude, latitude]: LonLat): [number, number] => [
    (longitude - estimate.origin.longitude) * kmPerLongitude,
    (latitude - estimate.origin.latitude) * KM_PER_DEGREE,
  ];
  const outer = estimate.rings[estimate.rings.length - 1];
  const extentPoints: [number, number][] = [[0, 0], ...(outer?.polygon ?? []).map(toKm)];
  for (const sighting of previousSightings) extentPoints.push(toKm([sighting.longitude, sighting.latitude]));
  let extent = 0.5;
  for (const [x, y] of extentPoints) extent = Math.max(extent, Math.abs(x), Math.abs(y));
  // Show the whole search circle when it is not much larger than the rings.
  if (estimate.limit.radiusKm <= extent * 1.6) extent = Math.max(extent, estimate.limit.radiusKm);
  extent *= 1.18;
  const scale = SIZE / 2 / extent;
  const project = ([x, y]: [number, number]) => `${(SIZE / 2 + x * scale).toFixed(1)},${(SIZE / 2 - y * scale).toFixed(1)}`;
  const polygonPoints = (polygon: readonly LonLat[]) => polygon.map((point) => project(toKm(point))).join(" ");
  const scaleKm = niceScaleKm(extent * 2);
  const label = `Тооцоолсон хайх бүсийн схем: ${estimateHeadline(estimate)}.`;

  return (
    <svg className="livestock-schematic" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label}>
      <rect width={SIZE} height={SIZE} className="livestock-schematic__bg" />
      <circle
        className="livestock-limit"
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={estimate.limit.radiusKm * scale}
      />
      {[...estimate.rings].reverse().map((ring) => (
        <polygon key={ring.probability} className={`livestock-ring livestock-ring--${Math.round(ring.probability * 100)}`} points={polygonPoints(ring.polygon)} />
      ))}
      <polyline className="livestock-path" points={estimate.path.map((point) => project(toKm(point))).join(" ")} />
      {previousSightings.length ? (
        <polyline
          className="livestock-sightings-line"
          points={[...previousSightings.map((sighting) => project(toKm([sighting.longitude, sighting.latitude]))), project([0, 0])].join(" ")}
        />
      ) : null}
      {previousSightings.map((sighting) => {
        const [x, y] = project(toKm([sighting.longitude, sighting.latitude])).split(",");
        return <circle key={`${sighting.time}-${sighting.latitude}`} className="livestock-previous" cx={x} cy={y} r="5" />;
      })}
      <circle className="livestock-origin" cx={SIZE / 2} cy={SIZE / 2} r="7" />
      <g className="livestock-schematic__north" transform={`translate(${SIZE - 22} 24)`}>
        <path d="M0 -14 6 4 0 0 -6 4Z" />
        <text y="18" textAnchor="middle">Х</text>
      </g>
      {estimate.prevailingWind ? (
        <g className="livestock-schematic__wind" transform="translate(24 24)">
          <g transform={`rotate(${(estimate.prevailingWind.fromDegrees + 180) % 360})`}>
            <path d="M0 11V-7" strokeWidth="3" strokeLinecap="round" />
            <path d="M-6 -2 0 -11 6 -2Z" />
          </g>
        </g>
      ) : null}
      <g className="livestock-schematic__scale" transform={`translate(14 ${SIZE - 16})`}>
        <path d={`M0 -5V0H${(scaleKm * scale).toFixed(1)}V-5`} />
        <text x={(scaleKm * scale) / 2} y="-8" textAnchor="middle">{scaleKm} км</text>
      </g>
    </svg>
  );
}

export function LivestockLegend({ estimate, hasPrevious }: { readonly estimate: LivestockEstimate; readonly hasPrevious: boolean }) {
  return (
    <ul className="livestock-legend" aria-label="Тэмдэглэгээ">
      {estimate.rings.map((ring) => (
        <li key={ring.probability}>
          <i className={`livestock-swatch livestock-swatch--${Math.round(ring.probability * 100)}`} aria-hidden="true" />
          {PERCENT(ring.probability)} магадлалтай бүс · {formatAreaKm2(ring.areaKm2)}
        </li>
      ))}
      <li><i className="livestock-swatch livestock-swatch--origin" aria-hidden="true" />Сүүлд харсан газар</li>
      {hasPrevious ? <li><i className="livestock-swatch livestock-swatch--previous" aria-hidden="true" />Өмнө харсан газар</li> : null}
      <li><i className="livestock-swatch livestock-swatch--limit" aria-hidden="true" />Хайх дээд зай · {estimate.limit.radiusKm} км</li>
      <li>
        {estimate.prevailingWind ? (
          <>
            <WindArrow fromDegrees={estimate.prevailingWind.fromDegrees} size={22} />
            Салхи {windFromLabelMn(estimate.prevailingWind.fromDegrees)} · дунджаар {estimate.prevailingWind.meanSpeedMps} м/с
          </>
        ) : "Салхины чиглэл тогтворгүй байсан"}
      </li>
    </ul>
  );
}

/** What the herder should check that the model cannot know. */
export const LIVESTOCK_ASSUMPTIONS_MN: readonly string[] = [
  "Газрын бартаа, гол ус, хашаа, зам тооцоогүй: мал хотгор, нөмөр, усны зүг явах нь элбэг.",
  "Малын зуршил (бэлчээр, худаг, буцаж ирдэг зам) загварт байхгүй.",
  "Салхи нь ~10–25 км торын загварын утга; уулархаг газарт бодит салхи өөр байж болно.",
  "Малын явах хурд ойролцоо тоо, Монголын нөхцөлд баталгаажаагүй.",
  "Мөр, хөрш айлын мэдээ, нутгийн мэдлэг энэ тооцооноос үргэлж давуу.",
];
