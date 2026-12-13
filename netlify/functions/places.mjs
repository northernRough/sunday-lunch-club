// Address lookup for the pub forms.
//
// Proxies OpenStreetMap's Nominatim. It runs through a function rather than
// straight from the browser for two reasons: Nominatim's usage policy wants an
// identifying User-Agent, which a browser will not let us set, and doing it here
// lets us bias results towards the club's patch without the client knowing how.

// Roughly Winchester across to Guildford and down to Midhurst — the area the
// club actually drives to. Results outside it still appear, just lower down.
const BIAS_BOX = { left: -1.45, top: 51.45, right: -0.30, bottom: 50.85 };

const UA = "SundayLunchClub/1.0 (https://sunday-lunch-club.netlify.app)";

async function nominatim(params) {
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams(params);
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "en-GB" },
  });
  if (!res.ok) throw new Error(`Nominatim responded ${res.status}`);
  return res.json();
}

// Build the short "area" string that goes in the pub's area field,
// e.g. "Lower Bourne, Farnham" or "Otterbourne, Winchester".
function shortArea(place) {
  const a = place.address || {};
  const local = a.village || a.hamlet || a.suburb || a.neighbourhood || a.locality;
  const town = a.town || a.city || a.municipality;
  const parts = [local, town].filter(Boolean);
  // Deduplicate when the village and town resolve to the same name
  const unique = [...new Set(parts)];
  if (unique.length > 0) return unique.join(", ");
  return a.county || place.display_name.split(",").slice(1, 3).join(",").trim();
}

// The longer line shown in the picker so you can tell two "Royal Oak"s apart.
function label(place) {
  const bits = place.display_name.split(",").map((s) => s.trim());
  // Drop the postcode and country from the tail — they add length, not clarity
  const trimmed = bits.filter((b) => b !== "United Kingdom" && !/^[A-Z]{1,2}\d/.test(b));
  // The name is shown on its own line in the picker, so leave it out of the address
  const rest = place.name && trimmed[0] === place.name ? trimmed.slice(1) : trimmed;
  return rest.slice(0, 5).join(", ");
}

function normalise(place) {
  return {
    name: (place.name || place.display_name.split(",")[0] || "").trim(),
    label: label(place),
    area: shortArea(place),
    lat: place.lat,
    lon: place.lon,
  };
}

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const query = (body.query || "").trim();
  if (query.length < 3) return Response.json({ results: [] });

  const base = {
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "gb",
    limit: "8",
  };

  try {
    // Local first, then a wider sweep, so the club's patch floats to the top
    // but somewhere further afield is still reachable.
    const local = await nominatim({
      ...base,
      viewbox: `${BIAS_BOX.left},${BIAS_BOX.top},${BIAS_BOX.right},${BIAS_BOX.bottom}`,
      bounded: "1",
    });

    let wider = [];
    if (local.length < 6) {
      wider = await nominatim({ ...base, limit: "6" });
    }

    const seen = new Set();
    const results = [];
    for (const place of [...local, ...wider]) {
      const key = `${place.lat},${place.lon}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(normalise(place));
      if (results.length >= 8) break;
    }

    return Response.json({ results });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/places" };
