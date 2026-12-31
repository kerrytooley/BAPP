import { memo } from "react";
import { Platform, StyleSheet } from "react-native";
import { AppleMaps, GoogleMaps } from "expo-maps";
import type { MapRegion, MapView } from "@utils/sitePin";

export interface SiteMapProps {
    /** Only the starting point: changing it moves the map. */
    opening: MapView;
    onMove: (region: MapRegion) => void;
}

type CameraMove = Parameters<NonNullable<React.ComponentProps<typeof GoogleMaps.View>["onCameraMove"]>>[0];

/**
 * A satellite map with road names, from Apple on iOS and Google on Android.
 * Memoised so that reporting a move never passes the starting point down again.
 */
export const SiteMap = memo(function SiteMap({ opening, onMove }: SiteMapProps): React.JSX.Element {
    const cameraPosition = { coordinates: opening.centre, zoom: opening.zoom };
    const onCameraMove = ({ coordinates, latitudeDelta }: CameraMove) => {
        const { latitude, longitude } = coordinates;
        if (latitude == null || longitude == null) return;
        // Not the zoom level: that depends on screen width, and differs between the two maps.
        onMove({ centre: { latitude, longitude }, latitudeSpan: latitudeDelta });
    };

    return Platform.OS === "ios" ? (
        <AppleMaps.View
            style={StyleSheet.absoluteFill}
            cameraPosition={cameraPosition}
            properties={{ mapType: AppleMaps.MapType.HYBRID }}
            uiSettings={{ compassEnabled: true, myLocationButtonEnabled: false, togglePitchEnabled: false }}
            onCameraMove={onCameraMove}
        />
    ) : (
        <GoogleMaps.View
            style={StyleSheet.absoluteFill}
            cameraPosition={cameraPosition}
            properties={{ mapType: GoogleMaps.MapType.HYBRID }}
            uiSettings={{ mapToolbarEnabled: false, myLocationButtonEnabled: false, tiltGesturesEnabled: false }}
            onCameraMove={onCameraMove}
        />
    );
});
