import type { Map as MapLibreMap } from "maplibre-gl";

import type { MapAreaOverlay, MapLonLat } from "./map-engine.types";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Ring colours by probability, outermost lightest (matches livestock.css). */
const RING_STYLE: Readonly<Record<number, { fill: string; stroke: string; width: string; dash?: string }>> = {
  95: { fill: "rgba(245, 165, 36, 0.2)", stroke: "#c2410c", width: "1.5", dash: "5 5" },
  80: { fill: "rgba(234, 88, 12, 0.24)", stroke: "#c2410c", width: "1.8" },
  50: { fill: "rgba(185, 28, 28, 0.32)", stroke: "#7f1d1d", width: "2.4" },
};

function svgElement<Name extends keyof SVGElementTagNameMap>(name: Name, attributes: Record<string, string>): SVGElementTagNameMap[Name] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/**
 * Draws a MapAreaOverlay as SVG above the weather canvases. A few hundred
 * points are re-projected once per animation frame while the map moves,
 * which stays cheap on slow phones and keeps the zone crisp at any zoom.
 */
export class AreaOverlayRenderer {
  private data: MapAreaOverlay | null = null;
  private frame: number | null = null;
  private shapes: { element: SVGElement; points: readonly MapLonLat[]; closed: boolean }[] = [];
  private dots: { element: SVGCircleElement; point: MapLonLat }[] = [];

  constructor(private readonly map: MapLibreMap, private readonly svg: SVGSVGElement) {}

  setData(data: MapAreaOverlay | null): void {
    this.data = data;
    this.svg.replaceChildren();
    this.shapes = [];
    this.dots = [];
    if (!data) return;
    const shape = (points: readonly MapLonLat[], closed: boolean, attributes: Record<string, string>) => {
      const element = svgElement("path", attributes);
      this.svg.append(element);
      this.shapes.push({ element, points, closed });
    };
    shape(data.limit, true, { fill: "none", stroke: "#3d4b52", "stroke-width": "1.6", "stroke-dasharray": "7 6" });
    for (const ring of [...data.rings].sort((a, b) => b.probability - a.probability)) {
      const style = RING_STYLE[Math.round(ring.probability * 100)] ?? RING_STYLE[80]!;
      shape(ring.polygon, true, {
        fill: style.fill,
        stroke: style.stroke,
        "stroke-width": style.width,
        "stroke-linejoin": "round",
        ...(style.dash ? { "stroke-dasharray": style.dash } : {}),
      });
    }
    shape(data.path, false, { fill: "none", stroke: "#123b2c", "stroke-width": "2.2", "stroke-dasharray": "2 5", "stroke-linecap": "round" });
    if (data.previous.length) {
      shape([...data.previous, data.origin], false, { fill: "none", stroke: "#4b585e", "stroke-width": "2", "stroke-dasharray": "2 5", "stroke-linecap": "round" });
    }
    const dot = (point: MapLonLat, fill: string, radius: string) => {
      const element = svgElement("circle", { r: radius, fill, stroke: "#fff", "stroke-width": "3" });
      this.svg.append(element);
      this.dots.push({ element, point });
    };
    for (const point of data.previous) dot(point, "#4b585e", "5.5");
    dot(data.origin, "#1d4f3a", "7.5");
    this.render();
  }

  /** Re-projects on the next frame; call on move, zoom and resize. */
  schedule(): void {
    if (this.frame !== null || !this.data) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
  }

  private render(): void {
    for (const { element, points, closed } of this.shapes) {
      let d = "";
      for (let index = 0; index < points.length; index += 1) {
        const { x, y } = this.map.project(points[index] as [number, number]);
        d += `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      element.setAttribute("d", closed ? `${d}Z` : d);
    }
    for (const { element, point } of this.dots) {
      const { x, y } = this.map.project(point as [number, number]);
      element.setAttribute("cx", x.toFixed(1));
      element.setAttribute("cy", y.toFixed(1));
    }
  }

  /** [[west, south], [east, north]] of the outer ring, origin and sightings. */
  bounds(): [[number, number], [number, number]] | null {
    if (!this.data) return null;
    const outer = [...this.data.rings].sort((a, b) => b.probability - a.probability)[0];
    const points = [...(outer?.polygon ?? []), this.data.origin, ...this.data.previous];
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const [longitude, latitude] of points) {
      west = Math.min(west, longitude);
      east = Math.max(east, longitude);
      south = Math.min(south, latitude);
      north = Math.max(north, latitude);
    }
    return Number.isFinite(west) ? [[west, south], [east, north]] : null;
  }

  dispose(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.svg.replaceChildren();
  }
}
