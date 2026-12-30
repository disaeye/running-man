import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import * as maplibregl from "maplibre-gl";
import { useTheme } from "../theme/ThemeProvider";
import { buildOledMapStyle, buildRouteGeoData } from "../core/oledMapStyle";

interface RouteMapViewProps {
  readonly latLngPts: readonly (readonly [number, number])[];
  readonly height?: number;
}

export function RouteMapView({ latLngPts, height = 210 }: RouteMapViewProps) {
  const { colors, isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const route = useMemo(() => buildRouteGeoData(latLngPts), [latLngPts]);
  const mapStyle = useMemo(() => buildOledMapStyle(isDark), [isDark]);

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
            "circle-stroke-color": isDark ? "#090A0D" : "#FFFFFF",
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
  }, [route, mapStyle, colors.accent, colors.success, colors.danger, isDark]);

  if (!route) return null;

  return (
    <View style={[styles.wrap, { height, backgroundColor: isDark ? "#090A0D" : "#F3F5F8", borderColor: colors.border }]}>
      {webglError ? (
        <View style={styles.fallback}>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>OLED 矢量地图（需 WebGL 环境）</Text>
        </View>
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
