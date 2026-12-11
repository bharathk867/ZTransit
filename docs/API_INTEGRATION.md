# ZTransit – External API Integration Reference

ZTransit integrates three real third-party APIs through a server-side Express proxy (`server.ts`) and a typed frontend service layer (`src/services/transitService.ts`). All responses are cached in memory for **5 minutes** on both the server and the client to protect free-tier quotas.

---

## 1. Transitland REST API v2

- **Purpose**: Primary source for structured GTFS stops, bus routes, route geometries, upcoming stop departures, and GTFS-RT real-time vehicle predictions.
- **Base URL**: `https://transit.land/api/v2/rest`
- **Authentication Method**: API key (`TRANSITLAND_API_KEY`) read from server environment variables and appended server-side as the `apikey` query parameter. Keys are never sent to the browser and are redacted in all UI debug panels.

### Endpoints & Request Parameters

1. **Nearby Stops** (`GET /stops`)
   - `lat` (number): Latitude (e.g., `13.0827`)
   - `lon` (number): Longitude (e.g., `80.2707`)
   - `radius` (number): Search radius in meters (`100`–`3000`)
   - `limit` (number): Maximum stops returned
   - `apikey` (string): Transitland API key

2. **Route Search & Detail** (`GET /routes`, `GET /routes/{route_key}`)
   - `search` (string): Route short name or corridor name
   - `lat`, `lon`, `radius`: Bounding area around Chennai (`13.0827, 80.2707`, `radius=25000`)
   - `include_geometry=true`: Returns GeoJSON line geometry on detail requests
   - `apikey` (string): Transitland API key

3. **Stop Departures** (`GET /stops/{stop_key}/departures`)
   - `stop_key` (path): Transitland Onestop ID
   - `next` (number): Lookahead window in seconds (e.g., `3600`)
   - `apikey` (string): Transitland API key

### Sample Request

```bash
curl "https://transit.land/api/v2/rest/stops?lat=13.0827&lon=80.2707&radius=1000&limit=20&apikey=YOUR_KEY"
```

### Trimmed Real Response

Unauthenticated / missing-key probe observed against `https://transit.land/api/v2/rest/stops?lat=13.0827&lon=80.2707&radius=500`:

```json
{
  "error": "Unauthorized"
}
```

Authenticated `GET /stops` response structure:

```json
{
  "stops": [
    {
      "id": 12345,
      "onestop_id": "s-tdr1y...-chennaicentral",
      "stop_name": "Chennai Central",
      "geometry": {
        "type": "Point",
        "coordinates": [80.2718576, 13.0812612]
      },
      "route_stops": [
        {
          "route": {
            "route_short_name": "15B"
          }
        }
      ]
    }
  ]
}
```

### Response Transformation

- `mapTransitlandStops` extracts `[lon, lat]` from GeoJSON `geometry.coordinates`, normalizes `onestop_id`, computes Haversine `distanceMeters` from the query point, and collects unique `routesServed`.
- `mapTransitlandRoutes` normalizes `route_short_name`, `route_long_name`, `agency.agency_name`, `route_color`, and GeoJSON `LineString` / `MultiLineString` coordinates to Leaflet `[lat, lon]` tuples.
- `/api/stops/departures` checks `departure.estimated`, `arrival.estimated`, `vehicle`, and `real_time === true` to set `isLive`. The UI renders a `LIVE` badge strictly when `isLive` is `true`, otherwise displaying `"Live tracking not available for this route"`.

### Rate Limits & Error Handling

- Free-tier Transitland keys enforce per-minute and monthly request limits (`429 Too Many Requests`).
- `401 Unauthorized` (missing or invalid key), `429`, `5xx`, network timeouts (10s), or empty Chennai results trigger an explicit user notice and automatic fallback to OpenStreetMap Overpass without fabricating data.

### Attribution

- Required footer link: [Powered by Transitland](https://www.transit.land/terms).

---

## 2. OpenStreetMap Nominatim Search API

- **Purpose**: Forward geocoding and place autocomplete suggestions biased to Chennai, India.
- **Base URL**: `https://nominatim.openstreetmap.org/search`
- **Authentication Method**: None required; requires a descriptive `User-Agent` header (`ZTransit-Chennai/1.0`).

### Request Parameters

- `q`: Place query string (automatically suffixed with `, Chennai` if not present)
- `format=jsonv2`: JSON v2 output format
- `addressdetails=1`: Structured address breakdown
- `limit=6`: Up to 6 autocomplete candidates
- `countrycodes=in`: Restrict to India
- `viewbox=80.02,13.28,80.36,12.80`: Greater Chennai bounding bias

### Sample Request

```bash
curl -A "ZTransit-Chennai/1.0 (https://transit.land; contact@ztransit.local)" \
  "https://nominatim.openstreetmap.org/search?q=Chennai+Central&format=jsonv2&limit=2&countrycodes=in"
```

### Trimmed Real Response

```json
[
  {
    "place_id": 251608615,
    "licence": "Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright",
    "osm_type": "node",
    "osm_id": 2481969291,
    "lat": "13.0824232",
    "lon": "80.2759622",
    "category": "railway",
    "type": "station",
    "name": "Puratchi Thalaivar Dr. M. G. Ramachandran Central",
    "display_name": "Puratchi Thalaivar Dr. M. G. Ramachandran Central, pathway, Evening Bazaar, Ward 59, Zone 5 Royapuram, Chennai, Chennai Metropolitan Area, Chennai District, Tamil Nadu, 524344, India"
  }
]
```

### Response Transformation

- Converts `lat`/`lon` strings to finite numbers, picks `name` (falling back to the leading segment of `display_name`), and returns `PlaceSuggestion[]`.

### Rate Limits & Error Handling

- **Strict 1 request/second**: `server.ts` serializes all Nominatim calls through `scheduleNominatim()` with a `1050 ms` minimum interval, paired with 450 ms client-side input debouncing and 5-minute caching.
- `429` and network failures return structured JSON errors displayed inline under the search field.

### Attribution

- `Map & geocoding © OpenStreetMap contributors` (ODbL 1.0).

---

## 3. OpenStreetMap Overpass API (Fallback)

- **Purpose**: Fallback data provider when Transitland returns `401`, `429`, or `0` stops/routes for Chennai. Provides genuine Chennai MTC bus stops (`highway=bus_stop`), bus route relations (`type=route`, `route=bus`), route way geometries, and direct stop-to-stop journey matching.
- **Base URL**: `https://overpass.openstreetmap.fr/api/interpreter` (with fallback to `https://overpass-api.de/api/interpreter`)
- **Authentication Method**: None required; sends descriptive `User-Agent` and `POST` `application/x-www-form-urlencoded` body (`data=...`).

### Request Parameters

- `data`: Overpass QL query string (sanitized server-side to strip special characters from user search input).

### Sample Request

```bash
curl -A "ZTransit-Chennai/1.0" -X POST "https://overpass.openstreetmap.fr/api/interpreter" \
  --data-urlencode 'data=[out:json][timeout:15];node["highway"="bus_stop"](around:600,13.0827,80.2707);out body 3;'
```

### Trimmed Real Response

```json
{
  "version": 0.6,
  "generator": "Overpass API 0.7.62.7 375dc00a",
  "elements": [
    {
      "type": "node",
      "id": 303284248,
      "lat": 13.0812612,
      "lon": 80.2718576,
      "tags": {
        "bus": "yes",
        "highway": "bus_stop",
        "name": "Ripon Building",
        "name:ta": "ரிப்பன் கட்டிடம்",
        "public_transport": "platform"
      }
    }
  ]
}
```

### Response Transformation

- `mapOverpassStops`: Deduplicates OSM nodes, prefers `tags['name:en'] || tags.name`, preserves Tamil label `tags['name:ta']`, extracts `route_ref`, and computes Haversine `distanceMeters`.
- `mapOverpassRoutes`: Maps OSM `relation` tags (`ref`, `name`, `from`, `to`, `operator`, `network`).
- Route details reconstruct ordered stop lists and road polylines from relation `node` and `way` members.
- Journey planner performs set intersection (`rel(bn.fromStops)` ∩ `rel(bn.toStops)`), verifies origin stop precedes destination stop in the relation member order, and computes walking distance, stop count, and distance-based estimated travel duration.

### Rate Limits & Error Handling

- Minimal single-query design per action + 5-minute server & client cache.
- Handles `429`, timeouts (18s), and Overpass JSON `{ "error": "..." }` payloads by failing over across configured Overpass endpoints and surfacing clear errors to the UI.

### Attribution

- `Map & geocoding © OpenStreetMap contributors` (ODbL 1.0).
