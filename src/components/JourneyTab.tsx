import { useState } from 'react';
import { ArrowUpDown, Loader2, LocateFixed, Navigation, Footprints, Clock, BusFront } from 'lucide-react';
import { PlaceAutocomplete } from './PlaceAutocomplete';
import type { BusStop, JourneyOption, PlaceSuggestion } from '../types/transit';

interface JourneyPoint {
  lat: number;
  lon: number;
  label: string;
}

interface JourneyTabProps {
  fromPoint: JourneyPoint | null;
  toPoint: JourneyPoint | null;
  options: JourneyOption[];
  fromStops: BusStop[];
  toStops: BusStop[];
  activeJourney: JourneyOption | null;
  hasSearched: boolean;
  loading: boolean;
  error: string | null;
  notice?: string;
  onChangeFrom: (pt: JourneyPoint | null) => void;
  onChangeTo: (pt: JourneyPoint | null) => void;
  onPlanJourney: (from: JourneyPoint, to: JourneyPoint) => void;
  onSelectJourney: (opt: JourneyOption) => void;
}

export function JourneyTab({
  fromPoint,
  toPoint,
  options,
  fromStops,
  toStops,
  activeJourney,
  hasSearched,
  loading,
  error,
  notice,
  onChangeFrom,
  onChangeTo,
  onPlanJourney,
  onSelectJourney,
}: JourneyTabProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const handleUseMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChangeFrom({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          label: 'My Current Location',
        });
      },
      () => {
        setLocating(false);
        setGeoError('Unable to read current location. Please type an origin place.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSwap = () => {
    const prevFrom = fromPoint;
    const prevTo = toPoint;
    onChangeFrom(prevTo);
    onChangeTo(prevFrom);
  };

  const handleSubmit = () => {
    if (fromPoint && toPoint) {
      onPlanJourney(fromPoint, toPoint);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <PlaceAutocomplete
          label="From (Origin)"
          placeholder="e.g. Ripon Building, Chennai Central, CMBT"
          valueText={fromPoint?.label || ''}
          onSelect={(place: PlaceSuggestion) => {
            onChangeFrom({ lat: place.lat, lon: place.lon, label: place.name });
          }}
          onClear={() => onChangeFrom(null)}
        />

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locating}
            className="min-h-[38px] px-2.5 py-1 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
          >
            {locating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LocateFixed className="w-3.5 h-3.5" />
            )}
            Use my location as origin
          </button>

          <button
            type="button"
            onClick={handleSwap}
            disabled={!fromPoint && !toPoint}
            aria-label="Swap origin and destination"
            className="min-h-[38px] px-2.5 py-1 inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            Swap
          </button>
        </div>

        <PlaceAutocomplete
          label="To (Destination)"
          placeholder="e.g. Broadway, Besant Nagar, Perambur, Guindy"
          valueText={toPoint?.label || ''}
          onSelect={(place: PlaceSuggestion) => {
            onChangeTo({ lat: place.lat, lon: place.lon, label: place.name });
          }}
          onClear={() => onChangeTo(null)}
        />

        {geoError && (
          <div className="text-xs text-amber-700 dark:text-amber-300">{geoError}</div>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!fromPoint || !toPoint || loading}
          className="w-full min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-2 text-sm font-medium rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Calculating direct buses...
            </>
          ) : (
            <>
              <Navigation className="w-4 h-4" />
              Plan Direct Bus Journey
            </>
          )}
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
          {notice}
        </div>
      )}

      {!loading && error && (
        <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && options.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400 px-1 tabular-nums">
            {options.length} direct bus {options.length === 1 ? 'option' : 'options'} found (stops within 500m)
          </div>

          <ul className="space-y-2.5">
            {options.map((opt) => {
              const isSelected = activeJourney?.id === opt.id;
              return (
                <li key={opt.id}>
                  <button
                    type="button"
                    onClick={() => onSelectJourney(opt)}
                    className={`w-full p-3.5 text-left rounded-xl border transition-colors cursor-pointer space-y-2.5 ${
                      isSelected
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <BusFront className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                        <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400 shrink-0">
                          {opt.routeShortName}
                        </span>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {opt.routeLongName}
                        </span>
                      </div>
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                        ~{opt.estimatedDurationMinutes} min
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      <div>
                        Board at <span className="font-medium">{opt.fromStop.name}</span> → Alight at{' '}
                        <span className="font-medium">{opt.toStop.name}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Footprints className="w-3.5 h-3.5" />
                          {opt.walkingDistanceMeters} m walk ({opt.walkingMinutes} min)
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{opt.stopCount} stops</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {opt.departureTimeLabel}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!loading && !error && hasSearched && options.length === 0 && (
        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1.5 leading-relaxed">
          <div className="font-medium text-slate-800 dark:text-slate-200">
            No single direct bus route matched between these 500m stop zones.
          </div>
          <div className="tabular-nums">
            Found {fromStops.length} stops within 500m of origin and {toStops.length} stops within 500m of destination. A transfer may be required, or not all MTC route stop members are mapped on OpenStreetMap for this pair yet.
          </div>
        </div>
      )}
    </div>
  );
}
