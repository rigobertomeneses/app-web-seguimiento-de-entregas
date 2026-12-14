// Map of the delivery (faro-app-2 «Entrega activa con mapa»): the destination, the driver's own position and the
// pending stretch as a dashed straight line. react-native-maps runs in Expo Go (ADR 0006); the line is straight
// because the app has no routing engine (ADR 0010).
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type MapStyleElement } from 'react-native-maps';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../../core/theme/ThemeProvider';
import { AppText } from '../../../core/ui/AppText';
import { Icon } from '../../../core/ui/Icon';

type Point = { lat: number; lng: number };

interface Props {
  destination: Point;
  me: Point | null;
  meLabel: string;
  /** Draw the dashed stretch from the driver to the destination (picked_up, in_transit). */
  showLeg: boolean;
  bottomInset: number;
  topInset: number;
}

/** Google Maps dark style close to the panel's dark map. */
const darkStyle: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#141c1a' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8d9994' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0a100e' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#24312d' }] },
  { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ color: '#2c3a36' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#33443f' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0b1513' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

const lightStyle: MapStyleElement[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

const toLatLng = (p: Point) => ({ latitude: p.lat, longitude: p.lng });

export function DeliveryMap({ destination, me, meLabel, showLeg, bottomInset, topInset }: Props) {
  const { t } = useTranslation();
  const { colors, dark } = useTheme();
  const map = useRef<MapView>(null);
  const hasMe = me !== null;

  // Frame both points once the driver's position is known, and again when it first appears.
  useEffect(() => {
    const points = me ? [toLatLng(destination), toLatLng(me)] : [toLatLng(destination)];
    const timer = setTimeout(() => {
      if (points.length > 1) {
        map.current?.fitToCoordinates(points, { edgePadding: { top: topInset + 40, right: 60, bottom: bottomInset + 40, left: 60 }, animated: false });
      } else {
        map.current?.animateCamera({ center: points[0], zoom: 15 }, { duration: 0 });
      }
    }, 250);
    return () => clearTimeout(timer);
    // Reframed when the destination changes and when «me» first appears, not on every reading.
  }, [destination.lat, destination.lng, hasMe]); // me, insets: read at that moment on purpose

  return (
    <MapView
      ref={map}
      style={StyleSheet.absoluteFill}
      provider={PROVIDER_GOOGLE}
      customMapStyle={dark ? darkStyle : lightStyle}
      initialRegion={{ ...toLatLng(destination), latitudeDelta: 0.02, longitudeDelta: 0.02 }}
      toolbarEnabled={false}
      showsCompass={false}
      showsMyLocationButton={false}
      testID="delivery-map"
    >
      {showLeg && me && (
        <Polyline coordinates={[toLatLng(me), toLatLng(destination)]} strokeColor={colors.signal} strokeWidth={5} lineDashPattern={[10, 10]} />
      )}
      <Marker coordinate={toLatLng(destination)} anchor={{ x: 0.5, y: 0.5 }} title={t('order.destination')}>
        <View style={[styles.dest, { borderColor: dark ? '#FFFFFF' : '#0F1A17', backgroundColor: '#0F1A17' }]}>
          <View style={styles.destInner}>
            <Icon name="home" color="#FFFFFF" size={16} strokeWidth={2.2} />
          </View>
        </View>
      </Marker>
      {me && (
        <Marker coordinate={toLatLng(me)} anchor={{ x: 0.5, y: 0.5 }} title={t('order.myPosition')}>
          <View style={[styles.me, { backgroundColor: colors.signal }]}>
            <AppText weight="extrabold" size={13} color="#FFFFFF">
              {meLabel}
            </AppText>
          </View>
        </Marker>
      )}
    </MapView>
  );
}

const styles = StyleSheet.create({
  dest: { width: 34, height: 34, borderRadius: 8, borderWidth: 2, transform: [{ rotate: '45deg' }], alignItems: 'center', justifyContent: 'center' },
  destInner: { transform: [{ rotate: '-45deg' }] },
  me: { width: 42, height: 42, borderRadius: 21, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
});
