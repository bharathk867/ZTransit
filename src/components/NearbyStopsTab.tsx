import { useState } from 'react';
import { LocateFixed, Loader2, MapPin, ChevronRight, AlertCircle } from 'lucide-react';
import { PlaceAutocomplete } from './PlaceAutocomplete';
import type { BusStop, PlaceSuggestion } from '../types/transit';

interface NearbyStopsTabProps {
  center: [number, number];
  centerLabel: string;
  radius: number;
  stops: BusStop[];
  selectedStop: BusStop | null;
  loading: boolean;
  error: string | null;
  notice?: string;
  onSearchPlace: (place: PlaceSuggestion) => void;
  onUseMyLocation: (lat: number, lon: number) => void;
  onChangeRadius: (radius: number) => void;
  onSelectStop: (stop: BusStop) => void;
}

const RADIUS_OPTIONS = [300, 500, 800, 1200, 2000];

export function NearbyStopsTab({
  center,
  centerLabel,
  radius,
  stops,
  selectedStop,
  loading,
  error,
  notice,
  onSearchPlace,
  onUseMyLocation,
  onChangeRadius,
  onSelectStop,
}: NearbyStopsTabProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const handleLocate = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onUseMyLocation(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Search a Chennai neighborhood above instead.'
            : 'Unable to determine your current location.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <PlaceAutocomplete
          label="Search location in Chennai"
          placeholder="e.g. Chennai Central, Adyar, T. Nagar, Velachery"
          valueText={centerLabel}
          onSelect={onSearchPlace}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleLocate}
            disabled={locating}
            className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {locating ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
            ) : (
              <LocateFixed className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            )}
            Use my location
          </button>

          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
            role="group"
            aria-label="Search radius"
          >
            {RADIUS_OPTIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeRadius(r)}
                className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors tabular-nums cursor-pointer whitespace-nowrap shrink-0 ${
                  radius === r
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {r >= 1000 ? `${r / 1000}km` : `${r}m`}
              </button>
            ))}
          </div>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Center: {center[0].toFixed(4)}, {center[1].toFixed(4)} · Radius: {radius}m
        </div>

        {geoError && (
          <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{geoError}</span>
          </div>
        )}

        {notice && (
          <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
            {notice}
          </div>
        )}
      </div>

      {loading && (
        <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
          Loading bus stops within {radius}m...
        </div>
      )}

      {!loading && error && (
        <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && stops.length === 0 && (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl px-4">
          No bus stops found within {radius}m of this point. Try increasing the radius to 1.2km or 2km.
        </div>
      )}

      {!loading && stops.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>{stops.length} bus stops found</span>
            <span>Tap a stop for departures</span>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {stops.map((stop) => {
              const isSelected = selectedStop?.id === stop.id;
              return (
                <li key={stop.id}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(stop)}
                    className={`w-full min-h-[56px] px-3.5 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MapPin
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          isSelected
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {stop.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5 tabular-nums">
                          {stop.distanceMeters !== undefined && (
                            <span>{stop.distanceMeters} m away</span>
                          )}
                          {stop.tamilName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{stop.tamilName}</span>
                            </>
                          )}
                          {stop.routesServed && stop.routesServed.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px]">
                                {stop.routesServed.slice(0, 4).join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
