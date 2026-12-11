export type DataSource = 'transitland' | 'overpass' | 'nominatim';

export interface ApiDebugInfo {
  endpoint: string;
  requestUrl: string;
  status: number;
  source: DataSource;
  cached: boolean;
  cachedAt?: string;
  latencyMs?: number;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  rawResponse: unknown;
  fallbackRawResponse?: unknown;
}

export interface PlaceSuggestion {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  category: string;
  type: string;
}

export interface BusStop {
  id: string;
  onestopId?: string;
  osmId?: number;
  name: string;
  tamilName?: string;
  lat: number;
  lon: number;
  distanceMeters?: number;
  operator?: string;
  routesServed?: string[];
  source: 'transitland' | 'overpass';
}

export interface BusRoute {
  id: string;
  shortName: string;
  longName: string;
  from?: string;
  to?: string;
  operator?: string;
  network?: string;
  color?: string;
  stopsCount?: number;
  geometry?: [number, number][];
  stops?: BusStop[];
  source: 'transitland' | 'overpass';
}

export interface DepartureItem {
  id: string;
  routeShortName: string;
  routeLongName: string;
  headsign: string;
  scheduledTime: string | null;
  estimatedTime: string | null;
  delaySeconds: number | null;
  isLive: boolean;
  vehicleId?: string;
  vehicleLat?: number;
  vehicleLon?: number;
  liveMessage: string;
}

export interface JourneyOption {
  id: string;
  routeShortName: string;
  routeLongName: string;
  operator?: string;
  fromStop: BusStop;
  toStop: BusStop;
  walkingDistanceMeters: number;
  walkingMinutes: number;
  stopCount: number;
  estimatedDurationMinutes: number;
  departureTimeLabel: string;
  isScheduleExact: boolean;
  isLive: boolean;
  intermediateStops: BusStop[];
  geometry?: [number, number][];
  source: 'transitland' | 'overpass';
}

export interface HealthCheckResult {
  ok: boolean;
  keyConfigured: boolean;
  transitlandStatus: number;
  transitlandMessage: string;
  stopsFound: number;
  requestUrl: string;
  rawResponse: unknown;
  fallbackAvailable: boolean;
  fallbackStatus: number;
  fallbackStopsFound: number;
  fallbackRequestUrl: string;
  fallbackRawResponse: unknown;
  checkedAt: string;
  latencyMs: number;
  cached: boolean;
}

export interface ServiceResult<T> {
  data: T;
  debug: ApiDebugInfo;
  notice?: string;
}
