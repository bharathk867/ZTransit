import { useCallback, useEffect, useState } from 'react';
import { Sun, Moon, ExternalLink } from 'lucide-react';
import {
  getNearbyStops,
  getRouteDetail,
  getStopDepartures,
  planJourney,
  searchRoutes,
  TransitApiError,
} from './services/transitService';
import type {
  BusRoute,
  BusStop,
  DepartureItem,
  JourneyOption,
  PlaceSuggestion,
} from './types/transit';
import { TransitMap } from './components/TransitMap';
import { NearbyStopsTab } from './components/NearbyStopsTab';
import { RoutesTab } from './components/RoutesTab';
import { DeparturesTab } from './components/DeparturesTab';
import { JourneyTab } from './components/JourneyTab';

type TabKey = 'nearby' | 'routes' | 'journey' | 'departures';

const CHENNAI_CENTRAL: [number, number] = [13.0827, 80.2707];

function formatUserNotice(notice: string | undefined, fallbackText: string): string | undefined {
  if (!notice) return undefined;
  return fallbackText;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('ztransit_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('ztransit_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('ztransit_theme', 'light');
    }
  }, [darkMode]);

  const [activeTab, setActiveTab] = useState<TabKey>('nearby');

  // Nearby Stops State
  const [center, setCenter] = useState<[number, number]>(CHENNAI_CENTRAL);
  const [centerLabel, setCenterLabel] = useState('Chennai Central');
  const [radius, setRadius] = useState(600);
  const [stops, setStops] = useState<BusStop[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyNotice, setNearbyNotice] = useState<string | undefined>(undefined);

  // Selected Stop & Departures State
  const [selectedStop, setSelectedStop] = useState<BusStop | null>(null);
  const [departures, setDepartures] = useState<DepartureItem[]>([]);
  const [routesAtStop, setRoutesAtStop] = useState<BusRoute[]>([]);
  const [departuresLoading, setDeparturesLoading] = useState(false);
  const [departuresError, setDeparturesError] = useState<string | null>(null);
  const [departuresNotice, setDeparturesNotice] = useState<string | undefined>(undefined);

  // Routes State
  const [routes, setRoutes] = useState<BusRoute[]>([]);
  const [activeRoute, setActiveRoute] = useState<BusRoute | null>(null);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routeDetailLoading, setRouteDetailLoading] = useState(false);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [routesNotice, setRoutesNotice] = useState<string | undefined>(undefined);

  // Journey State
  const [fromPoint, setFromPoint] = useState<{ lat: number; lon: number; label: string } | null>(null);
  const [toPoint, setToPoint] = useState<{ lat: number; lon: number; label: string } | null>(null);
  const [journeyOptions, setJourneyOptions] = useState<JourneyOption[]>([]);
  const [journeyFromStops, setJourneyFromStops] = useState<BusStop[]>([]);
  const [journeyToStops, setJourneyToStops] = useState<BusStop[]>([]);
  const [activeJourney, setActiveJourney] = useState<JourneyOption | null>(null);
  const [journeySearched, setJourneySearched] = useState(false);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [journeyNotice, setJourneyNotice] = useState<string | undefined>(undefined);

  const loadNearbyStops = useCallback(async (lat: number, lon: number, rad: number) => {
    setNearbyLoading(true);
    setNearbyError(null);
    try {
      const res = await getNearbyStops(lat, lon, rad);
      setStops(res.data);
      setNearbyNotice(
        formatUserNotice(
          res.notice,
          'Showing Chennai bus stops from OpenStreetMap.'
        )
      );
    } catch (err) {
      setNearbyError(
        err instanceof TransitApiError ? err.message : 'Failed to load nearby stops.'
      );
      setStops([]);
    } finally {
      setNearbyLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNearbyStops(CHENNAI_CENTRAL[0], CHENNAI_CENTRAL[1], 600);
  }, [loadNearbyStops]);

  const handleSearchPlace = useCallback(
    (place: PlaceSuggestion) => {
      setCenter([place.lat, place.lon]);
      setCenterLabel(place.name);
      setActiveRoute(null);
      setActiveJourney(null);
      loadNearbyStops(place.lat, place.lon, radius);
    },
    [loadNearbyStops, radius]
  );

  const handleUseMyLocation = useCallback(
    (lat: number, lon: number) => {
      setCenter([lat, lon]);
      setCenterLabel('My Current Location');
      setActiveRoute(null);
      setActiveJourney(null);
      loadNearbyStops(lat, lon, radius);
    },
    [loadNearbyStops, radius]
  );

  const handleChangeRadius = useCallback(
    (nextRadius: number) => {
      setRadius(nextRadius);
      loadNearbyStops(center[0], center[1], nextRadius);
    },
    [center, loadNearbyStops]
  );

  const handleSelectStop = useCallback(async (stop: BusStop) => {
    setSelectedStop(stop);
    setActiveTab('departures');
    setDeparturesLoading(true);
    setDeparturesError(null);
    setDeparturesNotice(undefined);
    try {
      const res = await getStopDepartures(stop.id, stop.source);
      setDepartures(res.data.departures);
      setRoutesAtStop(res.data.routesAtStop);
      setDeparturesNotice(
        res.data.hasLiveTracking
          ? undefined
          : 'Live tracking not available for this route.'
      );
    } catch (err) {
      setDeparturesError(
        err instanceof TransitApiError ? err.message : 'Failed to load stop departures.'
      );
      setDepartures([]);
      setRoutesAtStop([]);
    } finally {
      setDeparturesLoading(false);
    }
  }, []);

  const handleSearchRoutes = useCallback(async (query: string) => {
    setActiveRoute(null);
    setRoutesLoading(true);
    setRoutesError(null);
    try {
      const res = await searchRoutes(query);
      setRoutes(res.data);
      setRoutesNotice(
        formatUserNotice(
          res.notice,
          'Showing mapped Chennai MTC bus routes from OpenStreetMap.'
        )
      );
    } catch (err) {
      setRoutesError(
        err instanceof TransitApiError ? err.message : 'Failed to search routes.'
      );
      setRoutes([]);
    } finally {
      setRoutesLoading(false);
    }
  }, []);

  const handleSelectRoute = useCallback(async (route: BusRoute) => {
    setActiveTab('routes');
    setActiveJourney(null);
    setActiveRoute(route);
    setRouteDetailLoading(true);
    setRoutesError(null);
    try {
      const res = await getRouteDetail(route.id, route.source);
      if (res.data) {
        setActiveRoute(res.data);
      }
    } catch (err) {
      setRoutesError(
        err instanceof TransitApiError
          ? err.message
          : 'Failed to load route stops and geometry.'
      );
    } finally {
      setRouteDetailLoading(false);
    }
  }, []);

  const handlePlanJourney = useCallback(
    async (
      from: { lat: number; lon: number; label: string },
      to: { lat: number; lon: number; label: string }
    ) => {
      setJourneyLoading(true);
      setJourneyError(null);
      setActiveRoute(null);
      setActiveJourney(null);
      setJourneySearched(true);
      try {
        const res = await planJourney(from.lat, from.lon, to.lat, to.lon);
        setJourneyOptions(res.data.options);
        setJourneyFromStops(res.data.fromStops);
        setJourneyToStops(res.data.toStops);
        setJourneyNotice(
          formatUserNotice(
            res.notice,
            'Direct bus routes matched using OpenStreetMap Chennai stop and route data.'
          )
        );
        if (res.data.options.length > 0) {
          setActiveJourney(res.data.options[0]);
        }
      } catch (err) {
        setJourneyError(
          err instanceof TransitApiError
            ? err.message
            : 'Failed to calculate direct bus journey.'
        );
        setJourneyOptions([]);
      } finally {
        setJourneyLoading(false);
      }
    },
    []
  );

  const handleTabSwitch = (tab: TabKey) => {
    setActiveTab(tab);
    if (tab === 'routes' && routes.length === 0 && !routesLoading && !activeRoute) {
      handleSearchRoutes('');
    }
    if (tab !== 'routes') {
      setActiveRoute(null);
    }
    if (tab !== 'journey') {
      setActiveJourney(null);
    }
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'nearby', label: 'Nearby Stops' },
    { key: 'routes', label: 'Routes' },
    { key: 'journey', label: 'Journey' },
    { key: 'departures', label: 'Departures' },
  ];

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar */}
      <header className="h-14 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8 shrink-0">
        <a
          href="/"
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          ZTransit
        </a>

        <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => handleTabSwitch('nearby')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Chennai Stops
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('routes')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            MTC Routes
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('journey')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Direct Planner
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('departures')}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Departures
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[40px] px-3 py-1.5 inline-flex items-center gap-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Left Panel + Right Map */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Search & Feature Panel */}
        <section className="w-full lg:w-[450px] lg:shrink-0 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 min-h-0 order-2 lg:order-1">
          {/* 4-Tab Bar */}
          <div className="px-4 pt-3 pb-2 bg-slate-50 dark:bg-slate-950 shrink-0">
            <div
              className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              role="tablist"
              aria-label="Transit features"
            >
              {tabs.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleTabSwitch(tab.key)}
                    className={`min-h-[40px] px-2 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Tab Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3">
            {activeTab === 'nearby' && (
              <NearbyStopsTab
                center={center}
                centerLabel={centerLabel}
                radius={radius}
                stops={stops}
                selectedStop={selectedStop}
                loading={nearbyLoading}
                error={nearbyError}
                notice={nearbyNotice}
                onSearchPlace={handleSearchPlace}
                onUseMyLocation={handleUseMyLocation}
                onChangeRadius={handleChangeRadius}
                onSelectStop={handleSelectStop}
              />
            )}

            {activeTab === 'routes' && (
              <RoutesTab
                routes={routes}
                activeRoute={activeRoute}
                loading={routesLoading}
                detailLoading={routeDetailLoading}
                error={routesError}
                notice={routesNotice}
                onSearchRoutes={handleSearchRoutes}
                onSelectRoute={handleSelectRoute}
                onClearActiveRoute={() => setActiveRoute(null)}
                onSelectStop={handleSelectStop}
              />
            )}

            {activeTab === 'journey' && (
              <JourneyTab
                fromPoint={fromPoint}
                toPoint={toPoint}
                options={journeyOptions}
                fromStops={journeyFromStops}
                toStops={journeyToStops}
                activeJourney={activeJourney}
                hasSearched={journeySearched}
                loading={journeyLoading}
                error={journeyError}
                notice={journeyNotice}
                onChangeFrom={setFromPoint}
                onChangeTo={setToPoint}
                onPlanJourney={handlePlanJourney}
                onSelectJourney={setActiveJourney}
              />
            )}

            {activeTab === 'departures' && (
              <DeparturesTab
                selectedStop={selectedStop}
                departures={departures}
                routesAtStop={routesAtStop}
                loading={departuresLoading}
                error={departuresError}
                notice={departuresNotice}
                onGoToNearby={() => handleTabSwitch('nearby')}
                onSelectRoute={handleSelectRoute}
              />
            )}
          </div>

          {/* Attribution Footer */}
          <footer className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <a
              href="https://www.transit.land/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 underline underline-offset-2"
            >
              Powered by Transitland
              <ExternalLink className="w-3 h-3" />
            </a>
            <span>Map &amp; geocoding &copy; OpenStreetMap contributors</span>
          </footer>
        </section>

        {/* Right Interactive Map */}
        <section className="h-[340px] sm:h-[400px] lg:h-full lg:flex-1 relative order-1 lg:order-2">
          <TransitMap
            center={center}
            radiusMeters={radius}
            showRadius={activeTab === 'nearby'}
            stops={activeTab === 'journey' ? [...journeyFromStops, ...journeyToStops] : stops}
            selectedStop={selectedStop}
            activeRoute={activeRoute}
            activeJourney={activeJourney}
            fromPoint={activeTab === 'journey' ? fromPoint : null}
            toPoint={activeTab === 'journey' ? toPoint : null}
            liveDepartures={departures}
            onSelectStop={handleSelectStop}
          />
        </section>
      </main>
    </div>
  );
}
