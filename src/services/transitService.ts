import type {
  ApiDebugInfo,
  BusRoute,
  BusStop,
  DepartureItem,
  HealthCheckResult,
  JourneyOption,
  PlaceSuggestion,
  ServiceResult,
} from '../types/transit';

const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;

interface ClientCacheEntry<T> {
  result: ServiceResult<T>;
  expiresAt: number;
}

const clientCache = new Map<string, ClientCacheEntry<unknown>>();

function getClientCache<T>(key: string): ServiceResult<T> | null {
  const hit = clientCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    clientCache.delete(key);
    return null;
  }
  return {
    ...hit.result,
    data: hit.result.data as T,
    debug: { ...hit.result.debug, cached: true },
  };
}

function setClientCache<T>(key: string, result: ServiceResult<T>): void {
  if (clientCache.size > 200) {
    const oldest = clientCache.keys().next().value;
    if (oldest) clientCache.delete(oldest);
  }
  clientCache.set(key, {
    result,
    expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
  });
}

export class TransitApiError extends Error {
  status: number;
  debug?: ApiDebugInfo;

  constructor(message: string, status: number, debug?: ApiDebugInfo) {
    super(message);
    this.name = 'TransitApiError';
    this.status = status;
    this.debug = debug;
  }
}

function formatHttpError(status: number, serverMsg?: string): string {
  if (status === 401) {
    return serverMsg || 'Authentication failed (401): Invalid or missing TRANSITLAND_API_KEY.';
  }
  if (status === 429) {
    return serverMsg || 'Rate limit exceeded (429): Too many requests. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return serverMsg || `Upstream transit service error (${status}). Please try again shortly.`;
  }
  return serverMsg || `Request failed with status ${status}.`;
}

async function fetchJson<T>(url: string): Promise<{ status: number; json: T }> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new TransitApiError(
      'Network error: Unable to reach ZTransit API server. Check your connection.',
      0
    );
  }

  let json: Record<string, unknown>;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new TransitApiError(formatHttpError(res.status), res.status);
  }

  if (!res.ok) {
    const errMsg = typeof json.error === 'string' ? json.error : undefined;
    throw new TransitApiError(formatHttpError(res.status, errMsg), res.status, {
      endpoint: url,
      requestUrl: typeof json.requestUrl === 'string' ? json.requestUrl : url,
      status: res.status,
      source: (json.source as ApiDebugInfo['source']) || 'transitland',
      cached: false,
      rawResponse: json.rawResponse ?? json,
      fallbackUsed: Boolean(json.fallbackUsed),
      fallbackReason: typeof json.transitlandMessage === 'string' ? json.transitlandMessage : undefined,
      fallbackRawResponse: json.fallbackRawResponse,
    });
  }

  return { status: res.status, json: json as T };
}

export async function checkApiHealth(forceRefresh = false): Promise<HealthCheckResult> {
  const key = 'health';
  if (!forceRefresh) {
    const hit = clientCache.get(key);
    if (hit && Date.now() <= hit.expiresAt) {
      return { ...(hit.result.data as HealthCheckResult), cached: true };
    }
  }
  const url = `/api/health${forceRefresh ? '?refresh=1' : ''}`;
  const { json } = await fetchJson<HealthCheckResult>(url);
  clientCache.set(key, {
    result: {
      data: json,
      debug: {
        endpoint: '/api/health',
        requestUrl: json.requestUrl,
        status: json.transitlandStatus,
        source: 'transitland',
        cached: json.cached,
        rawResponse: json.rawResponse,
      },
    },
    expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
  });
  return json;
}

export async function searchPlaces(query: string): Promise<ServiceResult<PlaceSuggestion[]>> {
  const trimmed = query.trim();
  const cacheKey = `geocode:${trimmed.toLowerCase()}`;
  const hit = getClientCache<PlaceSuggestion[]>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    items: PlaceSuggestion[];
    requestUrl: string;
    rawResponse: unknown;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/geocode?q=${encodeURIComponent(trimmed)}`);

  const result: ServiceResult<PlaceSuggestion[]> = {
    data: json.items || [],
    debug: {
      endpoint: '/api/geocode',
      requestUrl: json.requestUrl,
      status,
      source: 'nominatim',
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      rawResponse: json.rawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}

export async function getNearbyStops(
  lat: number,
  lon: number,
  radius: number
): Promise<ServiceResult<BusStop[]>> {
  const cacheKey = `nearby:${lat.toFixed(4)}:${lon.toFixed(4)}:${radius}`;
  const hit = getClientCache<BusStop[]>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    stops: BusStop[];
    source: 'transitland' | 'overpass';
    transitlandStatus: number;
    transitlandMessage: string;
    fallbackUsed: boolean;
    requestUrl: string;
    rawResponse: unknown;
    fallbackRawResponse?: unknown;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/stops/nearby?lat=${lat}&lon=${lon}&radius=${radius}`);

  const result: ServiceResult<BusStop[]> = {
    data: json.stops || [],
    notice: json.fallbackUsed ? json.transitlandMessage : undefined,
    debug: {
      endpoint: '/api/stops/nearby',
      requestUrl: json.requestUrl,
      status: json.fallbackUsed ? status : json.transitlandStatus,
      source: json.source,
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      fallbackUsed: json.fallbackUsed,
      fallbackReason: json.transitlandMessage,
      rawResponse: json.rawResponse,
      fallbackRawResponse: json.fallbackRawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}

export async function searchRoutes(query: string): Promise<ServiceResult<BusRoute[]>> {
  const trimmed = query.trim();
  const cacheKey = `routes:${trimmed.toLowerCase()}`;
  const hit = getClientCache<BusRoute[]>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    routes: BusRoute[];
    source: 'transitland' | 'overpass';
    transitlandStatus: number;
    transitlandMessage: string;
    fallbackUsed: boolean;
    requestUrl: string;
    rawResponse: unknown;
    fallbackRawResponse?: unknown;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/routes/search?q=${encodeURIComponent(trimmed)}`);

  const result: ServiceResult<BusRoute[]> = {
    data: json.routes || [],
    notice: json.fallbackUsed ? json.transitlandMessage : undefined,
    debug: {
      endpoint: '/api/routes/search',
      requestUrl: json.requestUrl,
      status: json.fallbackUsed ? status : json.transitlandStatus,
      source: json.source,
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      fallbackUsed: json.fallbackUsed,
      fallbackReason: json.transitlandMessage,
      rawResponse: json.rawResponse,
      fallbackRawResponse: json.fallbackRawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}

export async function getRouteDetail(
  id: string,
  source: 'transitland' | 'overpass'
): Promise<ServiceResult<BusRoute | null>> {
  const cacheKey = `route-detail:${source}:${id}`;
  const hit = getClientCache<BusRoute | null>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    route: BusRoute | null;
    source: 'transitland' | 'overpass';
    requestUrl: string;
    rawResponse: unknown;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/routes/detail?id=${encodeURIComponent(id)}&source=${source}`);

  const result: ServiceResult<BusRoute | null> = {
    data: json.route,
    debug: {
      endpoint: '/api/routes/detail',
      requestUrl: json.requestUrl,
      status,
      source: json.source,
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      rawResponse: json.rawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}

export interface DeparturesPayload {
  departures: DepartureItem[];
  routesAtStop: BusRoute[];
  hasLiveTracking: boolean;
}

export async function getStopDepartures(
  stopId: string,
  source: 'transitland' | 'overpass'
): Promise<ServiceResult<DeparturesPayload>> {
  const cacheKey = `departures:${source}:${stopId}`;
  const hit = getClientCache<DeparturesPayload>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    departures: DepartureItem[];
    routesAtStop: BusRoute[];
    hasLiveTracking: boolean;
    source: 'transitland' | 'overpass';
    requestUrl: string;
    rawResponse: unknown;
    notice?: string;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/stops/departures?stopId=${encodeURIComponent(stopId)}&source=${source}`);

  const result: ServiceResult<DeparturesPayload> = {
    data: {
      departures: json.departures || [],
      routesAtStop: json.routesAtStop || [],
      hasLiveTracking: Boolean(json.hasLiveTracking),
    },
    notice: json.notice,
    debug: {
      endpoint: '/api/stops/departures',
      requestUrl: json.requestUrl,
      status,
      source: json.source,
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      rawResponse: json.rawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}

export interface JourneyPayload {
  options: JourneyOption[];
  fromStops: BusStop[];
  toStops: BusStop[];
}

export async function planJourney(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number
): Promise<ServiceResult<JourneyPayload>> {
  const cacheKey = `journey:${fromLat.toFixed(4)}:${fromLon.toFixed(4)}->${toLat.toFixed(4)}:${toLon.toFixed(4)}`;
  const hit = getClientCache<JourneyPayload>(cacheKey);
  if (hit) return hit;

  const { status, json } = await fetchJson<{
    options: JourneyOption[];
    fromStops: BusStop[];
    toStops: BusStop[];
    source: 'transitland' | 'overpass';
    transitlandStatus: number;
    transitlandMessage?: string;
    fallbackUsed: boolean;
    requestUrl: string;
    rawResponse: unknown;
    fallbackRawResponse?: unknown;
    cached: boolean;
    cachedAt?: string;
  }>(`/api/journey?fromLat=${fromLat}&fromLon=${fromLon}&toLat=${toLat}&toLon=${toLon}`);

  const result: ServiceResult<JourneyPayload> = {
    data: {
      options: json.options || [],
      fromStops: json.fromStops || [],
      toStops: json.toStops || [],
    },
    notice: json.fallbackUsed ? json.transitlandMessage : undefined,
    debug: {
      endpoint: '/api/journey',
      requestUrl: json.requestUrl,
      status: json.fallbackUsed ? status : json.transitlandStatus,
      source: json.source,
      cached: Boolean(json.cached),
      cachedAt: json.cachedAt,
      fallbackUsed: json.fallbackUsed,
      fallbackReason: json.transitlandMessage,
      rawResponse: json.rawResponse,
      fallbackRawResponse: json.fallbackRawResponse,
    },
  };
  setClientCache(cacheKey, result);
  return result;
}
