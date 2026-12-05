import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, BedDouble, CalendarDays, Check, ExternalLink, Info, Plane, Plus, RefreshCw, Search, Sparkles, Star, Ticket,
  UtensilsCrossed,
} from "lucide-react";
import Sidebar from "../components/Sidebar";
import { addSearchItem, getHotelPrices, getSearchProvider, listTrips, searchTravel } from "../api/api";
import { canEditTrip } from "../lib/tripPermissions";
import { todayIso } from "../lib/formatDate";
import { daysBetween, shortDate } from "../lib/tripMoney";
import { airportsFor, flightCompareLinks, searchLink } from "../lib/travelSearch";
import "../styles/Dashboard.css";
import "../styles/BudgetPages.css";
import "../styles/TravelSearch.css";

// Travel search: /search or /search/:tripId?type=flights|hotels|restaurants|activities
// Flights and hotels come from Google Flights / Google Hotels with exact prices; the page shows 5 at a
// time ("Show 5 more"). Restaurants and things to do are found by AI with a web search: the top 5
// with links and estimated prices, and "Show 5 new" asks for different ones.
// Optional ?date=YYYY-MM-DD pre-fills the day, and ?from=itinerary shows a way back to the
// itinerary (the "Add from search" button on an itinerary day links here).

const SEARCH_TYPES = [
  { key: "flights", label: "Flights", Icon: Plane, category: "Flights" },
  { key: "hotels", label: "Stays", Icon: BedDouble, category: "Accommodation" },
  { key: "restaurants", label: "Food", Icon: UtensilsCrossed, category: "Food" },
  { key: "activities", label: "Things to do", Icon: Ticket, category: "Activities" },
];

const ORIGIN_KEY = "tripbudget.search.origin";
const PAGE = 5;

function rememberedOrigin() {
  try {
    return localStorage.getItem(ORIGIN_KEY) || "";
  } catch {
    return "";
  }
}

function rememberOrigin(code) {
  try {
    localStorage.setItem(ORIGIN_KEY, code);
  } catch {
    // Storage can be off (private mode); the field just starts empty next time
  }
}

// "15:00:00" -> "3:00 PM"
function clock(value) {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

// Exact money in the trip's currency (JPY and KRW have no decimals; Intl knows that)
function price(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(n);
}

// The empty filter form for a type, with the day from the itinerary when there is one
function emptyFilters(type, date, destination) {
  switch (type) {
    case "flights":
      return {
        origin: rememberedOrigin(),
        to: airportsFor(destination),
        departDate: "",
        returnDate: "",
        maxPrice: "",
        sort: "",
      };
    case "hotels":
      return { checkIn: date || "", checkOut: "", minRating: "", maxPrice: "", sort: "" };
    case "restaurants":
      return { date: date || "", cuisine: "", priceLevel: "", minRating: "", maxPrice: "", sort: "" };
    default:
      return { date: date || "", keyword: "", minRating: "", maxPrice: "", sort: "" };
  }
}

// Plain-language problems with the filters, checked before asking the server
function filterProblem(type, f) {
  if (type === "flights" && !/^[A-Za-z]{3}$/.test(f.origin.trim())) {
    return "Enter the 3-letter code of the airport you're flying from, like ORD.";
  }
  if (type === "flights" && !/^[A-Za-z]{3}(\s*,\s*[A-Za-z]{3}){0,2}$/.test(f.to.trim())) {
    return "Enter the airport you're flying to, like KIX (or up to 3, like HND,NRT).";
  }
  if (type === "flights" && f.departDate && f.returnDate && f.returnDate < f.departDate) {
    return "The return date can't be before the departure date.";
  }
  if (type === "hotels" && f.checkIn && f.checkOut && f.checkOut <= f.checkIn) {
    return "Check out must be at least one night after check in.";
  }
  if (f.maxPrice !== "" && !(Number(f.maxPrice) > 0)) {
    return "Max price must be more than 0.";
  }
  return "";
}

function requestFilters(type, f) {
  const clean = { ...f, limit: 20 };
  if (type === "flights") {
    clean.origin = f.origin.trim().toUpperCase();
    clean.to = f.to.replace(/\s+/g, "").toUpperCase();
  }
  return clean;
}

// The day number of a date in the trip ("Day 3")
function dayNumber(trip, iso) {
  return daysBetween(trip.startDate, iso) + 1;
}

// ---------- one result ----------

function ResultFacts({ result }) {
  const d = result.details || {};
  const facts = [];

  if (result.type === "FLIGHT") {
    const stops = Number(d.stops);
    facts.push(
      d.outboundFlight && d.outboundFlight !== d.airline && d.outboundFlight !== result.name && d.outboundFlight,
      Number.isFinite(stops) && (stops === 0 ? "Nonstop" : `${stops} ${stops === 1 ? "stop" : "stops"}`),
      d.durationText ? `${d.durationText} there` : d.durationHours && `${d.durationHours}h each way`,
      d.cabin || (d.priceSource === "google_flights" && "Economy"),
    );
  } else if (result.type === "HOTEL") {
    facts.push(
      d.stars && `${d.stars}-star`,
      d.kind && d.kind.toLowerCase() !== "hotel" && d.kind,
      d.breakfastIncluded === "true" && "Breakfast included",
      d.reviews && `${Number(d.reviews).toLocaleString("en-US")} reviews`,
    );
  } else if (result.type === "RESTAURANT") {
    facts.push(d.cuisine, d.priceLevel, d.meal);
  } else {
    facts.push(d.kind, d.durationHours && `About ${d.durationHours}h`);
  }

  return (
    <>
      <ul className="ts-facts">
        {facts.filter(Boolean).map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      {d.layovers && <p className="ts-subline">Layover: {d.layovers}</p>}
      {d.siteRates && <p className="ts-subline">Per night on other sites: {d.siteRates}</p>}
    </>
  );
}

function ResultWhen({ result }) {
  if (result.type === "FLIGHT") {
    return (
      <div className="ts-when ts-when-flight">
        <span>
          <strong>Out</strong> {shortDate(result.date)}
          {result.startTime &&
            ` · ${clock(result.startTime)} → ${
              result.endTime
                ? clock(result.endTime)
                : result.details?.arrivesDate
                  ? `arrives ${shortDate(result.details.arrivesDate)}`
                  : "next day"
            }`}
        </span>
        {result.endDate && (
          <span>
            <strong>Back</strong> {shortDate(result.endDate)}
            {result.returnStartTime
              ? ` · ${clock(result.returnStartTime)} → ${result.returnEndTime ? clock(result.returnEndTime) : "next day"}`
              : result.details?.priceSource === "google_flights" && " · choose your return flight on Google Flights"}
          </span>
        )}
      </div>
    );
  }
  if (result.type === "HOTEL") {
    return (
      <div className="ts-when">
        <span>
          {shortDate(result.date)} → {shortDate(result.endDate)}
          {result.startTime && ` · check in from ${clock(result.startTime)}`}
        </span>
      </div>
    );
  }
  return (
    <div className="ts-when">
      <span>
        {shortDate(result.date)}
        {result.startTime && ` · ${clock(result.startTime)}`}
        {result.endTime && `–${clock(result.endTime)}`}
      </span>
    </div>
  );
}

// Links out: the page the AI found it on, plus a booking or map search to compare
function ResultLinks({ result, travelers }) {
  const d = result.details || {};
  const links = [];
  if (d.url) {
    const label =
      d.priceSource === "google_flights"
        ? "Open on Google Flights"
        : d.websiteName
          ? `Hotel website (${d.websiteName})`
          : d.source
            ? `View on ${d.source}`
            : "View website";
    links.push({ href: d.url, label });
  }
  if (d.bookingSearchUrl) {
    links.push({
      href: d.bookingSearchUrl,
      label: result.type === "FLIGHT" ? "Compare on Google Flights" : "Check dates on Booking.com",
    });
  }
  if (d.mapsUrl) links.push({ href: d.mapsUrl, label: "Map" });
  // Same round trip on other sites, to compare prices
  const compare =
    result.type === "FLIGHT"
      ? flightCompareLinks({ from: d.from, to: d.to, depart: result.date, ret: result.endDate, adults: travelers })
      : [];
  if (links.length === 0 && compare.length === 0) return null;

  return (
    <div className="ts-links">
      {links.map((link) => (
        <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">
          {link.label} <ExternalLink size={13} aria-hidden="true" />
        </a>
      ))}
      {compare.length > 0 && (
        <span className="ts-compare">
          Compare:{" "}
          {compare.map((link) => (
            <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label}
            </a>
          ))}
        </span>
      )}
    </div>
  );
}

// Every booking site's price for one Google hotel, opened from the card
function HotelSitePrices({ tripId, result }) {
  const [state, setState] = useState({ loading: true, data: null, error: "" });

  useEffect(() => {
    let cancelled = false;
    getHotelPrices(tripId, result.itemId)
      .then((data) => !cancelled && setState({ loading: false, data, error: "" }))
      .catch((err) => !cancelled && setState({ loading: false, data: null, error: err.message || "Couldn't load prices." }));
    return () => {
      cancelled = true;
    };
  }, [tripId, result.itemId]);

  if (state.loading) return <p className="ts-subline" role="status">Getting every site's price from Google...</p>;
  if (state.error) return <p className="ts-card-error" role="alert">{state.error}</p>;
  const { prices, nights } = state.data;
  if (!prices.length) return <p className="ts-subline">Google doesn't list other sites for these dates.</p>;

  return (
    <div className="ts-sites">
      <p className="ts-sites-head">
        Prices for 1 room, 2 adults, {nights} {nights === 1 ? "night" : "nights"} (USD, from Google Hotels)
      </p>
      <ul>
        {prices.map((p) => (
          <li key={p.source} className={p.official ? "is-official" : ""}>
            <span className="ts-site-name">
              {p.source}
              {p.official && <em>Official site</em>}
            </span>
            <span className="ts-site-price tb-num">
              {p.nightly != null && <>{price(p.nightly, "USD")}<small>/night</small></>}
            </span>
            <span className="ts-site-total tb-num">{p.total != null && `${price(p.total, "USD")} total`}</span>
            <span className="ts-site-notes">
              {[
                p.taxesIncluded === true && "Taxes included",
                p.taxesIncluded === false && "Before taxes",
                p.freeCancellation && "Free cancellation",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {p.link ? (
              <a href={p.link} target="_blank" rel="noopener noreferrer">
                Visit <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultCard({ result, tripId, canEdit, travelers, adding, onAdd }) {
  const [showSites, setShowSites] = useState(false);
  const [toBudget, setToBudget] = useState(true);
  // AI results (food, things to do) are estimates from the web; Google flight and hotel prices are exact
  const estimated = result.details?.priceSource === "ai_estimate";
  // AI results can have a lower "from" price (in USD, like originalUnitPrice); the budget uses the usual price
  const fromUsd = Number(result.details?.priceFromUsd);
  const fromPrice =
    estimated && fromUsd > 0 && Number(result.originalUnitPrice) > 0
      ? (Number(result.unitPrice) * fromUsd) / Number(result.originalUnitPrice)
      : null;
  const [error, setError] = useState("");
  const type = SEARCH_TYPES.find((t) => t.category === result.budgetCategory) || SEARCH_TYPES[3];
  const Icon = type.Icon;

  async function add() {
    setError("");
    const problem = await onAdd(result, toBudget);
    if (problem) setError(problem);
  }

  return (
    <li className={`ts-result${result.alreadyAdded ? " is-added" : ""}`} data-category={result.budgetCategory}>
      <span className="ts-result-icon" aria-hidden="true">
        <Icon size={20} />
      </span>

      <div className="ts-result-main">
        <div className="ts-result-title">
          <h3>{result.name}</h3>
          {result.rating != null && (
            <span className="ts-rating" aria-label={`Rated ${result.rating} out of 5`}>
              <Star size={13} aria-hidden="true" /> {Number(result.rating).toFixed(1)}
            </span>
          )}
        </div>
        {result.location && <p className="ts-location">{result.location}</p>}
        {result.details?.summary && <p className="ts-summary">{result.details.summary}</p>}
        <ResultWhen result={result} />
        <ResultFacts result={result} />
        <ResultLinks result={result} travelers={travelers} />
        {result.type === "HOTEL" && result.details?.propertyToken && (
          <>
            <button type="button" className="ts-sites-toggle" onClick={() => setShowSites((v) => !v)} aria-expanded={showSites}>
              {showSites ? "Hide prices by site" : "Compare prices by site"}
            </button>
            {showSites && <HotelSitePrices tripId={tripId} result={result} />}
          </>
        )}
      </div>

      <div className="ts-result-side">
        <div className="ts-price">
          {fromPrice != null ? (
            <strong className="tb-num">
              <span className="ts-approx">From </span>
              {price(fromPrice, result.currency)}
            </strong>
          ) : (
            <strong className="tb-num">
              {estimated && <span className="ts-approx" aria-label="about">≈ </span>}
              {price(result.unitPrice, result.currency)}
            </strong>
          )}
          <span>
            {result.priceBasisLabel}
            {result.details?.stayTotalUsd && result.details?.priceSource === "google_hotels" && " (average)"}
          </span>
          {fromPrice != null && (
            <span className="ts-usual">Usually about {price(result.unitPrice, result.currency)}</span>
          )}
          <small>
            {estimated ? "Budget " : ""}
            {price(result.estimatedTotal, result.currency)} total
            {result.type !== "HOTEL" && result.quantity > 1 && ` for ${result.quantityDescription || `${travelers} travelers`}`}
            {result.type === "HOTEL" && ` · ${result.quantityDescription}`}
          </small>
          {result.details?.priceDatesMatch === "false" && (
            <small className="ts-price-warn">Estimated for your dates, not quoted</small>
          )}
          {result.details?.priceNote && (
            <small className="ts-price-note">{estimated ? "Source: " : ""}{result.details.priceNote}</small>
          )}
          {result.currency !== result.originalCurrency && result.originalCurrency && !estimated && (
            <small className="ts-price-note">
              {price(result.originalUnitPrice, result.originalCurrency)} on Google, converted to {result.currency}
            </small>
          )}
        </div>

        {result.alreadyAdded ? (
          <span className="ts-added">
            <Check size={16} aria-hidden="true" /> In your itinerary
          </span>
        ) : canEdit ? (
          <div className="ts-add">
            <label className="ts-budget-check">
              <input type="checkbox" checked={toBudget} onChange={(e) => setToBudget(e.target.checked)} />
              Add to the {result.budgetCategory} budget
            </label>
            <button type="button" className="tb-btn tb-btn-primary" disabled={adding} onClick={add}>
              <Plus size={16} aria-hidden="true" /> {adding ? "Adding..." : "Add to itinerary"}
            </button>
          </div>
        ) : null}
        {error && <p role="alert" className="ts-card-error">{error}</p>}
      </div>
    </li>
  );
}

// ---------- filters ----------

function TripDateInput({ label, value, onChange, trip }) {
  return (
    <label className="tb-field ts-field">
      {label}
      <input
        type="date"
        className="tb-input"
        min={trip.startDate}
        max={trip.endDate}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Filters({ type, trip, filters, setField }) {
  const rating = (
    <label className="tb-field ts-field">
      Rating
      <select className="tb-input" value={filters.minRating} onChange={(e) => setField("minRating", e.target.value)}>
        <option value="">Any</option>
        <option value="3">3+</option>
        <option value="4">4+</option>
        <option value="4.5">4.5+</option>
      </select>
    </label>
  );

  return (
    <>
      {type === "flights" && (
        <>
          <label className="tb-field ts-field ts-field-code">
            From
            <input
              className="tb-input"
              value={filters.origin}
              maxLength={3}
              placeholder="ORD"
              autoCapitalize="characters"
              onChange={(e) => setField("origin", e.target.value.toUpperCase())}
            />
          </label>
          <label className="tb-field ts-field ts-field-code ts-field-to">
            To
            <input
              className="tb-input"
              value={filters.to}
              maxLength={11}
              placeholder="KIX"
              autoCapitalize="characters"
              title="Airport code, or up to 3 separated by commas"
              onChange={(e) => setField("to", e.target.value.toUpperCase())}
            />
          </label>
          <TripDateInput label="Depart" value={filters.departDate} onChange={(v) => setField("departDate", v)} trip={trip} />
          <TripDateInput label="Return" value={filters.returnDate} onChange={(v) => setField("returnDate", v)} trip={trip} />
        </>
      )}
      {type === "hotels" && (
        <>
          <TripDateInput label="Check in" value={filters.checkIn} onChange={(v) => setField("checkIn", v)} trip={trip} />
          <TripDateInput label="Check out" value={filters.checkOut} onChange={(v) => setField("checkOut", v)} trip={trip} />
          {rating}
        </>
      )}
      {type === "restaurants" && (
        <>
          <TripDateInput label="Day" value={filters.date} onChange={(v) => setField("date", v)} trip={trip} />
          <label className="tb-field ts-field">
            Cuisine
            <input
              className="tb-input"
              value={filters.cuisine}
              maxLength={50}
              placeholder="Any"
              onChange={(e) => setField("cuisine", e.target.value)}
            />
          </label>
          <label className="tb-field ts-field">
            Price
            <select className="tb-input" value={filters.priceLevel} onChange={(e) => setField("priceLevel", e.target.value)}>
              <option value="">Any</option>
              <option value="1">$</option>
              <option value="2">$$</option>
              <option value="3">$$$</option>
              <option value="4">$$$$</option>
            </select>
          </label>
          {rating}
        </>
      )}
      {type === "activities" && (
        <>
          <TripDateInput label="Day" value={filters.date} onChange={(v) => setField("date", v)} trip={trip} />
          <label className="tb-field ts-field">
            Looking for
            <input
              className="tb-input"
              value={filters.keyword}
              maxLength={50}
              placeholder="Museum, food tour..."
              onChange={(e) => setField("keyword", e.target.value)}
            />
          </label>
          {rating}
        </>
      )}
      <label className="tb-field ts-field ts-field-price">
        Max price ({trip.currency})
        <input
          type="number"
          min="0"
          inputMode="decimal"
          className="tb-input"
          value={filters.maxPrice}
          placeholder="No limit"
          onChange={(e) => setField("maxPrice", e.target.value)}
        />
      </label>
      <label className="tb-field ts-field">
        Sort
        <select className="tb-input" value={filters.sort} onChange={(e) => setField("sort", e.target.value)}>
          <option value="">Best match</option>
          <option value="price">Lowest price</option>
          <option value="rating">Highest rated</option>
        </select>
      </label>
    </>
  );
}

// ---------- one trip + one type (remounted when either changes) ----------

function SearchPanel({ trip, type, initialDate, fromItinerary }) {
  const canEdit = canEditTrip(trip);
  const [filters, setFilters] = useState(() => emptyFilters(type, initialDate, trip.destination));
  // Google results come all at once; show them 5 at a time
  const [visible, setVisible] = useState(PAGE);
  const [formError, setFormError] = useState("");
  // The search to run. Nothing runs until Search is pressed: each AI search costs a little and
  // takes a while. The backend remembers a search for 30 minutes, so repeating one is free.
  const [request, setRequest] = useState(null);
  // Names shown since the last Search, so "Show 5 new" doesn't repeat them
  const [shown, setShown] = useState([]);
  // { request, data, error } for the last search that finished
  const [outcome, setOutcome] = useState({ request: null, data: null, error: "" });
  const [addingId, setAddingId] = useState("");
  const [added, setAdded] = useState(null);

  const loading = request !== null && outcome.request !== request;

  useEffect(() => {
    if (!request) return undefined;
    let cancelled = false;
    searchTravel(trip.id, type, request)
      .then((data) => {
        if (cancelled) return;
        setOutcome({ request, data, error: "" });
        setShown((names) => [...new Set([...names, ...(data.results || []).map((r) => r.name)])]);
      })
      .catch((err) => !cancelled && setOutcome({ request, data: null, error: err.message || "Search failed." }));
    return () => {
      cancelled = true;
    };
  }, [request, trip.id, type]);

  function setField(field, value) {
    setFilters((f) => ({ ...f, [field]: value }));
    setFormError("");
  }

  function runSearch(e) {
    e.preventDefault();
    const problem = filterProblem(type, filters);
    if (problem) return setFormError(problem);
    if (type === "flights") rememberOrigin(filters.origin.trim().toUpperCase());
    setAdded(null);
    setShown([]);
    setVisible(PAGE);
    setRequest(requestFilters(type, filters));
  }

  // Same filters, leaving out everything shown so far
  function showNew() {
    if (!request) return;
    setAdded(null);
    setVisible(PAGE);
    setRequest({ ...request, exclude: shown.slice(-30) });
  }

  // Returns an error message for the card, or "" when it worked
  async function addResult(result, updateBudget) {
    setAddingId(result.itemId);
    try {
      const response = await addSearchItem(trip.id, { itemId: result.itemId, updateBudget });
      // Mark it added in the list, using the price that was actually saved
      setOutcome((o) => ({
        ...o,
        data: o.data && {
          ...o.data,
          results: o.data.results.map((r) =>
            r.itemId === result.itemId ? { ...r, ...(response?.item || {}), itemId: r.itemId, alreadyAdded: true } : r
          ),
        },
      }));
      setAdded({
        result: response?.item || result,
        activities: response?.activities || [],
        budgetChange: response?.budgetChange || null,
      });
      return "";
    } catch (err) {
      if (err.status === 400) return `${err.message} Try searching again.`;
      return err.message || "Couldn't add this.";
    } finally {
      setAddingId("");
    }
  }

  const results = outcome.request === request ? outcome.data?.results || [] : [];
  const searchError = outcome.request === request ? outcome.error : "";
  const typeInfo = SEARCH_TYPES.find((t) => t.key === type);
  // AI-found results (food, things to do) can ask for 5 different ones
  const aiResults = results.some((r) => r.details?.priceSource === "ai_estimate");

  return (
    <div className="ts-panel">
      <form className="ts-filters" onSubmit={runSearch} noValidate>
        <Filters type={type} trip={trip} filters={filters} setField={setField} />
        <button type="submit" className="tb-btn tb-btn-accent ts-search-btn" disabled={loading}>
          <Search size={16} aria-hidden="true" /> {loading ? "Searching..." : "Search"}
        </button>
      </form>
      {formError && <p role="alert" className="error-text ts-form-error">{formError}</p>}

      {added && (
        <div className="ts-added-banner" role="status">
          <Check size={18} aria-hidden="true" />
          <p>
            <strong>{added.result.name}</strong> is on{" "}
            {added.activities.length > 1
              ? `Day ${dayNumber(trip, added.activities[0].activityDate)} and Day ${dayNumber(trip, added.activities[added.activities.length - 1].activityDate)}`
              : added.activities[0]
                ? `Day ${dayNumber(trip, added.activities[0].activityDate)} (${shortDate(added.activities[0].activityDate)})`
                : "your itinerary"}
            {!added.budgetChange
              ? ". Your budget wasn't changed."
              : Number(added.budgetChange.amountAdded) > 0
                ? `, and your planned ${added.budgetChange.category} budget went up by ${price(added.budgetChange.amountAdded, added.budgetChange.currency)} to ${price(added.budgetChange.allocationAfter, added.budgetChange.currency)}.`
                : `. Your planned ${added.budgetChange.category} budget (${price(added.budgetChange.allocationAfter, added.budgetChange.currency)}) already covers it.`}
            {" "}When you book it, use Mark as booked on the itinerary to record what you paid.
          </p>
          <Link to={`/itineraries/${trip.id}`} className="ts-banner-link">
            {fromItinerary ? "Back to itinerary" : "View itinerary"}
          </Link>
        </div>
      )}

      {!canEdit && (
        <p className="ts-viewonly">
          <Info size={16} aria-hidden="true" /> You can view this trip, so you can search, but only the owner or an editor can add things to it.
        </p>
      )}

      {request === null && !formError && (
        <div className="ts-empty">
          {type === "flights" ? <Plane size={22} aria-hidden="true" /> : <Sparkles size={22} aria-hidden="true" />}
          <p>
            {type === "flights"
              ? `Enter the airports you're flying from and to, then search. You'll get live Google Flights round-trip fares to ${trip.destination}, cheapest first.`
              : type === "hotels"
                ? "Press Search for live Google Hotels prices for your exact dates."
                : `Press Search and the AI looks up the top 5 ${typeInfo.label.toLowerCase()} for your trip on the web, with links.`}
          </p>
        </div>
      )}
      {loading && (
        <div className="ts-loading" role="status">
          <span className="ts-spinner" aria-hidden="true" />
          <p>
            Searching {typeInfo.label.toLowerCase()} in {trip.destination.split(",")[0]}...
            <small>
              {type === "flights" || type === "hotels"
                ? "Getting live prices from Google. This takes a few seconds."
                : "The AI is searching the web. This usually takes 20 to 60 seconds."}
            </small>
          </p>
        </div>
      )}
      {searchError && <p role="alert" className="error-text">{searchError}</p>}
      {!loading && !searchError && request !== null && outcome.data && results.length === 0 && (
        <div className="ts-empty">
          <Search size={22} aria-hidden="true" />
          <p>Nothing matches those filters. Try a higher max price or a lower rating.</p>
        </div>
      )}

      {!loading && results.length > 0 && (
        <ul className="ts-results" aria-label={`${typeInfo.label} results`}>
          {results.slice(0, visible).map((r) => (
            <ResultCard
              key={r.itemId}
              result={r}
              tripId={trip.id}
              canEdit={canEdit}
              travelers={trip.numberOfTravelers}
              adding={addingId === r.itemId}
              onAdd={addResult}
            />
          ))}
        </ul>
      )}

      {!loading && results.length > visible && (
        <button type="button" className="tb-btn tb-btn-outline ts-more" onClick={() => setVisible((v) => v + PAGE)}>
          <Plus size={16} aria-hidden="true" /> Show {Math.min(PAGE, results.length - visible)} more
        </button>
      )}
      {!loading && results.length > 0 && results.length <= visible && aiResults && (
        <button type="button" className="tb-btn tb-btn-outline ts-more" onClick={showNew}>
          <RefreshCw size={16} aria-hidden="true" /> Show 5 new options
        </button>
      )}
    </div>
  );
}

// ---------- page ----------

function TravelSearch() {
  const navigate = useNavigate();
  const { tripId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const type = SEARCH_TYPES.some((t) => t.key === searchParams.get("type")) ? searchParams.get("type") : "activities";
  const date = searchParams.get("date") || "";
  const fromItinerary = searchParams.get("from") === "itinerary";

  const [trips, setTrips] = useState(null);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState(null);

  useEffect(() => {
    listTrips()
      .then(setTrips)
      .catch((err) => setError(err.message || "Could not load your trips."));
    getSearchProvider()
      .then(setProvider)
      .catch(() => {}); // the banner falls back to the demo wording
  }, []);

  const today = todayIso();
  const upcoming = (trips || [])
    .filter((t) => t.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const trip = trips ? (tripId ? trips.find((t) => String(t.id) === String(tripId)) : upcoming[0]) : null;
  const isPast = trip && trip.endDate < today;
  // A day passed in from the itinerary only counts if it's inside the trip
  const startDate = trip && date >= trip.startDate && date <= trip.endDate ? date : "";

  function pickType(key) {
    const next = { type: key };
    if (startDate) next.date = startDate;
    if (fromItinerary) next.from = "itinerary";
    setSearchParams(next);
  }

  return (
    <div className="dashboard-page bp-page ts-page">
      <aside className="dashboard-sidebar">
        <Sidebar />
      </aside>

      <main className="dashboard-main bp-main">
        <header className="bp-header">
          <div className="bp-title">
            {fromItinerary && trip && (
              <Link to={`/itineraries/${trip.id}`} className="ts-back">
                <ArrowLeft size={16} aria-hidden="true" /> Back to itinerary
              </Link>
            )}
            <span className="tb-kicker">Plan</span>
            <h1 className="tb-wide">Find flights, stays and things to do</h1>
          </div>
        </header>

        {provider && provider.live && (
          <p className="ts-demo-note ts-ai-note">
            <Sparkles size={16} aria-hidden="true" />
            {provider.notice || "Found by AI with a live web search."} Adding something puts it on your itinerary and
            budget; it doesn't book it.
          </p>
        )}
        {provider && !provider.live && (
          <p className="ts-demo-note">
            <Info size={16} aria-hidden="true" />
            {provider.notice || "Demo data for development, not live prices or availability."} Names and prices are
            made up, and nothing is booked.
          </p>
        )}

        {error && <p role="alert" className="error-text">{error}</p>}
        {!trips && !error && <p role="status" className="bp-muted">Loading your trips...</p>}

        {trips && upcoming.length === 0 && !tripId && (
          <section className="bp-empty tb-card">
            <h2 className="tb-wide">No upcoming trips</h2>
            <p className="bp-muted">Search works for trips that haven't ended yet. Plan a trip to start.</p>
            <Link to="/create-trip" className="tb-btn tb-btn-primary">
              <Plus size={18} aria-hidden="true" /> Plan a trip
            </Link>
          </section>
        )}

        {trips && tripId && !trip && (
          <p role="alert" className="error-text">We couldn't find that trip. Pick one of your trips below.</p>
        )}

        {trips && (upcoming.length > 0 || trip) && (
          <section className="bp-board">
            <div className="bp-tabbar">
              <div className="bp-tabs" role="tablist" aria-label="Trips">
                {upcoming.map((t) => {
                  const active = trip && t.id === trip.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={Boolean(active)}
                      className={`bp-tab${active ? " is-active" : ""}`}
                      onClick={() => navigate(searchLink(t.id, { type }))}
                    >
                      <strong>{t.destination?.split(",")[0] || t.name}</strong>
                      <span>{shortDate(t.startDate)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {trip && (
              <div className="bp-board-body ts-body">
                <div className="ts-trip-line">
                  <CalendarDays size={16} aria-hidden="true" />
                  <span>
                    <strong>{trip.name}</strong> · {trip.destination} · {shortDate(trip.startDate)} –{" "}
                    {shortDate(trip.endDate, true)} · {trip.numberOfTravelers}{" "}
                    {trip.numberOfTravelers === 1 ? "traveler" : "travelers"} · prices in {trip.currency}
                  </span>
                </div>

                {isPast ? (
                  <p className="bp-muted">This trip has ended, so there's nothing left to search for it.</p>
                ) : (
                  <>
                    <div className="ts-types" role="tablist" aria-label="What to search">
                      {SEARCH_TYPES.map(({ key, label, Icon, category }) => (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={type === key}
                          data-category={category}
                          className={`ts-type${type === key ? " is-active" : ""}`}
                          onClick={() => pickType(key)}
                        >
                          <Icon size={17} aria-hidden="true" /> {label}
                        </button>
                      ))}
                    </div>

                    <SearchPanel
                      key={`${trip.id}-${type}-${startDate}`}
                      trip={trip}
                      type={type}
                      initialDate={startDate}
                      fromItinerary={fromItinerary}
                    />
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default TravelSearch;
