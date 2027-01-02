import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import MapLibreGL from "@maplibre/maplibre-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { buildOledMapStyle, buildRouteGeoData } from "../core/oledMapStyle";

interface RouteMapViewProps {
  readonly latLngPts: readonly (readonly [number, number])[];
  readonly segmentColors?: readonly string[] | null;
  readonly height?: number;
}

export function RouteMapView({ latLngPts, segmentColors, height = 210 }: RouteMapViewProps) {
  const { colors, isDark } = useTheme();
  const route = useMemo(() => buildRouteGeoData(latLngPts), [latLngPts]);
  const mapStyle = useMemo(() => JSON.stringify(buildOledMapStyle(isDark)), [isDark]);

  const coloredCollection = useMemo(() => {
    if (!segmentColors || segmentColors.length === 0 || latLngPts.length < 2) return null;
    const features: Array<{
      type: "Feature";
      properties: { color: string };
      geometry: { type: "LineString"; coordinates: [number, number][] };
    }> = [];
    for (let i = 0; i < latLngPts.length - 1; i++) {
      const a = latLngPts[i]!;
      const b = latLngPts[i + 1]!;
      const col = segmentColors[Math.min(i, segmentColors.length - 1)] ?? colors.accent;
      features.push({
        type: "Feature",
        properties: { color: col },
        geometry: {
          type: "LineString",
          coordinates: [
            [a[1], a[0]],
            [b[1], b[0]],
          ],
        },
      });
    }
    return { type: "FeatureCollection" as const, features };
  }, [latLngPts, segmentColors, colors.accent]);

  if (!route) return null;

  return (
    <View style={[styles.wrap, { height, backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <MapLibreGL.MapView
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        logoEnabled={false}
        attributionEnabled={false}
        compassEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
      >
        <MapLibreGL.Camera
          bounds={{
            ne: [...route.ne],
            sw: [...route.sw],
            paddingTop: 24,
            paddingBottom: 24,
            paddingLeft: 24,
            paddingRight: 24,
          }}
          animationDuration={0}
        />

        {coloredCollection ? (
          <MapLibreGL.ShapeSource id="route-colored-src" shape={coloredCollection as unknown as GeoJSON.FeatureCollection}>
            <MapLibreGL.LineLayer
              id="route-colored-core"
              style={{
                lineColor: ["get", "color"],
                lineWidth: 4,
                lineCap: "round",
                lineJoin: "round",
              }}
            />
          </MapLibreGL.ShapeSource>
        ) : (
          <MapLibreGL.ShapeSource id="route-line-src" shape={route.lineFeature as unknown as GeoJSON.Feature}>
            <MapLibreGL.LineLayer
              id="route-glow"
              style={{
                lineColor: colors.accent,
                lineWidth: 9,
                lineOpacity: 0.24,
                lineBlur: 4,
                lineCap: "round",
                lineJoin: "round",
              }}
            />
            <MapLibreGL.LineLayer
              id="route-core"
              style={{
                lineColor: colors.accent,
                lineWidth: 3.5,
                lineCap: "round",
                lineJoin: "round",
              }}
            />
          </MapLibreGL.ShapeSource>
        )}

        <MapLibreGL.ShapeSource id="route-pts-src" shape={route.endpointsCollection as unknown as GeoJSON.FeatureCollection}>
          <MapLibreGL.CircleLayer
            id="route-pts"
            style={{
              circleRadius: 5.5,
              circleStrokeWidth: 2,
              circleStrokeColor: isDark ? "#080A0F" : "#FFFFFF",
              circleColor: ["match", ["get", "role"], "start", colors.success, colors.danger],
            }}
          />
        </MapLibreGL.ShapeSource>
      </MapLibreGL.MapView>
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
});
