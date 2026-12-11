# ZTransit – Public Transport Assistant (Chennai)

ZTransit is a mobile-first Chennai public transit assistant built with **React**, **TypeScript**, **Tailwind CSS**, **Leaflet**, and an **Express** API proxy. It integrates **Transitland REST API v2**, **OpenStreetMap Nominatim**, and the **OpenStreetMap Overpass API** using real third-party data with zero mocked or hard-coded transit records.

## Key Features

- **API Health Check**: Live connectivity probe near Chennai Central (`13.0827, 80.2707`) displaying Transitland v2 status, Overpass fallback status, and raw JSON payloads.
- **Place Search & Autocomplete**: Nominatim-powered search biased to Greater Chennai and serialized at 1 request/second.
- **Nearby Bus Stops**: Interactive Leaflet map markers, selectable radius (`300m`–`2km`), and browser geolocation (`Use my location`).
- **Route Explorer**: Search Chennai MTC bus routes by number or corridor name and visualize route geometry and ordered stops on the map.
- **Departures & Live Tracking**: Displays upcoming departures from Transitland and shows a `LIVE` badge **only** when real-time data is present; otherwise explicitly notes `"Live tracking not available for this route"`.
- **Direct Journey Planner**: Geocodes Origin and Destination, locates stops within `500m` of each, matches direct bus routes serving origin before destination, and displays walking distance, stop count, departure label, and estimated duration.
- **Collapsible API Response Panel**: Inspect the redacted request URL and raw JSON returned for every feature.
- **Light & Dark Theme**: Accessible dual-theme interface with persistent preference.

## Setup & Environment Variables

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (copy `.env.example` or set via Secrets):
   - `TRANSITLAND_API_KEY`: Your Transitland REST API v2 key (kept strictly server-side in `server.ts`).
   - `PORT`: Optional server port (defaults to `3000`).

3. Run in development mode (Express API proxy + Vite middleware on port 3000):
   ```bash
   npm run dev
   ```

4. Build and run in production:
   ```bash
   npm run build
   npm start
   ```

## Architecture

- `server.ts`: Express API proxy (`/api/health`, `/api/geocode`, `/api/stops/nearby`, `/api/routes/search`, `/api/routes/detail`, `/api/stops/departures`, `/api/journey`), 5-minute TTL memory cache, and Nominatim 1 req/sec rate limiter.
- `src/services/transitService.ts`: Dedicated frontend service layer with 5-minute client-side caching and structured error handling (`401`, `429`, network errors, empty states).
- `docs/API_INTEGRATION.md`: Detailed request/response documentation and real trimmed response examples.
- `postman/ZTransit.postman_collection.json`: Ready-to-import Postman collection with `{{baseUrl}}` and `{{apikey}}` variables.

## Known Limitations

- **Transitland Chennai Coverage / Key Availability**: If `TRANSITLAND_API_KEY` is missing/invalid (`401`) or Transitland has no active Chennai GTFS feed (`0` stops), ZTransit displays the status transparently and switches to OpenStreetMap Overpass for stops and MTC bus routes.
- **Real-Time & Scheduled Departures**: OpenStreetMap Overpass maps stop locations and bus route relations but does not contain live GTFS-RT feeds or timetable schedules. When operating on Overpass fallback data, departures display verified routes serving the stop along with `"Live tracking not available for this route"`.
- **Direct Routes Only**: The Journey Planner finds direct single-bus connections between stops within 500 m of origin and destination; multi-bus transfers are not calculated.
- **Nominatim Rate Limit**: Public Nominatim usage is throttled server-side to 1 request per second.
