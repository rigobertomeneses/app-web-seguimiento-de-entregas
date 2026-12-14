'use client';
// MapLibre GL map with OpenFreeMap tiles (browser only: maplibre-gl is imported inside the effect).
// Drivers and active orders are HTML markers kept in sync with the live state; the pending leg of each active
// order (driver → destination) is a dashed line layer, re-added after every style change (light/dark).
import type { Order } from '@faro/contracts';
import type { GeoJSONSource, Map as MlMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { markerSvg } from '@/components/Icon';
import { MAP_CENTER, MAP_STYLES, MAP_ZOOM } from '@/lib/config';
import type { Theme } from '@/lib/theme';
import { driverLook, initials, isFinal, LOOK_COLORS } from '../live/selectors';
import type { LiveDriver } from '../live/state';

export interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Props {
  theme: Theme;
  drivers?: Record<number, LiveDriver>;
  orders?: Record<number, Order>;
  stale?: boolean;
  selectedOrderId?: number | null;
  onSelectOrder?: (id: number) => void;
  /** Room taken by the floating panels, so fitBounds keeps markers visible. */
  padding?: MapPadding;
  interactive?: boolean;
  /** Labels for the markers' accessible names. */
  labels?: { driver: (name: string) => string; order: (code: string) => string };
}

const PENDING_SOURCE = 'faro-pending';
const DEFAULT_PADDING: MapPadding = { top: 40, bottom: 40, left: 40, right: 40 };
const NO_DRIVERS: Record<number, LiveDriver> = {};
const NO_ORDERS: Record<number, Order> = {};

function pendingLegs(drivers: Record<number, LiveDriver>, orders: Record<number, Order>) {
  const features = [];
  for (const o of Object.values(orders)) {
    if (isFinal(o) || o.status === 'created' || !o.driverId) continue;
    const d = drivers[o.driverId];
    if (!d?.position) continue;
    const look = driverLook(d, orders);
    features.push({
      type: 'Feature' as const,
      properties: { color: look === 'offline' ? LOOK_COLORS.offline : LOOK_COLORS[look] },
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [d.position.lng, d.position.lat],
          [o.address.lng, o.address.lat],
        ],
      },
    });
  }
  return { type: 'FeatureCollection' as const, features };
}

function addPendingLayer(map: MlMap) {
  if (map.getSource(PENDING_SOURCE)) return;
  map.addSource(PENDING_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'faro-pending-line',
    type: 'line',
    source: PENDING_SOURCE,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [1.2, 1.4], 'line-opacity': 0.9 },
  });
}

export default function LiveMap({
  theme,
  drivers = NO_DRIVERS,
  orders = NO_ORDERS,
  stale = false,
  selectedOrderId = null,
  onSelectOrder,
  padding = DEFAULT_PADDING,
  interactive = true,
  labels,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const paddingRef = useRef(padding);
  useEffect(() => {
    paddingRef.current = padding;
  }, [padding]);
  const mapRef = useRef<MlMap | null>(null);
  const lib = useRef<typeof import('maplibre-gl') | null>(null);
  const driverMarkers = useRef(new Map<number, { marker: Marker; el: HTMLDivElement }>());
  const orderMarkers = useRef(new Map<number, { marker: Marker; el: HTMLDivElement }>());
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const onSelect = useRef(onSelectOrder);
  useEffect(() => {
    onSelect.current = onSelectOrder;
  }, [onSelectOrder]);
  const initialTheme = useRef(theme);
  const legs = useRef(pendingLegs(drivers, orders));

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;
    const dMarkers = driverMarkers.current;
    const oMarkers = orderMarkers.current;
    void import('maplibre-gl').then((maplibre) => {
      if (cancelled || !container.current) return;
      lib.current = maplibre;
      // MapLibre looks for its worker next to its own module, which a bundler moves: point it at the emitted file.
      maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
      map = new maplibre.Map({
        container: container.current,
        style: MAP_STYLES[initialTheme.current],
        center: MAP_CENTER,
        zoom: MAP_ZOOM,
        interactive,
        attributionControl: { compact: false },
        fadeDuration: 0,
      });
      map.on('style.load', () => {
        if (!map) return;
        addPendingLayer(map);
        (map.getSource(PENDING_SOURCE) as GeoJSONSource | undefined)?.setData(legs.current);
        setReady(true);
      });
      mapRef.current = map;
    });
    return () => {
      cancelled = true;
      dMarkers.forEach(({ marker }) => marker.remove());
      oMarkers.forEach(({ marker }) => marker.remove());
      dMarkers.clear();
      oMarkers.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, [interactive]);

  // Theme → style. HTML markers survive setStyle; the line layer is re-added on style.load.
  const appliedTheme = useRef(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || appliedTheme.current === theme) return;
    appliedTheme.current = theme;
    map.setStyle(MAP_STYLES[theme]);
  }, [theme, ready]);

  // Markers and lines follow the state.
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = lib.current;
    if (!map || !maplibre || !ready) return;

    const selected = selectedOrderId ? orders[selectedOrderId] : undefined;
    const seenDrivers = new Set<number>();
    for (const d of Object.values(drivers)) {
      if (!d.position || !d.onShift) continue;
      seenDrivers.add(d.id);
      const look = driverLook(d, orders);
      let entry = driverMarkers.current.get(d.id);
      if (!entry) {
        const el = document.createElement('div');
        el.setAttribute('role', 'img');
        const marker = new maplibre.Marker({ element: el, anchor: 'center' }).setLngLat([d.position.lng, d.position.lat]).addTo(map);
        entry = { marker, el };
        driverMarkers.current.set(d.id, entry);
      }
      const { el, marker } = entry;
      const isSel = selected?.driverId === d.id;
      el.className = `marker-driver${look === 'offline' ? ' is-offline' : ''}${stale ? ' is-stale' : ''}${isSel ? ' is-selected' : ''}`;
      el.style.setProperty('--c', LOOK_COLORS[look]);
      el.style.zIndex = isSel ? '3' : '2';
      const heading = d.position.heading;
      const showHeading = heading !== null && look !== 'offline' && look !== 'free';
      el.innerHTML = `${showHeading ? `<span class="heading" style="transform:rotate(${Math.round(heading)}deg)"></span>` : ''}${initials(d.name)}`;
      el.setAttribute('aria-label', labels?.driver(d.name) ?? d.name);
      marker.setLngLat([d.position.lng, d.position.lat]);
    }
    for (const [id, { marker }] of driverMarkers.current) {
      if (!seenDrivers.has(id)) {
        marker.remove();
        driverMarkers.current.delete(id);
      }
    }

    const seenOrders = new Set<number>();
    for (const o of Object.values(orders)) {
      if (isFinal(o)) continue;
      seenOrders.add(o.id);
      let entry = orderMarkers.current.get(o.id);
      if (!entry) {
        const el = document.createElement('div');
        el.setAttribute('role', 'button');
        el.tabIndex = 0;
        const id = o.id;
        el.addEventListener('click', () => onSelect.current?.(id));
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') onSelect.current?.(id);
        });
        const marker = new maplibre.Marker({ element: el, anchor: 'bottom' }).setLngLat([o.address.lng, o.address.lat]).addTo(map);
        entry = { marker, el };
        orderMarkers.current.set(o.id, entry);
      }
      const isNew = o.status === 'created';
      entry.el.innerHTML = `<div class="marker-dest${isNew ? ' is-new' : ''}${selectedOrderId === o.id ? ' is-selected' : ''}">${isNew ? markerSvg.plus : markerSvg.home}</div>`;
      entry.el.setAttribute('aria-label', labels?.order(o.code) ?? o.code);
      entry.marker.setLngLat([o.address.lng, o.address.lat]);
    }
    for (const [id, { marker }] of orderMarkers.current) {
      if (!seenOrders.has(id)) {
        marker.remove();
        orderMarkers.current.delete(id);
      }
    }

    legs.current = pendingLegs(drivers, orders);
    (map.getSource(PENDING_SOURCE) as GeoJSONSource | undefined)?.setData(legs.current);

    // First data: frame every marker once; afterwards the dispatcher owns the camera.
    if (!fitted.current && (seenDrivers.size > 0 || seenOrders.size > 0)) {
      const bounds = new maplibre.LngLatBounds();
      for (const d of Object.values(drivers)) if (d.position && d.onShift) bounds.extend([d.position.lng, d.position.lat]);
      for (const o of Object.values(orders)) if (!isFinal(o)) bounds.extend([o.address.lng, o.address.lat]);
      map.fitBounds(bounds, { padding, maxZoom: 15, duration: 0 });
      fitted.current = true;
    }
  }, [drivers, orders, stale, selectedOrderId, ready, padding, labels]);

  // Selected order: bring it into view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !selectedOrderId) return;
    const o = orders[selectedOrderId];
    if (o) map.easeTo({ center: [o.address.lng, o.address.lat], padding: paddingRef.current, duration: 500 });
    // Only when the selection changes: live updates of the order must not move the camera.
  }, [selectedOrderId, ready]);

  // Inline position: maplibre-gl.css (unlayered) sets `.maplibregl-map { position: relative }`, which beats Tailwind's layer.
  return <div ref={container} style={{ position: 'absolute', inset: 0 }} />;
}
