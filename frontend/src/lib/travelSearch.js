// Links into the Travel search page (/search/:tripId), shared by the Budget and Itinerary pages.

// Budget category names (lower case) -> what to search for them
const SEARCHES = [
  { names: ["flights", "flight", "airfare"], type: "flights", label: "Find flights" },
  { names: ["accommodation", "accommodations", "hotel", "hotels", "lodging", "stays"], type: "hotels", label: "Find stays" },
  { names: ["food", "food & drink", "dining", "meals", "restaurants"], type: "restaurants", label: "Find places to eat" },
  { names: ["activities", "activity", "things to do", "tours"], type: "activities", label: "Find things to do" },
];

// { type, label } for a budget envelope, or null when search has nothing for it
// (Local transport, custom categories, the buffer)
export function searchForCategory(category) {
  const name = String(category || "").trim().toLowerCase();
  const match = SEARCHES.find((s) => s.names.includes(name));
  return match ? { type: match.type, label: match.label } : null;
}

// /search/12?type=activities&date=2027-06-03&from=itinerary
export function searchLink(tripId, { type, date, fromItinerary } = {}) {
  const params = new URLSearchParams();
  if (type) params.set("type", type);
  if (date) params.set("date", date);
  if (fromItinerary) params.set("from", "itinerary");
  const query = params.toString();
  return `/search/${tripId}${query ? `?${query}` : ""}`;
}

// ---------- Flights: destination airport and compare links ----------

// Main airports for common destinations, to pre-fill the flight "To" box. Matched against the
// trip's destination text; people can always type their own code(s).
const CITY_AIRPORTS = [
  ["kyoto", "KIX"], ["osaka", "KIX"], ["tokyo", "HND,NRT"], ["sapporo", "CTS"], ["okinawa", "OKA"],
  ["seoul", "ICN"], ["busan", "PUS"], ["taipei", "TPE"], ["hong kong", "HKG"], ["shanghai", "PVG"],
  ["beijing", "PEK"], ["bangkok", "BKK"], ["phuket", "HKT"], ["singapore", "SIN"], ["bali", "DPS"],
  ["manila", "MNL"], ["hanoi", "HAN"], ["ho chi minh", "SGN"], ["kuala lumpur", "KUL"], ["delhi", "DEL"],
  ["mumbai", "BOM"], ["dubai", "DXB"], ["istanbul", "IST"], ["london", "LHR,LGW"], ["paris", "CDG,ORY"],
  ["rome", "FCO"], ["milan", "MXP,LIN"], ["venice", "VCE"], ["florence", "FLR"], ["barcelona", "BCN"],
  ["madrid", "MAD"], ["lisbon", "LIS"], ["porto", "OPO"], ["amsterdam", "AMS"], ["berlin", "BER"],
  ["munich", "MUC"], ["vienna", "VIE"], ["prague", "PRG"], ["athens", "ATH"], ["dublin", "DUB"],
  ["reykjavik", "KEF"], ["marrakech", "RAK"], ["cairo", "CAI"], ["cape town", "CPT"], ["sydney", "SYD"],
  ["melbourne", "MEL"], ["auckland", "AKL"], ["toronto", "YYZ"], ["vancouver", "YVR"], ["montreal", "YUL"],
  ["mexico city", "MEX"], ["cancun", "CUN"], ["new york", "JFK,LGA,EWR"], ["los angeles", "LAX"],
  ["san francisco", "SFO"], ["las vegas", "LAS"], ["orlando", "MCO"], ["miami", "MIA"], ["denver", "DEN"],
  ["seattle", "SEA"], ["honolulu", "HNL"], ["maui", "OGG"], ["boston", "BOS"], ["chicago", "ORD,MDW"],
  ["washington", "DCA,IAD"], ["new orleans", "MSY"], ["nashville", "BNA"], ["austin", "AUS"],
  ["lima", "LIM"], ["bogota", "BOG"], ["rio de janeiro", "GIG"], ["buenos aires", "EZE"],
];

// "Kyoto, Japan" -> "KIX", or "" when we don't know it
export function airportsFor(destination) {
  const text = String(destination || "").toLowerCase();
  const match = CITY_AIRPORTS.find(([city]) => text.includes(city));
  return match ? match[1] : "";
}

// Search links on other sites for the same round trip, so people can compare prices.
// Uses the first airport of each list. Dates are "YYYY-MM-DD".
export function flightCompareLinks({ from, to, depart, ret, adults = 1 }) {
  const a = String(from || "").split(",")[0].toUpperCase();
  const b = String(to || "").split(",")[0].toUpperCase();
  if (!a || !b || !depart || !ret) return [];
  const short = (iso) => iso.slice(2).replace(/-/g, ""); // 2026-12-08 -> 261208
  const us = (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`; // 12/08/2026
  return [
    {
      label: "Kayak",
      href: `https://www.kayak.com/flights/${a}-${b}/${depart}/${ret}${adults > 1 ? `/${adults}adults` : ""}?sort=price_a`,
    },
    {
      label: "Skyscanner",
      href: `https://www.skyscanner.com/transport/flights/${a.toLowerCase()}/${b.toLowerCase()}/${short(depart)}/${short(ret)}/?adultsv2=${adults}&cabinclass=economy`,
    },
    {
      label: "Expedia",
      href:
        `https://www.expedia.com/Flights-Search?trip=roundtrip&leg1=from:${a},to:${b},departure:${us(depart)}TANYT` +
        `&leg2=from:${b},to:${a},departure:${us(ret)}TANYT&passengers=adults:${adults}&mode=search`,
    },
    {
      label: "Trip.com",
      href: `https://us.trip.com/flights/showfarefirst?dcity=${a.toLowerCase()}&acity=${b.toLowerCase()}&ddate=${depart}&rdate=${ret}&triptype=rt&class=y&quantity=${adults}`,
    },
  ];
}
