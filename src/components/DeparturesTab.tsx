import { Loader2, Radio, Clock, BusFront, ArrowRight } from 'lucide-react';
import type { BusRoute, BusStop, DepartureItem } from '../types/transit';

interface DeparturesTabProps {
  selectedStop: BusStop | null;
  departures: DepartureItem[];
  routesAtStop: BusRoute[];
  loading: boolean;
  error: string | null;
  notice?: string;
  onGoToNearby: () => void;
  onSelectRoute: (route: BusRoute) => void;
}

function formatIsoTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function DeparturesTab({
  selectedStop,
  departures,
  routesAtStop,
  loading,
  error,
  notice,
  onGoToNearby,
  onSelectRoute,
}: DeparturesTabProps) {
  if (!selectedStop) {
    return (
      <div className="space-y-4">
        <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3">
          <Clock className="w-6 h-6 text-slate-400 mx-auto" />
          <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No bus stop selected
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Select any bus stop from Nearby Stops, Routes, or directly on the map to inspect upcoming departures and live tracking status.
          </p>
          <button
            type="button"
            onClick={onGoToNearby}
            className="min-h-[44px] px-4 py-2 text-xs font-medium rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-colors cursor-pointer"
          >
            Browse Nearby Stops
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1">
        <div className="text-xs font-medium text-blue-700 dark:text-blue-400">Selected Stop</div>
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {selectedStop.name}
        </h3>
        {selectedStop.tamilName && (
          <div className="text-xs text-slate-600 dark:text-slate-300">{selectedStop.tamilName}</div>
        )}
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-0.5">
          {selectedStop.lat.toFixed(5)}, {selectedStop.lon.toFixed(5)}
        </div>
      </div>

      {loading && (
        <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
          Fetching departures and route data...
        </div>
      )}

      {!loading && error && (
        <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && notice && (
        <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
          {notice}
        </div>
      )}

      {!loading && departures.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
            Upcoming departures ({departures.length})
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {departures.map((dep) => (
              <li key={dep.id} className="px-3.5 py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400 shrink-0">
                      {dep.routeShortName}
                    </span>
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {dep.headsign}
                    </span>
                  </div>
                  <div className="text-right shrink-0 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatIsoTime(dep.estimatedTime || dep.scheduledTime)}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  {dep.isLive ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                      <Radio className="w-3.5 h-3.5" />
                      LIVE
                      {dep.delaySeconds !== null && (
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          · {dep.delaySeconds > 0 ? `+${Math.round(dep.delaySeconds / 60)}m` : 'On time'}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      Live tracking not available for this route
                    </span>
                  )}

                  {dep.scheduledTime && (
                    <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                      Sched {formatIsoTime(dep.scheduledTime)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!loading && departures.length === 0 && routesAtStop.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300 px-1">
            Verified MTC bus routes serving this stop ({routesAtStop.length})
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {routesAtStop.map((route) => (
              <li key={route.id}>
                <button
                  type="button"
                  onClick={() => onSelectRoute(route)}
                  className="w-full min-h-[52px] px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <BusFront className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400 shrink-0">
                      {route.shortName}
                    </span>
                    <span className="text-sm text-slate-800 dark:text-slate-200 truncate">
                      {route.longName}
                    </span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!loading && !error && departures.length === 0 && routesAtStop.length === 0 && (
        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          No upcoming Transitland departures or mapped OpenStreetMap route relations are linked directly to this stop node. Live tracking not available for this route.
        </div>
      )}
    </div>
  );
}
