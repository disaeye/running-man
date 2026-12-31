export type LngLat = [number, number];

export interface RouteGeoData {
  readonly lineFeature: {
    readonly type: "Feature";
    readonly properties: Record<string, never>;
    readonly geometry: {
      readonly type: "LineString";
      coordinates: LngLat[];
    };
  };
  readonly endpointsCollection: {
    readonly type: "FeatureCollection";
    features: {
      readonly type: "Feature";
      readonly properties: { readonly role: "start" | "end" };
      readonly geometry: { readonly type: "Point"; readonly coordinates: LngLat };
    }[];
  };
  readonly ne: LngLat;
  readonly sw: LngLat;
  readonly center: LngLat;
}

export function buildRouteGeoData(latLngPts: readonly (readonly [number, number])[]): RouteGeoData | null {
  if (latLngPts.length < 2) return null;
  const coords: LngLat[] = latLngPts.map(([lat, lng]) => [lng, lat]);
  let minLng = coords[0]![0];
  let maxLng = coords[0]![0];
  let minLat = coords[0]![1];
  let maxLat = coords[0]![1];
  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const padLng = Math.max((maxLng - minLng) * 0.14, 0.0012);
  const padLat = Math.max((maxLat - minLat) * 0.14, 0.0012);

  return {
    lineFeature: {
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: coords },
    },
    endpointsCollection: {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { role: "start" }, geometry: { type: "Point", coordinates: coords[0]! } },
        {
          type: "Feature",
          properties: { role: "end" },
          geometry: { type: "Point", coordinates: coords[coords.length - 1]! },
        },
      ],
    },
    ne: [maxLng + padLng, maxLat + padLat],
    sw: [minLng - padLng, minLat - padLat],
    center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
  };
}

/**
 * Precision OLED Athletic Instrument MapLibre Style JSON.
 * Uses OpenFreeMap (OpenMapTiles schema, WGS-84, zero API key) with zero commercial POI clutter.
 */
export function buildOledMapStyle(isDark: boolean) {
  const bg = isDark ? "#080A0F" : "#F3F5F8";
  const water = isDark ? "#0D1522" : "#DCE6F2";
  const park = isDark ? "#0E1612" : "#E3EDE6";
  const building = isDark ? "#12151D" : "#E6EAF0";
  const roadMinor = isDark ? "#1A1E28" : "#D8DFE8";
  const roadSecondary = isDark ? "#232937" : "#C7D0DC";
  const roadMajor = isDark ? "#2D3547" : "#B6C2D1";
  const roadPath = isDark ? "#1F2633" : "#CFD8E3";

  return {
    version: 8 as const,
    name: isDark ? "RunningMan-OLED-Dark" : "RunningMan-Light",
    sources: {
      openmaptiles: {
        type: "vector" as const,
        url: "https://tiles.openfreemap.org/planet",
      },
    },
    layers: [
      { id: "background", type: "background" as const, paint: { "background-color": bg } },
      {
        id: "landcover-park",
        type: "fill" as const,
        source: "openmaptiles",
        "source-layer": "park",
        paint: { "fill-color": park, "fill-opacity": 0.7 },
      },
      {
        id: "water",
        type: "fill" as const,
        source: "openmaptiles",
        "source-layer": "water",
        paint: { "fill-color": water },
      },
      {
        id: "waterway",
        type: "line" as const,
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: { "line-color": water, "line-width": 1.2 },
      },
      {
        id: "building",
        type: "fill" as const,
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 13,
        paint: { "fill-color": building, "fill-opacity": 0.65 },
      },
      {
        id: "road-path",
        type: "line" as const,
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", "class", "path", "track"],
        layout: { "line-cap": "round" as const, "line-join": "round" as const },
        paint: { "line-color": roadPath, "line-width": 1, "line-dasharray": [2, 2] },
      },
      {
        id: "road-minor",
        type: "line" as const,
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", "class", "minor", "service", "street"],
        layout: { "line-cap": "round" as const, "line-join": "round" as const },
        paint: { "line-color": roadMinor, "line-width": 1.1 },
      },
      {
        id: "road-secondary",
        type: "line" as const,
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", "class", "secondary", "tertiary"],
        layout: { "line-cap": "round" as const, "line-join": "round" as const },
        paint: { "line-color": roadSecondary, "line-width": 1.6 },
      },
      {
        id: "road-major",
        type: "line" as const,
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: ["in", "class", "motorway", "trunk", "primary"],
        layout: { "line-cap": "round" as const, "line-join": "round" as const },
        paint: { "line-color": roadMajor, "line-width": 2.2 },
      },
    ],
  };
}
