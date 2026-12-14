'use client';
// One order on a MapLibre map (OpenFreeMap tiles): destination, the driver, the travelled route (solid) and the pending
// leg (dashed). Also the point picker of the new order form (`onPick`), with the candidate drivers around it.
// Browser only: import it with next/dynamic and ssr: false.
import type { LatLng } from '@faro/contracts';
import type { GeoJSONSource, Map as MlMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { markerSvg } from '@/components/Icon';
import { MAP_CENTER, MAP_STYLES, MAP_ZOOM } from '@/lib/config';
import type { Theme } from '@/lib/theme';
import type { Coord } from './route';

export interface MapDriver extends LatLng {
  heading: number | null;
  initials: string;
  color: string;
  label: string;
  /** Gray and dashed: no signal, or the page is reconnecting. */
  dim?: boolean;
}

export interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Props {
  theme: Theme;
  destination: LatLng | null;
  /** Green «+» marker (an order not created yet) instead of the house. */
  destinationNew?: boolean;
  destinationLabel?: string;
  driver?: MapDriver | null;
  /** Small bubble above the driver, e.g. «14:35 aprox.». */
  bubble?: string | null;
  /** Other drivers (candidates of a new order). */
  others?: (MapDriver & { id: number })[];
  done?: Coord[];
  pending?: Coord[];
  onPick?: (p: LatLng) => void;
  /** The camera frames everything again whenever this value changes. */
  fitKey?: string | number;
  padding?: MapPadding;
  ariaLabel: string;
}

const DONE = 'faro-route-done';
const PENDING = 'faro-route-pending';
const NO_COORDS: Coord[] = [];
const NO_OTHERS: (MapDriver & { id: number })[] = [];
const DEFAULT_PADDING: MapPadding = { top: 60, bottom: 60, left: 60, right: 60 };

const line = (coords: Coord[]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates: coords.length >= 2 ? coords : [] },
});

function addLayers(map: MlMap, theme: Theme) {
  if (!map.getSource(DONE)) {
    map.addSource(DONE, { type: 'geojson', data: line([]) });
    map.addLayer({
      id: `${DONE}-line`,
      type: 'line',
      source: DONE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': theme === 'dark' ? '#E7EFEC' : '#1B2723', 'line-width': 5, 'line-opacity': 0.85 },
    });
  }
  if (!map.getSource(PENDING)) {
    map.addSource(PENDING, { type: 'geojson', data: line([]) });
    map.addLayer({
      id: `${PENDING}-line`,
      type: 'line',
      source: PENDING,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': '#0FA46C', 'line-width': 4.5, 'line-dasharray': [1.2, 1.4] },
    });
  }
}

function driverHtml(d: MapDriver, withHeading: boolean): string {
  const heading = withHeading && d.heading !== null ? `<span class="heading" style="transform:rotate(${Math.round(d.heading)}deg)"></span>` : '';
  return `${heading}${d.initials}`;
}

export default function OrderMap({
  theme,
  destination,
  destinationNew = false,
  destinationLabel,
  driver = null,
  bubble = null,
  others = NO_OTHERS,
  done = NO_COORDS,
  pending = NO_COORDS,
  onPick,
  fitKey,
  padding = DEFAULT_PADDING,
  ariaLabel,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const lib = useRef<typeof import('maplibre-gl') | null>(null);
  const [ready, setReady] = useState(false);
  const initialTheme = useRef(theme);
  const themeRef = useRef(theme);
  const lines = useRef({ done, pending });
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);
  const dest = useRef<Marker | null>(null);
  const drv = useRef<{ marker: Marker; el: HTMLDivElement } | null>(null);
  const bub = useRef<{ marker: Marker; el: HTMLDivElement } | null>(null);
  const otherMarkers = useRef(new Map<number, { marker: Marker; el: HTMLDivElement }>());
  const picking = !!onPick;

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;
    const others = otherMarkers.current;
    void import('maplibre-gl').then((maplibre) => {
      if (cancelled || !container.current) return;
      lib.current = maplibre;
      maplibre.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
      map = new maplibre.Map({
        container: container.current,
        style: MAP_STYLES[initialTheme.current],
        center: MAP_CENTER,
        zoom: MAP_ZOOM,
        attributionControl: { compact: false },
        fadeDuration: 0,
      });
      map.on('style.load', () => {
        if (!map) return;
        addLayers(map, themeRef.current);
        (map.getSource(DONE) as GeoJSONSource | undefined)?.setData(line(lines.current.done));
        (map.getSource(PENDING) as GeoJSONSource | undefined)?.setData(line(lines.current.pending));
        setReady(true);
      });
      map.on('click', (e) => pick.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
      mapRef.current = map;
    });
    return () => {
      cancelled = true;
      dest.current?.remove();
      drv.current?.marker.remove();
      bub.current?.marker.remove();
      others.forEach(({ marker }) => marker.remove());
      others.clear();
      dest.current = null;
      drv.current = null;
      bub.current = null;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = picking ? 'crosshair' : '';
  }, [picking, ready]);

  // Theme → style; the line layers come back on style.load with the theme's color.
  const appliedTheme = useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
    const map = mapRef.current;
    if (!map || !ready || appliedTheme.current === theme) return;
    appliedTheme.current = theme;
    map.setStyle(MAP_STYLES[theme]);
  }, [theme, ready]);

  // Lines.
  useEffect(() => {
    lines.current = { done, pending };
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(DONE) as GeoJSONSource | undefined)?.setData(line(done));
    (map.getSource(PENDING) as GeoJSONSource | undefined)?.setData(line(pending));
  }, [done, pending, ready]);

  // Markers.
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = lib.current;
    if (!map || !maplibre || !ready) return;

    if (destination) {
      if (!dest.current) {
        const el = document.createElement('div');
        el.setAttribute('role', 'img');
        dest.current = new maplibre.Marker({ element: el, anchor: 'bottom' }).setLngLat([destination.lng, destination.lat]).addTo(map);
      }
      const el = dest.current.getElement();
      el.innerHTML = `<div class="marker-dest${destinationNew ? ' is-new' : ''}" style="cursor:default">${destinationNew ? markerSvg.plus : markerSvg.home}</div>`;
      el.setAttribute('aria-label', destinationLabel ?? '');
      dest.current.setLngLat([destination.lng, destination.lat]);
    } else if (dest.current) {
      dest.current.remove();
      dest.current = null;
    }

    if (driver) {
      if (!drv.current) {
        const el = document.createElement('div');
        el.setAttribute('role', 'img');
        const marker = new maplibre.Marker({ element: el, anchor: 'center' }).setLngLat([driver.lng, driver.lat]).addTo(map);
        drv.current = { marker, el };
      }
      const { el, marker } = drv.current;
      el.className = `marker-driver is-selected${driver.dim ? ' is-stale' : ''}`;
      el.style.setProperty('--c', driver.color);
      el.style.cursor = 'default';
      el.style.zIndex = '3';
      el.innerHTML = driverHtml(driver, !driver.dim);
      el.setAttribute('aria-label', driver.label);
      marker.setLngLat([driver.lng, driver.lat]);
    } else if (drv.current) {
      drv.current.marker.remove();
      drv.current = null;
    }

    if (driver && bubble) {
      if (!bub.current) {
        const el = document.createElement('div');
        el.setAttribute('aria-hidden', 'true');
        const marker = new maplibre.Marker({ element: el, anchor: 'bottom', offset: [0, -30] }).setLngLat([driver.lng, driver.lat]).addTo(map);
        bub.current = { marker, el };
      }
      bub.current.el.innerHTML = `<div class="marker-bubble">${bubble}</div>`;
      bub.current.el.style.zIndex = '4';
      bub.current.marker.setLngLat([driver.lng, driver.lat]);
    } else if (bub.current) {
      bub.current.marker.remove();
      bub.current = null;
    }

    const seen = new Set<number>();
    for (const o of others) {
      seen.add(o.id);
      let entry = otherMarkers.current.get(o.id);
      if (!entry) {
        const el = document.createElement('div');
        el.setAttribute('role', 'img');
        const marker = new maplibre.Marker({ element: el, anchor: 'center' }).setLngLat([o.lng, o.lat]).addTo(map);
        entry = { marker, el };
        otherMarkers.current.set(o.id, entry);
      }
      entry.el.className = `marker-driver${o.dim ? ' is-offline' : ''}`;
      entry.el.style.setProperty('--c', o.color);
      entry.el.style.cursor = 'default';
      entry.el.style.opacity = o.dim ? '0.7' : '1';
      entry.el.innerHTML = o.initials;
      entry.el.setAttribute('aria-label', o.label);
      entry.marker.setLngLat([o.lng, o.lat]);
    }
    for (const [id, { marker }] of otherMarkers.current) {
      if (!seen.has(id)) {
        marker.remove();
        otherMarkers.current.delete(id);
      }
    }
  }, [destination, destinationNew, destinationLabel, driver, bubble, others, ready]);

  // Framing: on the first data and whenever fitKey changes; live movement never moves the camera.
  const framed = useRef<string | number | undefined | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = lib.current;
    if (!map || !maplibre || !ready || framed.current === (fitKey ?? 'once')) return;
    const pts: Coord[] = [...done];
    if (destination) pts.push([destination.lng, destination.lat]);
    if (driver) pts.push([driver.lng, driver.lat]);
    for (const o of others) pts.push([o.lng, o.lat]);
    if (pts.length === 0) return;
    framed.current = fitKey ?? 'once';
    if (pts.length === 1) {
      map.jumpTo({ center: pts[0], zoom: 15 });
      return;
    }
    const bounds = new maplibre.LngLatBounds(pts[0], pts[0]);
    for (const p of pts) bounds.extend(p);
    map.fitBounds(bounds, { padding, maxZoom: 16, duration: 0 });
  }, [fitKey, ready, done, destination, driver, others, padding]);

  // The driver leaving the visible area (inside the padding) brings the camera back to driver and destination;
  // while it stays in view the camera does not move, so panning and zooming are not undone on every position.
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = lib.current;
    if (!map || !maplibre || !ready || !driver || framed.current === null) return;
    const pt = map.project([driver.lng, driver.lat]);
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const inside = pt.x >= padding.left && pt.x <= w - padding.right && pt.y >= padding.top && pt.y <= h - padding.bottom;
    if (inside) return;
    const bounds = new maplibre.LngLatBounds([driver.lng, driver.lat], [driver.lng, driver.lat]);
    if (destination) bounds.extend([destination.lng, destination.lat]);
    map.fitBounds(bounds, { padding, maxZoom: 16, duration: 500 });
  }, [driver, destination, padding, ready]);

  return (
    <div
      ref={container}
      role="region"
      aria-label={ariaLabel}
      style={{ position: 'absolute', inset: 0 }}
    />
  );
}
