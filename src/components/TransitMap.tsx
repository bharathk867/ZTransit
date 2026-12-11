import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { BusRoute, BusStop, DepartureItem, JourneyOption } from '../types/transit';

interface TransitMapProps {
  center: [number, number];
  radiusMeters?: number;
  showRadius?: boolean;
  stops: BusStop[];
  selectedStop: BusStop | null;
  activeRoute: BusRoute | null;
  activeJourney: JourneyOption | null;
  fromPoint?: { lat: number; lon: number; label: string } | null;
  toPoint?: { lat: number; lon: number; label: string } | null;
  liveDepartures?: DepartureItem[];
  onSelectStop: (stop: BusStop) => void;
}

export function TransitMap({
  center,
  radiusMeters = 600,
  showRadius = false,
  stops,
  selectedStop,
  activeRoute,
  activeJourney,
  fromPoint,
  toPoint,
  liveDepartures = [],
  onSelectStop,
}: TransitMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectStopRef = useRef(onSelectStop);
  onSelectStopRef.current = onSelectStop;

  // Initialize Leaflet + OpenStreetMap tile layer once
  useEffect(() => {
    const containerEl = mapContainerRef.current;
    if (!containerEl || mapInstanceRef.current) return;

    const map = L.map(containerEl, {
      center,
      zoom: 14,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    L.control.scale({ imperial: false, metric: true }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    const rafId = requestAnimationFrame(() => {
      map.invalidateSize();
    });

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerEl);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-center when center or selected stop changes without active route/journey bounds
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (selectedStop && !activeRoute && !activeJourney && !fromPoint && !toPoint) {
      map.setView([selectedStop.lat, selectedStop.lon], Math.max(map.getZoom(), 15), {
        animate: true,
      });
      return;
    }
    if (!activeRoute && !activeJourney && !fromPoint && !toPoint) {
      map.setView(center, Math.max(map.getZoom(), 14), { animate: true });
    }
  }, [center, selectedStop, activeRoute, activeJourney, fromPoint, toPoint]);

  // Render markers, circles, and polylines
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. Search center / user location pin & optional radius
    if (showRadius) {
      L.circle(center, {
        radius: radiusMeters,
        color: '#1d4ed8',
        weight: 1.5,
        opacity: 0.55,
        fillColor: '#3b82f6',
        fillOpacity: 0.08,
      }).addTo(group);

      L.circleMarker(center, {
        radius: 7,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#1d4ed8',
        fillOpacity: 1,
      })
        .bindTooltip('Search Center', { direction: 'top', offset: [0, -6] })
        .addTo(group);
    }

    // 2. Active Route Polyline & Stops
    if (activeRoute) {
      if (activeRoute.geometry && activeRoute.geometry.length >= 2) {
        const line = L.polyline(activeRoute.geometry, {
          color: activeRoute.color || '#1d4ed8',
          weight: 5,
          opacity: 0.85,
        }).addTo(group);
        map.fitBounds(line.getBounds(), { padding: [36, 36], maxZoom: 15 });
      } else if (activeRoute.stops && activeRoute.stops.length >= 2) {
        const coords = activeRoute.stops.map((s): [number, number] => [s.lat, s.lon]);
        const line = L.polyline(coords, {
          color: activeRoute.color || '#1d4ed8',
          weight: 4,
          dashArray: '6 6',
          opacity: 0.85,
        }).addTo(group);
        map.fitBounds(line.getBounds(), { padding: [36, 36], maxZoom: 15 });
      }
    }

    // 3. Active Journey Polyline & Origin/Destination points
    if (fromPoint) {
      L.circleMarker([fromPoint.lat, fromPoint.lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#16a34a',
        fillOpacity: 1,
      })
        .bindTooltip(`From: ${fromPoint.label}`, { permanent: false, direction: 'top' })
        .addTo(group);
    }

    if (toPoint) {
      L.circleMarker([toPoint.lat, toPoint.lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#dc2626',
        fillOpacity: 1,
      })
        .bindTooltip(`To: ${toPoint.label}`, { permanent: false, direction: 'top' })
        .addTo(group);
    }

    if (activeJourney) {
      const coords: [number, number][] =
        activeJourney.geometry && activeJourney.geometry.length >= 2
          ? activeJourney.geometry
          : activeJourney.intermediateStops.map((s) => [s.lat, s.lon]);
      if (coords.length >= 2) {
        const line = L.polyline(coords, {
          color: '#1d4ed8',
          weight: 5,
          opacity: 0.9,
        }).addTo(group);
        map.fitBounds(line.getBounds(), { padding: [42, 42], maxZoom: 15 });
      }
    } else if (fromPoint && toPoint) {
      const bounds = L.latLngBounds([fromPoint.lat, fromPoint.lon], [toPoint.lat, toPoint.lon]);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }

    // 4. Stop Markers (always ensure selectedStop stays visible)
    const baseStops =
      activeJourney?.intermediateStops?.length
        ? activeJourney.intermediateStops
        : activeRoute?.stops?.length
        ? activeRoute.stops
        : stops;

    const stopsToRender =
      selectedStop && !baseStops.some((s) => s.id === selectedStop.id)
        ? [...baseStops, selectedStop]
        : baseStops;

    for (const stop of stopsToRender) {
      const isSelected = selectedStop?.id === stop.id;
      const marker = L.circleMarker([stop.lat, stop.lon], {
        radius: isSelected ? 9 : 6,
        color: isSelected ? '#ffffff' : '#0f172a',
        weight: isSelected ? 3 : 1.5,
        fillColor: isSelected ? '#d97706' : '#ffffff',
        fillOpacity: 1,
      }).addTo(group);

      const distText =
        stop.distanceMeters !== undefined ? `${stop.distanceMeters} m away` : '';
      const routesText =
        stop.routesServed && stop.routesServed.length > 0
          ? `Routes: ${stop.routesServed.slice(0, 6).join(', ')}`
          : '';

      const container = document.createElement('div');
      container.className = 'text-xs space-y-1 min-w-[160px]';

      const titleEl = document.createElement('div');
      titleEl.className = 'font-semibold text-slate-900';
      titleEl.textContent = stop.name;
      container.appendChild(titleEl);

      if (stop.tamilName) {
        const taEl = document.createElement('div');
        taEl.className = 'text-[11px] text-slate-600';
        taEl.textContent = stop.tamilName;
        container.appendChild(taEl);
      }

      if (distText || routesText) {
        const metaEl = document.createElement('div');
        metaEl.className = 'text-[11px] text-slate-500';
        metaEl.textContent = [distText, routesText].filter(Boolean).join(' · ');
        container.appendChild(metaEl);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'mt-1.5 px-2.5 py-1 text-[11px] font-medium bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer';
      btn.textContent = 'View Departures & Routes';
      btn.addEventListener('click', () => {
        onSelectStopRef.current(stop);
      });
      container.appendChild(btn);

      marker.bindPopup(container);
      marker.on('click', () => {
        onSelectStopRef.current(stop);
      });
    }

    // 5. Live Bus Vehicle Positions (rendered ONLY when real-time coordinates exist)
    for (const dep of liveDepartures) {
      if (dep.isLive && typeof dep.vehicleLat === 'number' && typeof dep.vehicleLon === 'number') {
        L.circleMarker([dep.vehicleLat, dep.vehicleLon], {
          radius: 8,
          color: '#ffffff',
          weight: 2,
          fillColor: '#16a34a',
          fillOpacity: 1,
        })
          .bindTooltip(`LIVE Bus ${dep.routeShortName} (${dep.headsign})`, {
            direction: 'top',
          })
          .addTo(group);
      }
    }
  }, [
    center,
    radiusMeters,
    showRadius,
    stops,
    selectedStop,
    activeRoute,
    activeJourney,
    fromPoint,
    toPoint,
    liveDepartures,
  ]);

  return (
    <div className="relative w-full h-full min-h-[320px] bg-slate-100 dark:bg-slate-900">
      <div ref={mapContainerRef} className="w-full h-full" />
    </div>
  );
}
