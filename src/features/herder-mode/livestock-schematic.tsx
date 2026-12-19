import { compassLabelMn } from "@/features/location/places";

import "./livestock.css";
import type { LivestockEstimate, LonLat } from "./livestock-estimate";
import { ZONE_LABELS_MN, ZONE_PROBABILITIES } from "./livestock-species";
import { NATURAL_ZONE_LABELS_MN } from "./natural-zones";
import { localWater } from "./terrain";
import type { WaterFeatures } from "./terrain";
import type { LivestockSighting, WindHour } from "./types";

const KM_PER_DEGREE = 111.32;
const SIZE = 320;

/** "Эхлээд хайх" for the innermost zone, and so on outward. */
export function zoneLabelMn(probability: number): string {
  const index = ZONE_PROBABILITIES.findIndex((value) => Math.abs(value - probability) < 1e-6);
  return ZONE_LABELS_MN[index] ?? ZONE_LABELS_MN[ZONE_LABELS_MN.length - 1];
}

/** One-line answer, e.g. "16 км зүүн тийш" or "сүүлд харсан газрын ойролцоо". */
export function estimateHeadline(estimate: LivestockEstimate): string {
  return estimate.centre.distanceKm < 0.5
    ? "сүүлд харсан газрын ойролцоо"
    : `сүүлд харсан газраас ${estimate.centre.distanceKm.toFixed(estimate.centre.distanceKm < 10 ? 1 : 0)} км ${compassLabelMn(estimate.centre.bearingDegrees)} тийш`;
}

/** Area as the side of an equal square, read at a glance: "~12 км орчим талбай". */
export function formatAreaKm2(value: number): string {
  const side = Math.sqrt(Math.max(0, value));
  return `~${side.toFixed(side < 10 ? 1 : 0)} км орчим талбай`;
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
  /** Major rivers and lakes, drawn when loaded. */
  readonly water?: WaterFeatures | null;
}

/**
 * Tile-free north-up sketch of the estimate: rings, search limit, sightings,
 * scale and wind. Used in Lite Mode and on the herder screen.
 */
export function LivestockSchematic({ estimate, previousSightings = [], water = null }: SchematicProps) {
  const kmPerLongitude = KM_PER_DEGREE * Math.max(0.2, Math.cos((estimate.origin.latitude * Math.PI) / 180));
  const toKm = ([longitude, latitude]: LonLat): [number, number] => [
    (longitude - estimate.origin.longitude) * kmPerLongitude,
    (latitude - estimate.origin.latitude) * KM_PER_DEGREE,
  ];
  const outer = estimate.rings[estimate.rings.length - 1];
  const extentPoints: [number, number][] = [[0, 0], ...(outer?.polygon ?? []).map(toKm)];
  for (const sighting of previousSightings) extentPoints.push(toKm([sighting.longitude, sighting.latitude]));
  const home = estimate.home ? toKm([estimate.home.longitude, estimate.home.latitude]) : null;
  if (home) extentPoints.push(home);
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
  const nearbyWater = water ? localWater(water, estimate.origin, extent) : null;
  const kmPoint = ([x, y]: readonly [number, number]) => project([x, y]);

  return (
    <svg className="livestock-schematic" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label}>
      <rect width={SIZE} height={SIZE} className="livestock-schematic__bg" />
      <defs>
        <clipPath id="livestock-schematic-clip"><rect width={SIZE} height={SIZE} /></clipPath>
      </defs>
      {nearbyWater ? (
        <g className="livestock-water" clipPath="url(#livestock-schematic-clip)">
          {nearbyWater.lakes.map((ring, index) => <polygon key={`lake-${index}`} points={ring.map(kmPoint).join(" ")} />)}
          {nearbyWater.segments.map(([x1, y1, x2, y2], index) => <polyline key={`river-${index}`} points={`${kmPoint([x1, y1])} ${kmPoint([x2, y2])}`} />)}
        </g>
      ) : null}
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
      {home ? (
        <g className="livestock-home" transform={`translate(${project(home).replace(",", " ")})`}>
          <path d="M-7 3-7-3 0-8 7-3 7 3Z" />
        </g>
      ) : null}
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
          {zoneLabelMn(ring.probability)} · {formatAreaKm2(ring.areaKm2)}
        </li>
      ))}
      <li><i className="livestock-swatch livestock-swatch--origin" aria-hidden="true" />Сүүлд харсан газар</li>
      {hasPrevious ? <li><i className="livestock-swatch livestock-swatch--previous" aria-hidden="true" />Өмнө харсан газар</li> : null}
      {estimate.home ? <li><i className="livestock-swatch livestock-swatch--home" aria-hidden="true" />Хотон</li> : null}
      <li><i className="livestock-swatch livestock-swatch--limit" aria-hidden="true" />Хайх дээд зай · {estimate.limit.radiusKm} км</li>
      <li>
        {estimate.prevailingWind ? (
          <>
            <WindArrow fromDegrees={estimate.prevailingWind.fromDegrees} size={22} />
            Алга болсноос хойш салхи {windFromLabelMn(estimate.prevailingWind.fromDegrees)} · дунджаар {estimate.prevailingWind.meanSpeedMps} м/с
          </>
        ) : "Алга болсноос хойш салхины чиг тогтворгүй байсан"}
      </li>
    </ul>
  );
}

const ROSE_SECTORS = ["хойд", "зүүн хойд", "зүүн", "зүүн өмнөд", "өмнөд", "баруун өмнөд", "баруун", "баруун хойд"] as const;

/** Share of the week's wind (speed-weighted) blowing FROM each of 8 sectors. */
export function windRose(hours: readonly WindHour[]): readonly number[] | null {
  const sums = new Array<number>(8).fill(0);
  let total = 0;
  for (const hour of hours) {
    if (!Number.isFinite(hour.windSpeedMps) || !Number.isFinite(hour.windDirectionDegrees) || hour.windSpeedMps <= 0) continue;
    const sector = Math.round((((hour.windDirectionDegrees % 360) + 360) % 360) / 45) % 8;
    sums[sector]! += hour.windSpeedMps;
    total += hour.windSpeedMps;
  }
  return total > 0 ? sums.map((value) => value / total) : null;
}

/**
 * The past week's wind at the sighting as an 8-petal rose: each petal points
 * to where the wind came FROM, longer = more and stronger wind.
 */
export function WindRoseCard({ hours }: { readonly hours: readonly WindHour[] }) {
  const rose = windRose(hours);
  if (!rose || hours.length < 24) return null;
  const top = rose.indexOf(Math.max(...rose));
  const max = Math.max(...rose);
  const days = Math.round(hours.length / 24);
  const label = `Сүүлийн ${days} хоногт салхи ихэвчлэн ${ROSE_SECTORS[top]} зүгээс`;
  return (
    <figure className="wind-rose">
      <svg viewBox="-60 -60 120 120" role="img" aria-label={`${label} салхилсан.`}>
        <circle r="50" className="wind-rose__ring" />
        <circle r="25" className="wind-rose__ring" />
        {rose.map((share, index) => {
          const length = 8 + (share / max) * 42;
          const angle = index * 45;
          return (
            <path
              key={ROSE_SECTORS[index]}
              className={index === top ? "wind-rose__petal is-top" : "wind-rose__petal"}
              transform={`rotate(${angle})`}
              d={`M0 0 L${(-length * Math.tan(Math.PI / 16)).toFixed(1)} ${(-length).toFixed(1)} L${(length * Math.tan(Math.PI / 16)).toFixed(1)} ${(-length).toFixed(1)}Z`}
            />
          );
        })}
        <text y="-53" textAnchor="middle" className="wind-rose__north">Х</text>
      </svg>
      <figcaption><strong>{label}</strong> салхилсан. Мал салхи даган туугдах нь элбэг тул энэ зүгийн эсрэг талыг анхаарч хайна уу.</figcaption>
    </figure>
  );
}

/** One sentence on how terrain and water entered this estimate. */
export function terrainSummaryMn(estimate: LivestockEstimate): string {
  const { terrain } = estimate;
  const parts: string[] = [];
  parts.push(terrain.used
    ? "Уул, хөндий, нөмрийг газрын өндрийн мэдээгээр тооцсон."
    : "Газрын өндрийн мэдээ байхгүй тул уул, хөндийг тооцоогүй.");
  const names = terrain.waterNames.filter((name) => /[А-Яа-яӨөҮү]/.test(name));
  const listed = names.length ? ` (${names.join(", ")})` : "";
  if (terrain.water === "open") {
    parts.push(terrain.waterNames.length ? `Ойролцоох том гол, нуурыг${listed} саад гэж тооцсон.` : "Ойролцоо том гол, нуур байхгүй.");
  } else if (terrain.water === "frozen" && terrain.waterNames.length) {
    parts.push(`Ойролцоох гол, нуур${listed} мөстэй үе тул гатлах боломжтой гэж үзсэн.`);
  }
  return parts.join(" ");
}

/** Which way the fan points in calm hours and why. */
export function directionSummaryMn(estimate: LivestockEstimate): string {
  const { direction } = estimate;
  if (direction.bearingDegrees === null || direction.source === null) {
    return "Салхины чиг байнга өөрчлөгдсөн тул тодорхой зүг гаргах боломжгүй: бүсийг бүх зүгт адил тооцсон.";
  }
  const toward = `${compassLabelMn(direction.bearingDegrees)} тийш`;
  if (direction.source === "observed") return `Таны харсан зүгээр (${toward}) нарийнаас өргөсөх бүс тооцсон.`;
  if (direction.source === "home") return `Хотон руугаа (${toward}) буцах замаар тооцсон.`;
  return `Салхи сул үед ч мал салхины уруу бэлчинэ гэж үзэж, өмнөх 7 хоногийн салхины чигээр (${toward}) нарийнаас өргөсөх бүс тооцсон.`;
}

/** One or two sentences on the natural zone and grazing season used. */
export function settingSummaryMn(estimate: LivestockEstimate): string {
  const { setting } = estimate;
  const parts: string[] = [];
  if (setting.zone) parts.push(`${NATURAL_ZONE_LABELS_MN[setting.zone]}.`);
  parts.push(setting.season === "winter-spring"
    ? "Өвөл, хаврын улиралд мал бэлчээрт бага явдаг (өдөрт ~4 км, зун, намар ~6 км) тул бүсийг нарийн тооцсон."
    : "Зун, намрын улиралд мал бэлчээрт их явдаг (өдөрт ~6 км) гэж тооцсон.");
  if (setting.forestHours > 0) parts.push(`Ойд салхи суларна гэж үзэж ${setting.forestHours} цагийн туугдалтыг хагасаар бууруулсан.`);
  return parts.join(" ");
}

/** What the herder should check that the model cannot know. */
export const LIVESTOCK_ASSUMPTIONS_MN: readonly string[] = [
  "Зөвхөн том гол, нуурыг тооцсон; жижиг гол горхи, булаг, худаг, хашаа, зам тооцоогүй.",
  "Газрын өндрийг ~2 км торын дундаж утгаар авсан тул жижиг жалга, хад, хавцал харагдахгүй.",
  "Малын онцлог (хонь бөөнөөрөө туугдах, үхэр хотон руугаа буцах, тэмээ шуурганд хэвтэх) нь малчдын туршлага, гадаадын судалгаанд үндэслэсэн ойролцоо тоо; Монголд газар дээр нь баталгаажаагүй.",
  "Салхи нь ~10 км торын загварын утга; уулархаг газарт бодит салхи өөр байж болно.",
  "Байгалийн бүсийг ~10 км торын экобүсийн зургаас тодорхойлсон: ойн бүсэд задгай энгэр, хээрт төгөл байж болно. Ойд салхи сулрах дүрэм нь хэмжилтгүй таамаг.",
  "Бүс нэг зүг рүү чиглэсэн ч мал эсрэг зүг рүү явсан байж болно: эхлээд сүүлд харсан газрын эргэн тойронд мөр шалгаарай.",
  "Мөр, хөрш айлын мэдээ, нутгийн мэдлэг энэ тооцооноос үргэлж давуу.",
];
