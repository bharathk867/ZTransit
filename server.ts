import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BusRoute,
  BusStop,
  DepartureItem,
  HealthCheckResult,
  JourneyOption,
  PlaceSuggestion,
} from './src/types/transit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TRANSITLAND_BASE = 'https://transit.land/api/v2/rest';
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const USER_AGENT = 'ZTransit-Chennai/1.0 (https://transit.land; contact@ztransit.local)';
const OVERPASS_USER_AGENT = 'ZTransit-Chennai/1.0';
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;

interface CacheEntry<T> {
  value: T;
  cachedAt: string;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): { value: T; cachedAt: string } | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return { value: entry.value as T, cachedAt: entry.cachedAt };
}

function setCached<T>(key: string, value: T): string {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  const cachedAt = new Date().toISOString();
  memoryCache.set(key, {
    value,
    cachedAt,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  return cachedAt;
}

// Nominatim 1 req/sec rate-limiting queue
let lastNominatimRequestAt = 0;
let nominatimQueue: Promise<void> = Promise.resolve();

function scheduleNominatim<T>(fn: () => Promise<T>): Promise<T> {
  const next = nominatimQueue.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, 1050 - (now - lastNominatimRequestAt));
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastNominatimRequestAt = Date.now();
    return fn();
  });
  nominatimQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// Overpass gentle spacing queue to keep requests minimal and avoid 429s
let lastOverpassRequestAt = 0;
let overpassQueue: Promise<void> = Promise.resolve();

function scheduleOverpass<T>(fn: () => Promise<T>): Promise<T> {
  const next = overpassQueue.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, 350 - (now - lastOverpassRequestAt));
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastOverpassRequestAt = Date.now();
    return fn();
  });
  overpassQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function getTransitlandApiKey(): string {
  return (process.env.TRANSITLAND_API_KEY || '').trim();
}

function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has('apikey')) {
      parsed.searchParams.set('apikey', 'REDACTED');
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/apikey=[^&]+/gi, 'apikey=REDACTED');
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function sanitizeOverpassTerm(input: string): string {
  return input.replace(/[^a-zA-Z0-9\s\-]/g, '').trim().slice(0, 80);
}

function parseFiniteCoord(
  val: unknown,
  min: number,
  max: number
): number | null {
  if (typeof val !== 'string' && typeof val !== 'number') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

async function fetchTransitland(
  endpointPath: string,
  params: Record<string, string | number | undefined>
): Promise<{
  ok: boolean;
  status: number;
  requestUrl: string;
  data: Record<string, unknown> | null;
  errorMessage: string;
}> {
  const apiKey = getTransitlandApiKey();
  const url = new URL(`${TRANSITLAND_BASE}${endpointPath}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  if (apiKey) {
    url.searchParams.set('apikey', apiKey);
  }

  const safeUrl = redactUrl(url.toString());

  try {
    const response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(10000),
    });

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = (await response.json()) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    if (response.status === 401) {
      return {
        ok: false,
        status: 401,
        requestUrl: safeUrl,
        data: parsed,
        errorMessage: apiKey
          ? 'Transitland returned 401 Unauthorized (invalid TRANSITLAND_API_KEY).'
          : 'TRANSITLAND_API_KEY is not configured on the server (Transitland returned 401 Unauthorized).',
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        requestUrl: safeUrl,
        data: parsed,
        errorMessage: 'Transitland rate limit reached (429 Too Many Requests).',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        requestUrl: safeUrl,
        data: parsed,
        errorMessage: `Transitland API returned HTTP ${response.status}.`,
      };
    }

    return {
      ok: true,
      status: response.status,
      requestUrl: safeUrl,
      data: parsed,
      errorMessage: '',
    };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      requestUrl: safeUrl,
      data: { error: err instanceof Error ? err.message : 'Network error' },
      errorMessage: 'Network error reaching Transitland API.',
    };
  }
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  members?: Array<{ type: 'node' | 'way' | 'relation'; ref: number; role: string }>;
  geometry?: Array<{ lat: number; lon: number }>;
}

interface OverpassResponse {
  version?: number;
  generator?: string;
  osm3s?: Record<string, unknown>;
  elements?: OverpassElement[];
  error?: string;
}

async function fetchOverpass(query: string): Promise<{
  ok: boolean;
  status: number;
  requestUrl: string;
  data: OverpassResponse | null;
  errorMessage: string;
}> {
  let lastError = 'Overpass API unavailable.';
  let lastStatus = 503;
  let lastUrl = OVERPASS_ENDPOINTS[0];

  for (const endpoint of OVERPASS_ENDPOINTS) {
    lastUrl = `${endpoint}?data=${encodeURIComponent(query.slice(0, 140))}${query.length > 140 ? '...' : ''}`;
    try {
      const body = new URLSearchParams({ data: query });
      const res = await scheduleOverpass(() =>
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            Accept: 'application/json',
            'User-Agent': OVERPASS_USER_AGENT,
          },
          body: body.toString(),
          signal: AbortSignal.timeout(18000),
        })
      );

      lastStatus = res.status;
      if (res.status === 429) {
        lastError = 'Overpass API rate limit reached (429). Please wait a moment and retry.';
        continue;
      }
      if (!res.ok) {
        lastError = `Overpass endpoint returned HTTP ${res.status}.`;
        continue;
      }

      const json = (await res.json()) as OverpassResponse;
      if (json && typeof json.error === 'string' && json.error.length > 0) {
        lastError = json.error;
        continue;
      }

      return {
        ok: true,
        status: res.status,
        requestUrl: endpoint,
        data: json,
        errorMessage: '',
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Overpass network timeout';
    }
  }

  return {
    ok: false,
    status: lastStatus,
    requestUrl: lastUrl,
    data: { error: lastError },
    errorMessage: lastError,
  };
}

function mapTransitlandStops(raw: Record<string, unknown> | null, originLat?: number, originLon?: number): BusStop[] {
  const stopsRaw = Array.isArray(raw?.stops) ? (raw.stops as Array<Record<string, unknown>>) : [];
  const results: BusStop[] = [];

  for (const item of stopsRaw) {
    const geom = item.geometry as { coordinates?: [number, number] } | undefined;
    const coords = Array.isArray(geom?.coordinates) ? geom.coordinates : null;
    const lon = coords ? Number(coords[0]) : Number(item.lon);
    const lat = coords ? Number(coords[1]) : Number(item.lat);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const onestopId = typeof item.onestop_id === 'string' ? item.onestop_id : undefined;
    const stopId = onestopId || String(item.id || `${lat},${lon}`);
    const name = typeof item.stop_name === 'string' && item.stop_name ? item.stop_name : 'Unnamed Stop';

    const routeStops = Array.isArray(item.route_stops) ? (item.route_stops as Array<Record<string, unknown>>) : [];
    const routesServed = routeStops
      .map((rs) => {
        const route = rs.route as Record<string, unknown> | undefined;
        return typeof route?.route_short_name === 'string' ? route.route_short_name : '';
      })
      .filter(Boolean);

    results.push({
      id: stopId,
      onestopId,
      name,
      lat,
      lon,
      distanceMeters:
        originLat !== undefined && originLon !== undefined
          ? haversineMeters(originLat, originLon, lat, lon)
          : undefined,
      routesServed: Array.from(new Set(routesServed)),
      source: 'transitland',
    });
  }

  if (originLat !== undefined && originLon !== undefined) {
    results.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  }

  return results;
}

function mapOverpassStops(
  raw: OverpassResponse | null,
  originLat?: number,
  originLon?: number
): BusStop[] {
  const elements = Array.isArray(raw?.elements) ? raw.elements : [];
  const seen = new Set<number>();
  const stops: BusStop[] = [];

  for (const el of elements) {
    if (el.type !== 'node' || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
    if (seen.has(el.id)) continue;
    seen.add(el.id);

    const tags = el.tags || {};
    const name = tags['name:en'] || tags.name || tags.description || `Bus Stop #${el.id}`;
    const tamilName = tags['name:ta'];
    const routesRaw = tags.route_ref ? tags.route_ref.split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [];

    stops.push({
      id: `osm-${el.id}`,
      osmId: el.id,
      name,
      tamilName,
      lat: el.lat,
      lon: el.lon,
      distanceMeters:
        originLat !== undefined && originLon !== undefined
          ? haversineMeters(originLat, originLon, el.lat, el.lon)
          : undefined,
      operator: tags.operator || tags.network,
      routesServed: routesRaw,
      source: 'overpass',
    });
  }

  if (originLat !== undefined && originLon !== undefined) {
    stops.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  }

  return stops;
}

function mapTransitlandRoutes(raw: Record<string, unknown> | null): BusRoute[] {
  const routesRaw = Array.isArray(raw?.routes) ? (raw.routes as Array<Record<string, unknown>>) : [];
  const routes: BusRoute[] = [];

  for (const r of routesRaw) {
    const id = typeof r.onestop_id === 'string' ? r.onestop_id : String(r.id || '');
    if (!id) continue;
    const shortName =
      typeof r.route_short_name === 'string' && r.route_short_name
        ? r.route_short_name
        : typeof r.route_long_name === 'string'
        ? r.route_long_name.slice(0, 12)
        : 'Route';
    const longName =
      typeof r.route_long_name === 'string' && r.route_long_name
        ? r.route_long_name
        : shortName;
    const agency = r.agency as Record<string, unknown> | undefined;

    let geometry: [number, number][] | undefined;
    const geom = r.geometry as { type?: string; coordinates?: unknown } | undefined;
    if (geom?.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      const firstLine = geom.coordinates[0];
      if (Array.isArray(firstLine)) {
        geometry = firstLine
          .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2)
          .map(([lon, lat]) => [lat, lon]);
      }
    } else if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
      geometry = geom.coordinates
        .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2)
        .map(([lon, lat]) => [lat, lon]);
    }

    const routeStopsRaw = Array.isArray(r.route_stops) ? (r.route_stops as Array<Record<string, unknown>>) : [];
    const stops: BusStop[] = [];
    for (const rs of routeStopsRaw) {
      const s = rs.stop as Record<string, unknown> | undefined;
      const sg = s?.geometry as { coordinates?: [number, number] } | undefined;
      if (s && Array.isArray(sg?.coordinates)) {
        stops.push({
          id: String(s.onestop_id || s.id || ''),
          onestopId: typeof s.onestop_id === 'string' ? s.onestop_id : undefined,
          name: typeof s.stop_name === 'string' ? s.stop_name : 'Stop',
          lat: Number(sg.coordinates[1]),
          lon: Number(sg.coordinates[0]),
          source: 'transitland',
        });
      }
    }

    routes.push({
      id,
      shortName,
      longName,
      operator: typeof agency?.agency_name === 'string' ? agency.agency_name : undefined,
      color: typeof r.route_color === 'string' && r.route_color ? `#${r.route_color}` : undefined,
      stopsCount: stops.length || undefined,
      geometry,
      stops: stops.length ? stops : undefined,
      source: 'transitland',
    });
  }

  return routes;
}

function mapOverpassRoutes(raw: OverpassResponse | null): BusRoute[] {
  const elements = Array.isArray(raw?.elements) ? raw.elements : [];
  const routes: BusRoute[] = [];
  const seen = new Set<number>();

  for (const el of elements) {
    if (el.type !== 'relation') continue;
    if (seen.has(el.id)) continue;
    seen.add(el.id);

    const tags = el.tags || {};
    const shortName = tags.ref || tags['name:en'] || tags.name || `OSM-${el.id}`;
    const longName =
      tags.name ||
      (tags.from && tags.to ? `${shortName}: ${tags.from} → ${tags.to}` : `Bus Route ${shortName}`);

    routes.push({
      id: `osm-${el.id}`,
      shortName,
      longName,
      from: tags.from,
      to: tags.to,
      operator: tags.operator || tags.network,
      network: tags['network:short'] || tags.network,
      source: 'overpass',
    });
  }

  routes.sort((a, b) => a.shortName.localeCompare(b.shortName, undefined, { numeric: true }));
  return routes;
}

async function fetchStopsNearPoint(lat: number, lon: number, radius: number): Promise<{
  stops: BusStop[];
  source: 'transitland' | 'overpass';
  transitlandStatus: number;
  transitlandMessage: string;
  requestUrl: string;
  rawResponse: unknown;
  fallbackUsed: boolean;
  fallbackRawResponse?: unknown;
}> {
  const tl = await fetchTransitland('/stops', { lat, lon, radius, limit: 50 });
  const tlStops = tl.ok ? mapTransitlandStops(tl.data, lat, lon) : [];

  if (tl.ok && tlStops.length > 0) {
    return {
      stops: tlStops,
      source: 'transitland',
      transitlandStatus: tl.status,
      transitlandMessage: `Loaded ${tlStops.length} stops from Transitland v2.`,
      requestUrl: tl.requestUrl,
      rawResponse: tl.data,
      fallbackUsed: false,
    };
  }

  const reason = !tl.ok
    ? tl.errorMessage
    : `Transitland returned 0 stops within ${radius}m in Chennai.`;

  const overpassQuery = `[out:json][timeout:15];(node["highway"="bus_stop"](around:${radius},${lat},${lon});node["public_transport"~"platform|stop_position"]["bus"="yes"](around:${radius},${lat},${lon}););out body 60;`;
  const op = await fetchOverpass(overpassQuery);
  const opStops = op.ok ? mapOverpassStops(op.data, lat, lon) : [];

  return {
    stops: opStops,
    source: 'overpass',
    transitlandStatus: tl.status,
    transitlandMessage: reason,
    requestUrl: op.requestUrl,
    rawResponse: op.data,
    fallbackUsed: true,
    fallbackRawResponse: tl.data,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // 1. Health Check: Chennai Central (13.0827, 80.2707)
  app.get('/api/health', async (req: Request, res: Response) => {
    const refresh = req.query.refresh === '1';
    const cacheKey = 'health:chennai-central';

    if (!refresh) {
      const hit = getCached<HealthCheckResult>(cacheKey);
      if (hit) {
        return res.json({ ...hit.value, cached: true });
      }
    }

    const started = Date.now();
    const lat = 13.0827;
    const lon = 80.2707;
    const radius = 1000;

    const tl = await fetchTransitland('/stops', { lat, lon, radius, limit: 20 });
    const tlStops = tl.ok ? mapTransitlandStops(tl.data, lat, lon) : [];

    const opQuery = `[out:json][timeout:12];node["highway"="bus_stop"](around:800,${lat},${lon});out body 15;`;
    const op = await fetchOverpass(opQuery);
    const opStops = op.ok ? mapOverpassStops(op.data, lat, lon) : [];

    const result: HealthCheckResult = {
      ok: (tl.ok && tlStops.length > 0) || (op.ok && opStops.length > 0),
      keyConfigured: Boolean(getTransitlandApiKey()),
      transitlandStatus: tl.status,
      transitlandMessage: tl.ok
        ? tlStops.length > 0
          ? `Connected to Transitland v2 (${tlStops.length} stops near Chennai Central).`
          : 'Connected to Transitland v2, but 0 stops were returned near Chennai Central. Overpass fallback is active.'
        : `${tl.errorMessage} Overpass fallback is active.`,
      stopsFound: tlStops.length,
      requestUrl: tl.requestUrl,
      rawResponse: tl.data,
      fallbackAvailable: op.ok && opStops.length > 0,
      fallbackStatus: op.status,
      fallbackStopsFound: opStops.length,
      fallbackRequestUrl: op.requestUrl,
      fallbackRawResponse: op.data,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - started,
      cached: false,
    };

    setCached(cacheKey, result);
    return res.json(result);
  });

  // 2. Nominatim Place Search (rate-limited 1 req/sec, Chennai bias)
  app.get('/api/geocode', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 140) {
      return res.status(400).json({ error: 'Query must be between 2 and 140 characters.' });
    }

    const cacheKey = `geocode:${q.toLowerCase()}`;
    const hit = getCached<{ requestUrl: string; rawResponse: unknown; items: PlaceSuggestion[] }>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    const url = new URL(NOMINATIM_BASE);
    url.searchParams.set('q', q.toLowerCase().includes('chennai') ? q : `${q}, Chennai`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '6');
    url.searchParams.set('countrycodes', 'in');
    url.searchParams.set('viewbox', '80.02,13.28,80.36,12.80');
    url.searchParams.set('bounded', '0');

    const safeUrl = url.toString();

    try {
      const response = await scheduleNominatim(() =>
        fetch(safeUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(10000),
        })
      );

      if (response.status === 429) {
        return res.status(429).json({
          error: 'Nominatim rate limit exceeded (429). Please wait 1 second and try again.',
          requestUrl: safeUrl,
        });
      }

      if (!response.ok) {
        return res.status(response.status).json({
          error: `Nominatim returned HTTP ${response.status}.`,
          requestUrl: safeUrl,
        });
      }

      const raw = (await response.json()) as Array<Record<string, unknown>>;
      const items: PlaceSuggestion[] = Array.isArray(raw)
        ? raw
            .map((r) => ({
              id: String(r.place_id || `${r.lat},${r.lon}`),
              name: typeof r.name === 'string' && r.name ? r.name : String(r.display_name || '').split(',')[0],
              displayName: String(r.display_name || ''),
              lat: Number(r.lat),
              lon: Number(r.lon),
              category: String(r.category || 'place'),
              type: String(r.type || 'location'),
            }))
            .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon))
        : [];

      const payload = { requestUrl: safeUrl, rawResponse: raw, items };
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    } catch (err) {
      return res.status(503).json({
        error: err instanceof Error ? err.message : 'Network error reaching Nominatim.',
        requestUrl: safeUrl,
      });
    }
  });

  // 3. Nearby Bus Stops
  app.get('/api/stops/nearby', async (req: Request, res: Response) => {
    const lat = parseFiniteCoord(req.query.lat, -90, 90);
    const lon = parseFiniteCoord(req.query.lon, -180, 180);
    const radiusRaw = parseFiniteCoord(req.query.radius ?? '600', 100, 3000);

    if (lat === null || lon === null || radiusRaw === null) {
      return res.status(400).json({ error: 'Valid lat, lon, and radius (100-3000m) are required.' });
    }
    const radius = Math.round(radiusRaw);
    const cacheKey = `nearby:${lat.toFixed(4)}:${lon.toFixed(4)}:${radius}`;

    const hit = getCached<Record<string, unknown>>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    const result = await fetchStopsNearPoint(lat, lon, radius);
    const cachedAt = setCached(cacheKey, result);
    return res.json({ ...result, cached: false, cachedAt });
  });

  // 4. Route Search
  app.get('/api/routes/search', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const safeQ = sanitizeOverpassTerm(rawQ);
    const cacheKey = `routes:search:${safeQ.toLowerCase()}`;

    const hit = getCached<Record<string, unknown>>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    // Try Transitland first (around Chennai bounding box or search query)
    const tl = await fetchTransitland('/routes', {
      search: rawQ || undefined,
      lat: 13.0827,
      lon: 80.2707,
      radius: 25000,
      limit: 30,
    });
    const tlRoutes = tl.ok ? mapTransitlandRoutes(tl.data) : [];

    if (tl.ok && tlRoutes.length > 0) {
      const payload = {
        routes: tlRoutes,
        source: 'transitland' as const,
        transitlandStatus: tl.status,
        transitlandMessage: `Loaded ${tlRoutes.length} routes from Transitland v2.`,
        requestUrl: tl.requestUrl,
        rawResponse: tl.data,
        fallbackUsed: false,
      };
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    }

    const fallbackReason = !tl.ok
      ? tl.errorMessage
      : 'Transitland returned 0 routes for Chennai. Switched to OpenStreetMap Overpass MTC bus relations.';

    const overpassQuery = safeQ
      ? `[out:json][timeout:16];(relation["type"="route"]["route"="bus"]["ref"~"${safeQ}",i](12.82,80.02,13.28,80.36);relation["type"="route"]["route"="bus"]["name"~"${safeQ}",i](12.82,80.02,13.28,80.36););out tags 40;`
      : `[out:json][timeout:16];relation["type"="route"]["route"="bus"](12.82,80.02,13.28,80.36);out tags 40;`;

    const op = await fetchOverpass(overpassQuery);
    const opRoutes = op.ok ? mapOverpassRoutes(op.data) : [];

    const payload = {
      routes: opRoutes,
      source: 'overpass' as const,
      transitlandStatus: tl.status,
      transitlandMessage: fallbackReason,
      requestUrl: op.requestUrl,
      rawResponse: op.data,
      fallbackUsed: true,
      fallbackRawResponse: tl.data,
    };

    if (op.ok) {
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    }
    return res.status(op.status).json({ ...payload, error: op.errorMessage });
  });

  // 5. Route Detail (stops & geometry on map)
  app.get('/api/routes/detail', async (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const source = req.query.source === 'transitland' ? 'transitland' : 'overpass';

    if (!id || !/^[a-zA-Z0-9_~:-]+$/.test(id)) {
      return res.status(400).json({ error: 'Invalid route id.' });
    }

    const cacheKey = `routes:detail:${source}:${id}`;
    const hit = getCached<Record<string, unknown>>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    if (source === 'transitland') {
      const tl = await fetchTransitland(`/routes/${encodeURIComponent(id)}`, {
        include_geometry: 'true',
      });
      if (!tl.ok) {
        return res.status(tl.status).json({
          error: tl.errorMessage,
          requestUrl: tl.requestUrl,
          rawResponse: tl.data,
        });
      }
      const mapped = mapTransitlandRoutes(tl.data);
      const route = mapped[0] || null;
      const payload = {
        route,
        source: 'transitland' as const,
        requestUrl: tl.requestUrl,
        rawResponse: tl.data,
      };
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    }

    // Overpass relation detail
    const osmMatch = id.match(/^osm-(\d+)$/);
    if (!osmMatch) {
      return res.status(400).json({ error: 'Invalid Overpass relation id.' });
    }
    const relId = osmMatch[1];
    const query = `[out:json][timeout:18];relation(${relId});out body;node(r);out body;way(r);out geom;`;
    const op = await fetchOverpass(query);
    if (!op.ok || !op.data) {
      return res.status(op.status).json({
        error: op.errorMessage,
        requestUrl: op.requestUrl,
        rawResponse: op.data,
      });
    }

    const elements = op.data.elements || [];
    const rel = elements.find((e) => e.type === 'relation' && String(e.id) === relId);
    const nodeMap = new Map<number, OverpassElement>();
    const wayMap = new Map<number, OverpassElement>();

    for (const el of elements) {
      if (el.type === 'node') nodeMap.set(el.id, el);
      if (el.type === 'way') wayMap.set(el.id, el);
    }

    const orderedStops: BusStop[] = [];
    const seenStopIds = new Set<number>();
    const geometry: [number, number][] = [];

    if (rel && Array.isArray(rel.members)) {
      for (const m of rel.members) {
        if (m.type === 'node') {
          const node = nodeMap.get(m.ref);
          if (node && typeof node.lat === 'number' && typeof node.lon === 'number' && !seenStopIds.has(node.id)) {
            const tags = node.tags || {};
            const isStopLike =
              m.role.includes('stop') ||
              m.role.includes('platform') ||
              tags.highway === 'bus_stop' ||
              Boolean(tags.name);
            if (isStopLike) {
              seenStopIds.add(node.id);
              orderedStops.push({
                id: `osm-${node.id}`,
                osmId: node.id,
                name: tags['name:en'] || tags.name || `Stop #${node.id}`,
                tamilName: tags['name:ta'],
                lat: node.lat,
                lon: node.lon,
                operator: tags.operator,
                source: 'overpass',
              });
            }
          }
        } else if (m.type === 'way') {
          const way = wayMap.get(m.ref);
          if (way && Array.isArray(way.geometry)) {
            for (const pt of way.geometry) {
              geometry.push([pt.lat, pt.lon]);
            }
          }
        }
      }
    }

    // If relation didn't have way geometries, connect stop coordinates cleanly
    const finalGeometry =
      geometry.length >= 2
        ? geometry
        : orderedStops.map((s): [number, number] => [s.lat, s.lon]);

    const tags = rel?.tags || {};
    const shortName = tags.ref || tags['name:en'] || tags.name || `OSM-${relId}`;
    const route: BusRoute = {
      id: `osm-${relId}`,
      shortName,
      longName:
        tags.name ||
        (tags.from && tags.to ? `${shortName}: ${tags.from} → ${tags.to}` : `Bus Route ${shortName}`),
      from: tags.from,
      to: tags.to,
      operator: tags.operator || tags.network,
      network: tags['network:short'] || tags.network,
      stopsCount: orderedStops.length,
      stops: orderedStops,
      geometry: finalGeometry,
      source: 'overpass',
    };

    const payload = {
      route,
      source: 'overpass' as const,
      requestUrl: op.requestUrl,
      rawResponse: op.data,
    };
    const cachedAt = setCached(cacheKey, payload);
    return res.json({ ...payload, cached: false, cachedAt });
  });

  // 6. Stop Departures & Live Tracking Check
  app.get('/api/stops/departures', async (req: Request, res: Response) => {
    const stopId = typeof req.query.stopId === 'string' ? req.query.stopId.trim() : '';
    const source = req.query.source === 'transitland' ? 'transitland' : 'overpass';

    if (!stopId || !/^[a-zA-Z0-9_~:-]+$/.test(stopId)) {
      return res.status(400).json({ error: 'Valid stopId is required.' });
    }

    const cacheKey = `departures:${source}:${stopId}`;
    const hit = getCached<Record<string, unknown>>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    if (source === 'transitland') {
      const tl = await fetchTransitland(`/stops/${encodeURIComponent(stopId)}/departures`, {
        next: 3600,
      });

      if (!tl.ok) {
        return res.status(tl.status).json({
          error: tl.errorMessage,
          requestUrl: tl.requestUrl,
          rawResponse: tl.data,
        });
      }

      const stopsArr = Array.isArray(tl.data?.stops)
        ? (tl.data.stops as Array<Record<string, unknown>>)
        : [];
      const firstStop = stopsArr[0];
      const depsRaw = Array.isArray(firstStop?.departures)
        ? (firstStop.departures as Array<Record<string, unknown>>)
        : [];

      const departures: DepartureItem[] = depsRaw.map((d, idx) => {
        const trip = (d.trip as Record<string, unknown>) || {};
        const route = (trip.route as Record<string, unknown>) || {};
        const depTime = (d.departure as Record<string, unknown>) || {};
        const arrTime = (d.arrival as Record<string, unknown>) || {};
        const vehicle = (d.vehicle as Record<string, unknown>) || undefined;

        const scheduled =
          (typeof depTime.scheduled === 'string' && depTime.scheduled) ||
          (typeof arrTime.scheduled === 'string' && arrTime.scheduled) ||
          null;
        const estimated =
          (typeof depTime.estimated === 'string' && depTime.estimated) ||
          (typeof arrTime.estimated === 'string' && arrTime.estimated) ||
          null;
        const delaySeconds =
          typeof depTime.delay === 'number'
            ? depTime.delay
            : typeof arrTime.delay === 'number'
            ? arrTime.delay
            : null;
        const isLive = Boolean(estimated || vehicle || d.real_time === true);

        return {
          id: String(d.service_date || idx) + '-' + String(trip.trip_id || idx),
          routeShortName: String(route.route_short_name || 'Bus'),
          routeLongName: String(route.route_long_name || ''),
          headsign: String(trip.trip_headsign || route.route_long_name || 'Scheduled Service'),
          scheduledTime: scheduled,
          estimatedTime: estimated,
          delaySeconds,
          isLive,
          vehicleId: typeof vehicle?.id === 'string' ? vehicle.id : undefined,
          vehicleLat: typeof vehicle?.lat === 'number' ? vehicle.lat : undefined,
          vehicleLon: typeof vehicle?.lon === 'number' ? vehicle.lon : undefined,
          liveMessage: isLive
            ? 'LIVE real-time prediction'
            : 'Live tracking not available for this route',
        };
      });

      const payload = {
        departures,
        routesAtStop: [],
        hasLiveTracking: departures.some((d) => d.isLive),
        source: 'transitland' as const,
        requestUrl: tl.requestUrl,
        rawResponse: tl.data,
        notice:
          departures.length === 0
            ? 'Transitland returned 0 upcoming departures for this stop in the next 60 minutes.'
            : undefined,
      };
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    }

    // Overpass fallback: fetch genuine routes serving this OSM bus stop node
    const osmMatch = stopId.match(/^osm-(\d+)$/);
    if (!osmMatch) {
      return res.status(400).json({ error: 'Invalid OSM stop id.' });
    }
    const nodeId = osmMatch[1];
    const query = `[out:json][timeout:14];node(${nodeId});out body;rel(bn)["type"="route"]["route"="bus"];out tags;`;
    const op = await fetchOverpass(query);
    if (!op.ok) {
      return res.status(op.status).json({
        error: op.errorMessage,
        requestUrl: op.requestUrl,
        rawResponse: op.data,
      });
    }

    const routesAtStop = mapOverpassRoutes(op.data);
    const payload = {
      departures: [] as DepartureItem[],
      routesAtStop,
      hasLiveTracking: false,
      source: 'overpass' as const,
      requestUrl: op.requestUrl,
      rawResponse: op.data,
      notice:
        'Live tracking not available for this route. OpenStreetMap Overpass provides verified bus routes serving this stop, while real-time departures require a Transitland GTFS/GTFS-RT feed.',
    };
    const cachedAt = setCached(cacheKey, payload);
    return res.json({ ...payload, cached: false, cachedAt });
  });

  // 7. Journey Planner (Origin & Destination -> 500m stops -> direct routes origin before destination)
  app.get('/api/journey', async (req: Request, res: Response) => {
    const fromLat = parseFiniteCoord(req.query.fromLat, -90, 90);
    const fromLon = parseFiniteCoord(req.query.fromLon, -180, 180);
    const toLat = parseFiniteCoord(req.query.toLat, -90, 90);
    const toLon = parseFiniteCoord(req.query.toLon, -180, 180);

    if (fromLat === null || fromLon === null || toLat === null || toLon === null) {
      return res.status(400).json({ error: 'Valid fromLat, fromLon, toLat, and toLon are required.' });
    }

    const cacheKey = `journey:${fromLat.toFixed(4)}:${fromLon.toFixed(4)}->${toLat.toFixed(4)}:${toLon.toFixed(4)}`;
    const hit = getCached<Record<string, unknown>>(cacheKey);
    if (hit) {
      return res.json({ ...hit.value, cached: true, cachedAt: hit.cachedAt });
    }

    // Check Transitland first for stops within 500m of origin and destination
    const tlFrom = await fetchTransitland('/stops', { lat: fromLat, lon: fromLon, radius: 500, limit: 20 });
    const tlFromStops = tlFrom.ok ? mapTransitlandStops(tlFrom.data, fromLat, fromLon) : [];

    if (tlFrom.ok && tlFromStops.length > 0) {
      const tlTo = await fetchTransitland('/stops', { lat: toLat, lon: toLon, radius: 500, limit: 20 });
      const tlToStops = tlTo.ok ? mapTransitlandStops(tlTo.data, toLat, toLon) : [];
      const tlRoutesRes = await fetchTransitland('/routes', {
        lat: fromLat,
        lon: fromLon,
        radius: 500,
        limit: 30,
      });
      const tlRoutes = tlRoutesRes.ok ? mapTransitlandRoutes(tlRoutesRes.data) : [];

      const fromIds = new Set(tlFromStops.map((s) => s.id));
      const toIds = new Set(tlToStops.map((s) => s.id));
      const options: JourneyOption[] = [];

      for (const route of tlRoutes) {
        const stops = route.stops || [];
        const fIdx = stops.findIndex((s) => fromIds.has(s.id));
        const tIdx = stops.findIndex((s, i) => i > fIdx && toIds.has(s.id));
        if (fIdx !== -1 && tIdx !== -1 && tIdx > fIdx) {
          const fStop = tlFromStops.find((s) => s.id === stops[fIdx].id) || stops[fIdx];
          const tStop = tlToStops.find((s) => s.id === stops[tIdx].id) || stops[tIdx];
          const walkMeters = haversineMeters(fromLat, fromLon, fStop.lat, fStop.lon);
          const rideMeters = haversineMeters(fStop.lat, fStop.lon, tStop.lat, tStop.lon);
          const stopCount = tIdx - fIdx;
          options.push({
            id: `tl-${route.id}-${fStop.id}-${tStop.id}`,
            routeShortName: route.shortName,
            routeLongName: route.longName,
            operator: route.operator,
            fromStop: fStop,
            toStop: tStop,
            walkingDistanceMeters: walkMeters,
            walkingMinutes: Math.max(1, Math.round(walkMeters / 80)),
            stopCount,
            estimatedDurationMinutes: Math.max(4, Math.round((rideMeters / 1000 / 18) * 60 + stopCount * 0.5)),
            departureTimeLabel: 'Check stop departures',
            isScheduleExact: false,
            isLive: false,
            intermediateStops: stops.slice(fIdx, tIdx + 1),
            geometry: route.geometry,
            source: 'transitland',
          });
        }
      }

      const payload = {
        options,
        fromStops: tlFromStops,
        toStops: tlToStops,
        source: 'transitland' as const,
        transitlandStatus: tlFrom.status,
        requestUrl: tlRoutesRes.requestUrl,
        rawResponse: tlRoutesRes.data,
        fallbackUsed: false,
      };
      const cachedAt = setCached(cacheKey, payload);
      return res.json({ ...payload, cached: false, cachedAt });
    }

    // Overpass fallback: single combined query for stops within 500m of origin & destination + common bus routes
    const fallbackReason = !tlFrom.ok
      ? tlFrom.errorMessage
      : 'Transitland returned 0 stops within 500m in Chennai. Using OpenStreetMap Overpass MTC route matching.';

    const overpassJourneyQuery = `
[out:json][timeout:20];
(node["highway"="bus_stop"](around:500,${fromLat},${fromLon});node["public_transport"~"platform|stop_position"]["bus"="yes"](around:500,${fromLat},${fromLon});)->.fromStops;
(node["highway"="bus_stop"](around:500,${toLat},${toLon});node["public_transport"~"platform|stop_position"]["bus"="yes"](around:500,${toLat},${toLon});)->.toStops;
rel(bn.fromStops)["type"="route"]["route"="bus"]->.fromRels;
rel(bn.toStops)["type"="route"]["route"="bus"]->.toRels;
rel.fromRels.toRels->.commonRels;
.commonRels out body;
node(r.commonRels);out body;
.fromStops out body;
.toStops out body;
`.trim();

    const op = await fetchOverpass(overpassJourneyQuery);
    if (!op.ok || !op.data) {
      return res.status(op.status).json({
        error: op.errorMessage,
        source: 'overpass',
        transitlandStatus: tlFrom.status,
        transitlandMessage: fallbackReason,
        requestUrl: op.requestUrl,
        rawResponse: op.data,
        fallbackUsed: true,
        fallbackRawResponse: tlFrom.data,
      });
    }

    const elements = op.data.elements || [];
    const nodeMap = new Map<number, OverpassElement>();
    const relations: OverpassElement[] = [];

    for (const el of elements) {
      if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
        nodeMap.set(el.id, el);
      } else if (el.type === 'relation') {
        relations.push(el);
      }
    }

    // Identify stops within 500m of from/to using coordinates
    const fromStops: BusStop[] = [];
    const toStops: BusStop[] = [];
    const fromNodeIds = new Set<number>();
    const toNodeIds = new Set<number>();

    for (const node of nodeMap.values()) {
      const tags = node.tags || {};
      const isBusNode =
        tags.highway === 'bus_stop' ||
        (tags.public_transport && tags.bus === 'yes');
      if (!isBusNode) continue;

      const dFrom = haversineMeters(fromLat, fromLon, node.lat!, node.lon!);
      const dTo = haversineMeters(toLat, toLon, node.lat!, node.lon!);

      if (dFrom <= 500) {
        fromNodeIds.add(node.id);
        fromStops.push({
          id: `osm-${node.id}`,
          osmId: node.id,
          name: tags['name:en'] || tags.name || `Bus Stop #${node.id}`,
          tamilName: tags['name:ta'],
          lat: node.lat!,
          lon: node.lon!,
          distanceMeters: dFrom,
          source: 'overpass',
        });
      }
      if (dTo <= 500) {
        toNodeIds.add(node.id);
        toStops.push({
          id: `osm-${node.id}`,
          osmId: node.id,
          name: tags['name:en'] || tags.name || `Bus Stop #${node.id}`,
          tamilName: tags['name:ta'],
          lat: node.lat!,
          lon: node.lon!,
          distanceMeters: dTo,
          source: 'overpass',
        });
      }
    }

    fromStops.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    toStops.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));

    const options: JourneyOption[] = [];

    for (const rel of relations) {
      const members = rel.members || [];
      const orderedNodes: BusStop[] = [];
      let originIdx = -1;
      let destIdx = -1;

      for (const m of members) {
        if (m.type !== 'node') continue;
        const node = nodeMap.get(m.ref);
        if (!node || typeof node.lat !== 'number' || typeof node.lon !== 'number') continue;
        const tags = node.tags || {};
        const stopObj: BusStop = {
          id: `osm-${node.id}`,
          osmId: node.id,
          name: tags['name:en'] || tags.name || `Stop #${node.id}`,
          tamilName: tags['name:ta'],
          lat: node.lat,
          lon: node.lon,
          source: 'overpass',
        };
        const currentIdx = orderedNodes.length;
        orderedNodes.push(stopObj);

        if (originIdx === -1 && fromNodeIds.has(node.id)) {
          originIdx = currentIdx;
        }
        if (originIdx !== -1 && currentIdx > originIdx && toNodeIds.has(node.id)) {
          destIdx = currentIdx;
        }
      }

      if (originIdx !== -1 && destIdx !== -1 && destIdx > originIdx) {
        const slice = orderedNodes.slice(originIdx, destIdx + 1);
        const fStop = slice[0];
        const tStop = slice[slice.length - 1];
        const walkMeters = haversineMeters(fromLat, fromLon, fStop.lat, fStop.lon);

        let routeMeters = 0;
        for (let i = 1; i < slice.length; i++) {
          routeMeters += haversineMeters(slice[i - 1].lat, slice[i - 1].lon, slice[i].lat, slice[i].lon);
        }
        if (routeMeters === 0) {
          routeMeters = haversineMeters(fStop.lat, fStop.lon, tStop.lat, tStop.lon);
        }

        const stopCount = slice.length - 1;
        const estimatedDurationMinutes = Math.max(
          4,
          Math.round((routeMeters / 1000 / 18) * 60 + stopCount * 0.6)
        );
        const tags = rel.tags || {};
        const shortName = tags.ref || tags['name:en'] || tags.name || `OSM-${rel.id}`;

        options.push({
          id: `osm-${rel.id}-${fStop.id}-${tStop.id}`,
          routeShortName: shortName,
          routeLongName:
            tags.name ||
            (tags.from && tags.to ? `${shortName}: ${tags.from} → ${tags.to}` : `Bus Route ${shortName}`),
          operator: tags.operator || tags.network || 'MTC Chennai',
          fromStop: { ...fStop, distanceMeters: walkMeters },
          toStop: {
            ...tStop,
            distanceMeters: haversineMeters(toLat, toLon, tStop.lat, tStop.lon),
          },
          walkingDistanceMeters: walkMeters,
          walkingMinutes: Math.max(1, Math.round(walkMeters / 80)),
          stopCount,
          estimatedDurationMinutes,
          departureTimeLabel: 'Schedule unavailable (OSM route data)',
          isScheduleExact: false,
          isLive: false,
          intermediateStops: slice,
          geometry: slice.map((s): [number, number] => [s.lat, s.lon]),
          source: 'overpass',
        });
      }
    }

    options.sort((a, b) => a.estimatedDurationMinutes + a.walkingMinutes - (b.estimatedDurationMinutes + b.walkingMinutes));

    const payload = {
      options,
      fromStops,
      toStops,
      source: 'overpass' as const,
      transitlandStatus: tlFrom.status,
      transitlandMessage: fallbackReason,
      requestUrl: op.requestUrl,
      rawResponse: op.data,
      fallbackUsed: true,
      fallbackRawResponse: tlFrom.data,
    };
    const cachedAt = setCached(cacheKey, payload);
    return res.json({ ...payload, cached: false, cachedAt });
  });

  // Vite middleware (dev) or static dist serving (prod)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZTransit server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ZTransit server:', err);
  process.exit(1);
});
