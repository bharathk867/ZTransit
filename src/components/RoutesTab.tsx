import { FormEvent, useState } from 'react';
import { Search, Loader2, Route as RouteIcon, ArrowLeft, MapPin } from 'lucide-react';
import type { BusRoute, BusStop } from '../types/transit';

interface RoutesTabProps {
  routes: BusRoute[];
  activeRoute: BusRoute | null;
  loading: boolean;
  detailLoading: boolean;
  error: string | null;
  notice?: string;
  onSearchRoutes: (query: string) => void;
  onSelectRoute: (route: BusRoute) => void;
  onClearActiveRoute: () => void;
  onSelectStop: (stop: BusStop) => void;
}

export function RoutesTab({
  routes,
  activeRoute,
  loading,
  detailLoading,
  error,
  notice,
  onSearchRoutes,
  onSelectRoute,
  onClearActiveRoute,
  onSelectStop,
}: RoutesTabProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearchRoutes(query);
  };

  if (activeRoute) {
    const routeStops = activeRoute.stops || [];
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onClearActiveRoute}
          className="min-h-[44px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to route results
        </button>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-base font-bold text-blue-700 dark:text-blue-400">
              {activeRoute.shortName}
            </span>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {activeRoute.longName}
            </h3>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5 tabular-nums">
            {activeRoute.operator && <span>{activeRoute.operator}</span>}
            {activeRoute.operator && routeStops.length > 0 && <span aria-hidden="true">·</span>}
            {routeStops.length > 0 && <span>{routeStops.length} mapped stops</span>}
          </div>
        </div>

        {detailLoading && (
          <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
            Loading route geometry and stops...
          </div>
        )}

        {!detailLoading && routeStops.length === 0 && (
          <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            This route relation has way geometry mapped on OpenStreetMap without individual stop node members.
          </div>
        )}

        {!detailLoading && routeStops.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
              Ordered route stops (tap any stop for departures)
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
              {routeStops.map((stop, idx) => (
                <li key={`${stop.id}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(stop)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-left flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                  >
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 w-5 text-right tabular-nums shrink-0">
                      {idx + 1}
                    </span>
                    <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {stop.name}
                      </div>
                      {stop.tamilName && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {stop.tamilName}
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <label
          htmlFor="route-search-input"
          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          Search bus route by number or corridor name
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="route-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. 29C, 15B, 21G, CMBT, Broadway"
              className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] px-4 py-2 text-xs font-medium rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            Search
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onSearchRoutes('');
            }}
            className="min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Browse Chennai MTC routes
          </button>
        </div>
      </form>

      {notice && (
        <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-300 leading-relaxed">
          {notice}
        </div>
      )}

      {loading && (
        <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
          Searching Chennai bus routes...
        </div>
      )}

      {!loading && error && (
        <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && routes.length === 0 && (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl px-4">
          Search a route number (such as 29C or 15B) or tap Browse Chennai MTC routes above.
        </div>
      )}

      {!loading && routes.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
            {routes.length} routes found · Select a route to view stops on map
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {routes.map((route) => (
              <li key={route.id}>
                <button
                  type="button"
                  onClick={() => onSelectRoute(route)}
                  className="w-full min-h-[56px] px-3.5 py-3 text-left flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 pt-0.5 min-w-[44px] shrink-0">
                    {route.shortName}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {route.longName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <RouteIcon className="w-3 h-3 shrink-0" />
                      <span>{route.operator || route.network || 'Chennai Bus Service'}</span>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
