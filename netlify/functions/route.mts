/**
 * The airports a flight passes, in order, for /music-by-airplanes/.
 * Routes come from the volunteer-made VRS standing data (CC0), which adsb.lol
 * publishes as one static file per callsign. The CDN keeps each answer for a day.
 */

interface StandingRoute {
  _airports?: { location: string; name: string; lat: number; lon: number }[];
}

const DAY = 86400;

/** Answers with JSON that Netlify's CDN shares between all visitors */
const respond = (airports: unknown, seconds: number): Response =>
  Response.json(
    { airports },
    {
      headers: {
        "Cache-Control": "public, max-age=3600",
        "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${seconds}`,
      },
    },
  );

export default async (request: Request): Promise<Response> => {
  const callsign = new URL(request.url).pathname.split("/").pop() ?? "";
  // Airline callsigns only: three letters, then the flight
  if (!/^[A-Z]{3}[0-9][0-9A-Z]{0,4}$/.test(callsign)) return respond(null, DAY);
  try {
    const response = await fetch(
      `https://vrs-standing-data.adsb.lol/routes/${callsign.slice(0, 2)}/${callsign}.json`,
      {
        headers: { "User-Agent": "fridgren.se/music-by-airplanes" },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (response.status === 404) return respond(null, DAY);
    if (!response.ok) throw new Error(`Route data answered ${response.status}`);
    const { _airports: airports = [] } =
      (await response.json()) as StandingRoute;
    return respond(
      airports.map(({ location, name, lat, lon }) => ({
        city: location || name,
        lat,
        lon,
      })),
      DAY,
    );
  } catch (error) {
    console.error(error);
    return respond(null, 300);
  }
};

export const config = { path: "/api/route/:callsign" };
