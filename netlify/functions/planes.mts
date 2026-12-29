/**
 * Live aircraft around Malmö for /music-by-airplanes/.
 * The CDN keeps each answer for 88 seconds, so adsb.lol gets about 982 requests a
 * day no matter how many are listening. The API key allows 1,000. Every deploy
 * empties the cache, which costs a request more.
 * Data: adsb.lol, Open Database License. ADSB_API_KEY is optional and raises the
 * daily quota from 500 requests.
 */

/** The fields used from the adsb.lol answer */
interface Aircraft {
  hex: string;
  flight?: string;
  category?: string;
  alt_baro?: number | "ground";
  gs?: number;
  track?: number;
  /** Degrees per second, only sent by some planes */
  track_rate?: number;
  baro_rate?: number;
  geom_rate?: number;
  lat?: number;
  lon?: number;
  seen_pos?: number;
}

const SOURCE = "https://api.adsb.lol/v2/point/55.605/13.0/81";

/** Answers with JSON that Netlify's CDN shares between all visitors */
const respond = (body: unknown, seconds: number): Response =>
  Response.json(body, {
    headers: {
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${seconds}`,
    },
  });

export default async (request: Request): Promise<Response> => {
  // Query strings and other methods get past the CDN's cache, and would let
  // anyone use up the daily quota
  if (request.method !== "GET" || new URL(request.url).search) {
    return new Response("Only GET without a query", { status: 400 });
  }
  try {
    const key = process.env.ADSB_API_KEY;
    const response = await fetch(SOURCE, {
      headers: {
        "User-Agent": "fridgren.se/music-by-airplanes",
        ...(key && { "x-api-key": key }),
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`adsb.lol answered ${response.status}`);

    const { ac, now } = (await response.json()) as {
      ac: Aircraft[];
      now: number;
    };
    const planes = ac.flatMap((plane) => {
      const { lat, lon, gs, track, alt_baro: altitude } = plane;
      if (
        typeof altitude !== "number" ||
        lat === undefined ||
        lon === undefined ||
        track === undefined ||
        gs === undefined ||
        gs < 30
      ) {
        return [];
      }
      // Light aircraft are often private and use their registration as callsign
      const light = !/^A[2-5]$/.test(plane.category ?? "");
      return {
        id: plane.hex,
        name: light ? "" : (plane.flight ?? "").trim(),
        category: plane.category ?? "",
        lat,
        lon,
        heading: track,
        speed: gs * 1.852,
        altitude: altitude * 0.3048,
        climb: plane.baro_rate ?? plane.geom_rate ?? 0,
        turn: plane.track_rate ?? null,
        time: now - (plane.seen_pos ?? 0) * 1000,
      };
    });
    return respond({ planes }, 88);
  } catch (error) {
    console.error(error);
    // Cached as well, so a failing source is left alone for a while
    return respond({ planes: null }, 88);
  }
};

export const config = { path: "/api/planes" };
