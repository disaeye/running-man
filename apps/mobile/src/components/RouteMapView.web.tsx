import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import * as maplibregl from "maplibre-gl";
import { useTheme } from "../theme/ThemeProvider";
import { buildOledMapStyle, buildRouteGeoData } from "../core/oledMapStyle";

interface RouteMapViewProps {
  readonly latLngPts: readonly (readonly [number, number])[];
  readonly segmentColors?: readonly string[] | null;
  readonly height?: number;
}

function SvgRouteFallback({
  latLngPts,
  segmentColors,
  height,
  accent,
  startColor,
  endColor,
  bg,
}: {
  readonly latLngPts: readonly (readonly [number, number])[];
  readonly segmentColors?: readonly string[] | null;
  readonly height: number;
  readonly accent: string;
  readonly startColor: string;
  readonly endColor: string;
  readonly bg: string;
}) {
  const [boxWidth, setBoxWidth] = useState(320);

  const projected = useMemo(() => {
    if (latLngPts.length < 2) return null;
    let minLat = latLngPts[0]![0];
    let maxLat = latLngPts[0]![0];
    let minLon = latLngPts[0]![1];
    let maxLon = latLngPts[0]![1];
    for (const [lat, lon] of latLngPts) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
    const pad = 22;
    const innerW = Math.max(40, boxWidth - pad * 2);
    const innerH = Math.max(40, height - pad * 2);
    const spanLon = Math.max(1e-6, maxLon - minLon);
    const spanLat = Math.max(1e-6, maxLat - minLat);
    const scale = Math.min(innerW / spanLon, innerH / spanLat);
    const offsetX = pad + (innerW - spanLon * scale) / 2;
    const offsetY = pad + (innerH - spanLat * scale) / 2;

    const coords = latLngPts.map(([lat, lon]) => {
      const x = offsetX + (lon - minLon) * scale;
      const y = offsetY + (maxLat - lat) * scale;
      return [x, y] as const;
    });
    return {
      coords,
      pointsStr: coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      start: coords[0]!,
      end: coords[coords.length - 1]!,
    };
  }, [latLngPts, boxWidth, height]);

  return (
    <View
      style={[styles.fallback, { backgroundColor: bg }]}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 40 && w !== boxWidth) setBoxWidth(w);
      }}
    >
      {projected ? (
        <Svg width={boxWidth} height={height}>
          {segmentColors && segmentColors.length > 0 ? (
            projected.coords.slice(0, -1).map((pt, i) => {
              const next = projected.coords[i + 1]!;
              const col = segmentColors[Math.min(i, segmentColors.length - 1)] ?? accent;
              return (
                <Line
                  key={i}
                  x1={pt[0]}
                  y1={pt[1]}
                  x2={next[0]}
                  y2={next[1]}
                  stroke={col}
                  strokeWidth={3.6}
                  strokeLinecap="round"
                />
              );
            })
          ) : (
            <>
              <Polyline
                points={projected.pointsStr}
                fill="none"
                stroke={accent}
                strokeOpacity={0.22}
                strokeWidth={9}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Polyline
                points={projected.pointsStr}
                fill="none"
                stroke={accent}
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
          <Circle cx={projected.start[0]} cy={projected.start[1]} r={5.5} fill={startColor} stroke={bg} strokeWidth={2} />
          <Circle cx={projected.end[0]} cy={projected.end[1]} r={5.5} fill={endColor} stroke={bg} strokeWidth={2} />
        </Svg>
      ) : null}
    </View>
  );
}

export function RouteMapView({ latLngPts, segmentColors, height = 210 }: RouteMapViewProps) {
  const { colors, isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const route = useMemo(() => buildRouteGeoData(latLngPts), [latLngPts]);
  const mapStyle = useMemo(() => buildOledMapStyle(isDark), [isDark]);
  const bg = isDark ? "#080A0F" : "#F3F5F8";

  const coloredCollection = useMemo(() => {
    if (!segmentColors || segmentColors.length === 0 || latLngPts.length < 2) return null;
    return {
      type: "FeatureCollection" as const,
      features: latLngPts.slice(0, -1).map((a, i) => {
        const b = latLngPts[i + 1]!;
        return {
          type: "Feature" as const,
          properties: { color: segmentColors[Math.min(i, segmentColors.length - 1)] ?? colors.accent },
          geometry: {
            type: "LineString" as const,
            coordinates: [
              [a[1], a[0]],
              [b[1], b[0]],
            ],
          },
        };
      }),
    };
  }, [latLngPts, segmentColors, colors.accent]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !route) return;
    let map: maplibregl.Map | null = null;
    try {
      map = new maplibregl.Map({
        container: el,
        style: mapStyle as unknown as maplibregl.StyleSpecification,
        center: [...route.center] as [number, number],
        zoom: 12,
        attributionControl: false,
      });

      map.on("load", () => {
        if (!map) return;
        if (coloredCollection) {
          map.addSource("route-colored-src", {
            type: "geojson",
            data: coloredCollection as unknown as GeoJSON.FeatureCollection,
          });
          map.addLayer({
            id: "route-colored-core",
            type: "line",
            source: "route-colored-src",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["get", "color"],
              "line-width": 4,
            },
          });
        } else {
          map.addSource("route-line-src", {
            type: "geojson",
            data: route.lineFeature as unknown as GeoJSON.Feature,
          });
          map.addLayer({
            id: "route-glow",
            type: "line",
            source: "route-line-src",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": colors.accent,
              "line-width": 9,
              "line-opacity": 0.24,
              "line-blur": 4,
            },
          });
          map.addLayer({
            id: "route-core",
            type: "line",
            source: "route-line-src",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": colors.accent,
              "line-width": 3.5,
            },
          });
        }
        map.addSource("route-pts-src", {
          type: "geojson",
          data: route.endpointsCollection as unknown as GeoJSON.FeatureCollection,
        });
        map.addLayer({
          id: "route-pts",
          type: "circle",
          source: "route-pts-src",
          paint: {
            "circle-radius": 5.5,
            "circle-stroke-width": 2,
            "circle-stroke-color": bg,
            "circle-color": ["match", ["get", "role"], "start", colors.success, colors.danger],
          },
        });
        map.fitBounds(
          [
            [...route.sw] as [number, number],
            [...route.ne] as [number, number],
          ],
          { padding: 24, duration: 0 },
        );
      });
    } catch {
      setWebglError(true);
    }

    return () => {
      map?.remove();
    };
  }, [route, coloredCollection, mapStyle, colors.accent, colors.success, colors.danger, bg]);

  if (!route) return null;

  return (
    <View style={[styles.wrap, { height, backgroundColor: bg, borderColor: colors.border }]}>
      {webglError ? (
        <SvgRouteFallback
          latLngPts={latLngPts}
          segmentColors={segmentColors}
          height={height}
          accent={colors.accent}
          startColor={colors.success}
          endColor={colors.danger}
          bg={bg}
        />
      ) : (
        <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  fallback: { flex: 1, alignItems: "center", justifyContent: "center" },
});
