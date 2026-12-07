import type { StyleSpecification } from "maplibre-gl";

export const OSM_TILE_TEMPLATE =
  "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

/**
 * OSM Standard is suitable for a modest development demo, not guaranteed
 * production capacity. Keep this isolated so university-hosted vector tiles
 * can replace it without changing the map component.
 */
export function createBasemapStyle(
  { colour = false }: { readonly colour?: boolean } = {},
): StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: [OSM_TILE_TEMPLATE],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 19,
        attribution: OSM_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: "osm-basemap",
        type: "raster",
        source: "osm",
        // Neutral greyscale base under the weather field, which is multiplied
        // on top (see weather-map.css) so its colours stay true and roads,
        // borders and labels remain readable through it. Maps without a
        // weather field (the livestock search) keep OSM's own colours, which
        // show rivers, forest and terrain a herder can recognise.
        paint: colour ? { "raster-opacity": 1 } : {
          "raster-opacity": 1,
          "raster-saturation": -1,
          "raster-contrast": 0.12,
          "raster-brightness-min": 0.1,
          "raster-brightness-max": 0.98,
        },
      },
    ],
  };
}
