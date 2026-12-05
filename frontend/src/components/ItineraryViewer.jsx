import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  BedDouble, Bus, CalendarDays, Car, CheckSquare, Landmark, MapPin, Pencil, Plane,
  BadgeCheck, Clock, RefreshCw, Search, ShoppingBag, Sparkles, Square, Ticket, TrainFront, Trash2, Trees, UtensilsCrossed,
} from "lucide-react";
import {
  listItineraryActivities,
  createItineraryActivity,
  updateItineraryActivity,
  deleteItineraryActivity,
  deleteItinerary,
  generateItinerary,
  markActivityBooked,
} from "../api/api";
import useDestinationPhoto from "../lib/useDestinationPhoto";
import {
  dayChunks,
  generationRequest,
  loadItineraryPreferences,
  preferenceSummary,
} from "../lib/itineraryPreferences";
import ConfirmDialog from "./ConfirmDialog";
import { todayIso } from "../lib/formatDate";
import { canEditTrip } from "../lib/tripPermissions";
import { searchLink } from "../lib/travelSearch";

import "../styles/Itinerary.css";

// Most days regenerated in one go (each 14 days is one AI request)
const MAX_REGENERATE_DAYS = 56;

const DAY_MS = 24 * 60 * 60 * 1000;
const CATEGORIES = [
  "Activity",
  "Food & Drink",
  "Sightseeing",
  "Nature",
  "Transportation",
  "Accommodation",
  "Other",
];

function parseTripDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return null;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  if (
    date.getUTCFullYear() !== +match[1] ||
    date.getUTCMonth() !== +match[2] - 1 ||
    date.getUTCDate() !== +match[3]
  ) return null;
  return date;
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function readableDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(date);
}

function readableTime(value) {
  if (!value) return "Flexible time";
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return value;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function timeRange(activity) {
  if (!activity.startTime) return "Flexible time";
  return activity.endTime
    ? `${readableTime(activity.startTime)} – ${readableTime(activity.endTime)}`
    : readableTime(activity.startTime);
}

function CategoryIcon({ activity }) {
  const category = (activity.category ?? "").toLowerCase();
  const title = (activity.title ?? "").toLowerCase();
  const props = { size: 18, strokeWidth: 2, "aria-hidden": true };

  if (category.includes("food") || category.includes("drink")) return <UtensilsCrossed {...props} />;
  if (category.includes("nature") || category.includes("outdoor")) return <Trees {...props} />;
  if (category.includes("transport")) {
    if (/bus|shuttle/.test(title)) return <Bus {...props} />;
    if (/flight|airport|plane/.test(title)) return <Plane {...props} />;
    if (/train|metro|subway/.test(title)) return <TrainFront {...props} />;
    return <Car {...props} />;
  }
  if (category.includes("accommodation") || category.includes("hotel") || category.includes("rest")) return <BedDouble {...props} />;
  if (category.includes("shopping")) return <ShoppingBag {...props} />;
  if (category.includes("sightseeing")) return <Landmark {...props} />;
  if (/hotel|check.in|check.out|airbnb|lodging/.test(title)) return <BedDouble {...props} />;
  if (/trail|hike|park|garden|forest/.test(title)) return <Trees {...props} />;
  if (category.includes("activity")) return <Ticket {...props} />;
  return <MapPin {...props} />;
}

function money(amount, currency) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${Math.round(amount)} ${currency || ""}`;
  }
}

function editFields(activity) {
  return {
    activityDate: activity.activityDate,
    title: activity.title ?? "",
    startTime: activity.startTime?.slice(0, 5) ?? "",
    endTime: activity.endTime?.slice(0, 5) ?? "",
    category: activity.category ?? "Activity",
    location: activity.location ?? "",
    notes: activity.notes ?? "",
  };
}

function requestFromDraft(draft) {
  return {
    activityDate: draft.activityDate,
    title: draft.title.trim(),
    startTime: draft.startTime ? `${draft.startTime}:00` : null,
    endTime: draft.endTime ? `${draft.endTime}:00` : null,
    category: draft.category,
    location: draft.location.trim() || null,
    notes: draft.notes.trim() || null,
  };
}

function sameActivity(activity, request) {
  return activity.activityDate === request.activityDate &&
    activity.title === request.title &&
    (activity.startTime ?? null) === request.startTime &&
    (activity.endTime ?? null) === request.endTime &&
    activity.category === request.category &&
    (activity.location ?? null) === request.location &&
    (activity.notes ?? null) === request.notes;
}

// standalone: the saved itinerary page (not step 4 of the create flow).
// onGenerated(activities): called with activities the AI added here, so the create flow can discard them.
// onDeleted(): called after "Delete itinerary".
// UC11: what was actually paid for a planned item. Saving records it as an expense, so it shows
// under Actual expenses on the Budget page; the planned amount in the budget stays the same.
function BookingForm({ trip, activity, currency, onBooked, onCancel }) {
  const [amount, setAmount] = useState(activity.estimatedCost != null ? String(activity.estimatedCost) : "");
  const [date, setDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e) {
    e.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) return setError("Enter what you paid, more than 0.");
    setSaving(true);
    setError("");
    try {
      const result = await markActivityBooked(trip.id, activity.id, {
        amount: Math.round(value * 100) / 100,
        expenseDate: date,
        description: activity.title,
      });
      onBooked(result.activity);
    } catch (err) {
      setError(err.message || "Couldn't save the booking.");
      setSaving(false);
    }
  }

  return (
    <form className="itinerary-booking-form" onSubmit={save}>
      <p>What did you actually pay? This is added to your actual expenses.</p>
      <div className="itinerary-booking-fields">
        <label>
          Amount paid ({currency})
          <input type="number" min="0" step="0.01" inputMode="decimal" value={amount}
            onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label>
          Paid on
          <input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {error && <p role="alert" className="itinerary-booking-error">{error}</p>}
      <div className="itinerary-booking-actions">
        <button type="button" className="itinerary-viewer-cancel" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="itinerary-viewer-save" disabled={saving}>
          {saving ? "Saving..." : "Save as booked"}
        </button>
      </div>
    </form>
  );
}

// Change one item's start and end time without opening the whole day in edit mode
function TimeForm({ trip, activity, onSaved, onCancel }) {
  const [start, setStart] = useState(activity.startTime ? activity.startTime.slice(0, 5) : "");
  const [end, setEnd] = useState(activity.endTime ? activity.endTime.slice(0, 5) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e) {
    e.preventDefault();
    if (end && (!start || end <= start)) return setError("The end time must be after the start time.");
    setSaving(true);
    setError("");
    try {
      // Everything else stays as it is (leaving out the cost keeps it)
      const updated = await updateItineraryActivity(trip.id, activity.id, {
        activityDate: activity.activityDate,
        title: activity.title,
        startTime: start ? `${start}:00` : null,
        endTime: end ? `${end}:00` : null,
        category: activity.category,
        location: activity.location || null,
        notes: activity.notes || null,
      });
      onSaved(updated);
    } catch (err) {
      setError(err.message || "Couldn't change the time.");
      setSaving(false);
    }
  }

  return (
    <form className="itinerary-booking-form" onSubmit={save}>
      <div className="itinerary-booking-fields">
        <label>
          Starts
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          Ends
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      {error && <p role="alert" className="itinerary-booking-error">{error}</p>}
      <div className="itinerary-booking-actions">
        <button type="button" className="itinerary-viewer-cancel" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="itinerary-viewer-save" disabled={saving}>
          {saving ? "Saving..." : "Save time"}
        </button>
      </div>
    </form>
  );
}

export default function ItineraryViewer({ trip, standalone = false, onGenerated, onDeleted }) {
  const canEdit = canEditTrip(trip);
  const [activities, setActivities] = useState([]);
  // The planned item whose "Mark as booked" form is open
  const [bookingId, setBookingId] = useState(null);
  // The item whose time is being changed, and the one being removed (asks first)
  const [timeId, setTimeId] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [photo, clearPhoto] = useDestinationPhoto(trip?.destination);
  // Which load finished last ({ key, error }); "loading" while it doesn't match the current key
  const [loaded, setLoaded] = useState({ key: "", error: "" });
  const [reload, setReload] = useState(0);
  const [editDayKey, setEditDayKey] = useState(null);
  const [draftItems, setDraftItems] = useState([]);
  const [draftBudgetAdjustments, setDraftBudgetAdjustments] = useState({});
  const [draftDeleteDialog, setDraftDeleteDialog] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const nextDraftKey = useRef(1);

  // AI preferences remembered for this trip (null if it was planned by hand or in another browser)
  const [preferences] = useState(() => (trip?.id ? loadItineraryPreferences(trip.id) : null));
  // The AI only plans trips that haven't ended
  const ended = Boolean(trip?.endDate) && trip.endDate < todayIso();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { type: "days" | "all" | "delete", days?: [] }
  const [progress, setProgress] = useState(null); // { done, total } while regenerating
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  const startDate = parseTripDate(trip?.startDate ?? trip?.start_date);
  const endDate = parseTripDate(trip?.endDate ?? trip?.end_date);
  const validDates = startDate && endDate && endDate >= startDate;
  const startKey = startDate ? dateString(startDate) : "";
  const endKey = endDate ? dateString(endDate) : "";

  const loadKey = `${trip?.id}|${startKey}|${endKey}|${reload}`;
  const loading = loaded.key !== loadKey;
  const loadError = loading ? "" : loaded.error;

  useEffect(() => {
    if (!trip?.id || !validDates) return undefined;
    let cancelled = false;
    listItineraryActivities(trip.id)
      .then((data) => {
        if (cancelled) return;
        setActivities(Array.isArray(data) ? data : []);
        setLoaded({ key: loadKey, error: "" });
      })
      .catch((err) => {
        if (!cancelled) setLoaded({ key: loadKey, error: err.message || "Could not load the itinerary." });
      });
    return () => { cancelled = true; };
  }, [trip?.id, validDates, loadKey]);

  if (!validDates) {
    return <section className="itinerary-viewer"><p role="alert">This trip needs valid travel dates before its itinerary can be displayed.</p></section>;
  }

  const totalDays = Math.round((endDate.getTime() - startDate.getTime()) / DAY_MS) + 1;
  const days = Array.from({ length: totalDays }, (_, index) => {
    const date = new Date(startDate.getTime() + index * DAY_MS);
    const key = dateString(date);
    const events = activities
      .filter((activity) => activity.activityDate === key)
      .sort((a, b) =>
        (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
        (a.title ?? "").localeCompare(b.title ?? "")
      );
    return { day: index + 1, date, key, events };
  });

  function beginEditDay(dayKey, events) {
    if (!canEdit) return;
    if (editDayKey !== null || saving) return;
    setEditDayKey(dayKey);
    setDraftBudgetAdjustments({});
    setDraftDeleteDialog(null);
    setDraftItems(events.map((activity) => ({
      ...editFields(activity),
      id: activity.id,
      clientKey: `saved-${activity.id}`,
    })));
    setSaveError("");
  }

  function cancelDayEdit() {
    if (saving) return;
    setEditDayKey(null);
    setDraftItems([]);
    setDraftBudgetAdjustments({});
    setDraftDeleteDialog(null);
    setSaveError("");
  }

  function changeDraft(clientKey, field, value) {
    setDraftItems((current) => current.map((item) =>
      item.clientKey === clientKey ? { ...item, [field]: value } : item
    ));
    setSaveError("");
  }

  function addDraft() {
    if (!canEdit) return;
    setDraftItems((current) => [...current, {
      clientKey: `new-${nextDraftKey.current++}`,
      id: null,
      activityDate: editDayKey,
      title: "",
      startTime: "",
      endTime: "",
      category: "Activity",
      location: "",
      notes: "",
    }]);
    setSaveError("");
  }

  function removeDraft(clientKey, adjustBudget) {
    if (!canEdit) return;
    const draft = draftItems.find(
      (item) => item.clientKey === clientKey
    );

    if (!draft) return;

    const activity = activities.find(
      (item) => item.id === draft.id
    );

    if (
      activity &&
      Number(activity.budgetAmountAdded) > 0 &&
      adjustBudget === undefined
    ) {
      setDraftDeleteDialog({ clientKey, activity });
      return;
    }

    if (activity) {
      setDraftBudgetAdjustments((current) => ({
        ...current,
        [activity.id]: adjustBudget === true,
      }));
    }

  setDraftItems((current) =>
    current.filter((item) => item.clientKey !== clientKey)
  );

  setDraftDeleteDialog(null);
  setSaveError("");
}

  async function saveDay(event) {
    event.preventDefault();
    if (!canEdit || editDayKey === null || saving) return;

    for (const draft of draftItems) {
      if (!draft.title.trim()) {
        setSaveError("Each activity must have a name. Remove an unused blank activity or fill it in.");
        return;
      }
      if (draft.activityDate < startKey || draft.activityDate > endKey) {
        setSaveError("Each activity date must be within the trip dates.");
        return;
      }
      if (draft.endTime && (!draft.startTime || draft.endTime <= draft.startTime)) {
        setSaveError("End time must be later than start time for every activity.");
        return;
      }
    }

    // Remove activities from this day only when the user removed their draft.
    const deletedIds = activities
      .filter((activity) => activity.activityDate === editDayKey)
      .filter((activity) => !draftItems.some((draft) => draft.id === activity.id))
      .map((activity) => activity.id);

    setSaving(true);
    setSaveError("");
    try {
      // Apply changes one at a time; keep the editor open on any failure.
      // Successful creates receive database IDs immediately, so retrying does not duplicate them.
      for (const draft of draftItems) {
        const request = requestFromDraft(draft);
        if (draft.id != null) {
          const previous = activities.find((activity) => activity.id === draft.id);
          if (previous && sameActivity(previous, request)) continue;
          const updated = await updateItineraryActivity(trip.id, draft.id, request);
          setActivities((current) => current.map((item) => item.id === draft.id ? updated : item));
        } else {
          const created = await createItineraryActivity(trip.id, request);
          setActivities((current) => [...current, created]);
          setDraftItems((current) => current.map((item) =>
            item.clientKey === draft.clientKey ? { ...item, id: created.id } : item
          ));
        }
      }

      for (const id of deletedIds) {
        try {
          await deleteItineraryActivity(trip.id, id, {
            adjustBudget: draftBudgetAdjustments[id] === true,
          });
        } catch (err) {
          // A flight's return is removed together with its outbound, so it may already be gone
          if (err.status !== 404) throw err;
        }
        setActivities((current) => current.filter((item) => item.id !== id));
      }
      if (deletedIds.length) {
        listItineraryActivities(trip.id).then((data) => Array.isArray(data) && setActivities(data)).catch(() => {});
      }

      setEditDayKey(null);
      setDraftItems([]);
      setDraftBudgetAdjustments({});
      setDraftDeleteDialog(null);
    } catch (error) {
      setSaveError(
        `Could not finish saving this day: ${error.message || "Server request failed."} ` +
        "Any completed requests may already be saved. Your editor remains open so you can retry."
      );
    } finally {
      setSaving(false);
    }
  }

  // ---------- Regenerate, delete ----------

  const travelers = Math.max(1, Number(trip.numberOfTravelers) || 1);
  const tripCurrency = trip.currency || preferences?.currency || "USD";
  const dailyBudget = Number(preferences?.dailyBudget) || null;
  const allKeys = days.map((day) => day.key);

  function toggleDay(key) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  // Ask the AI for new activities on these days (replacing what's there), a chunk at a time.
  async function regenerateDays(keys) {
    if (!canEdit) return;
    if (!preferences || keys.length === 0) return;
    const chunks = dayChunks(keys);
    const chosen = new Set(keys);
    let current = activities;
    setDialog(null);
    setBusy(true);
    setActionError("");
    setNotice("");
    setProgress({ done: 0, total: chunks.length });

    try {
      for (const [index, chunk] of chunks.entries()) {
        // Places kept on the other days, so the AI doesn't repeat them
        const avoidTitles = [...new Set(
          current.filter((a) => !chosen.has(a.activityDate)).map((a) => a.title)
        )].slice(0, 300);

        const created = await generateItinerary(trip.id, generationRequest(preferences, {
          startDate: chunk.startDate,
          endDate: chunk.endDate,
          replaceExisting: true,
          avoidTitles,
        }));

        const inChunk = new Set(chunk.days);
        current = [...current.filter((a) => !inChunk.has(a.activityDate)), ...created];
        setActivities(current);
        onGenerated?.(created);
        setProgress({ done: index + 1, total: chunks.length });
      }
      setNotice(`${keys.length} ${keys.length === 1 ? "day" : "days"} replanned with your preferences.`);
      stopSelecting();
    } catch (error) {
      setActionError(
        `Couldn't finish replanning: ${error.message || "the AI request failed."} ` +
        "Days that already finished were updated; the rest were left as they were."
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function removeItinerary() {
    if (!canEdit) return;
    setBusy(true);
    setActionError("");
    try {
      await deleteItinerary(trip.id);
      setActivities([]);
      setDialog(null);
      onDeleted?.();
    } catch (error) {
      setActionError(`Couldn't delete the itinerary: ${error.message || "server error"}`);
      setDialog(null);
    } finally {
      setBusy(false);
    }
  }

  // Estimated cost per person for a day, from the activities' group costs in the trip currency
  function dayCost(events) {
    const costed = events.filter((a) => a.estimatedCost != null && (a.costCurrency || tripCurrency) === tripCurrency);
    if (costed.length === 0) return null;
    return costed.reduce((sum, a) => sum + Number(a.estimatedCost), 0) / travelers;
  }

  const editing = editDayKey !== null;
  async function removeActivity(activity, adjustBudget) {
    setRemoveBusy(true);
    try {
      await deleteItineraryActivity(trip.id, activity.id, { adjustBudget });
      // A flight's return goes with it, so reload the list
      const data = await listItineraryActivities(trip.id);
      setActivities(Array.isArray(data) ? data : []);
      setNotice(
        adjustBudget
          ? `Removed "${activity.title}" and took its amount back out of the budget.`
          : `Removed "${activity.title}".`
      );
      setRemoving(null);
    } catch (err) {
      setNotice(`Couldn't remove it: ${err.message || "server error"}.`);
      setRemoving(null);
    } finally {
      setRemoveBusy(false);
    }
  }

  const locked = editing || saving || busy;
  const selectedKeys = allKeys.filter((key) => selected.has(key));
  const tooMany = selectedKeys.length > MAX_REGENERATE_DAYS;
  const preferencesLink = `/create-itinerary?trip=${trip.id}&method=ai`;

  return (
    <section className="itinerary-viewer" aria-label="Complete trip itinerary">

      <header className="itinerary-viewer-hero">
        {photo?.imageUrl && (
          <img
            className="itinerary-viewer-hero-image"
            src={photo.imageUrl}
            alt=""
            onError={clearPhoto}
          />
        )}

        <div className="itinerary-viewer-hero-copy">
          <p className="itinerary-viewer-eyebrow">
            {standalone ? "Saved itinerary" : "Review your itinerary"}
          </p>

          <h1 className="tb-wide">{trip.name}</h1>

          <p className="itinerary-viewer-meta">
            <MapPin size={16} aria-hidden="true" /> {trip.destination || "Destination not specified"}
          </p>

          <p className="itinerary-viewer-meta">
            <CalendarDays size={16} aria-hidden="true" /> {readableDate(startDate)} – {readableDate(endDate)}
          </p>
        </div>

        <div className="itinerary-viewer-summary" aria-label="Trip summary">
          <strong>{totalDays}</strong>
          <span>{totalDays === 1 ? "day" : "days"}</span>

          <strong>{activities.length}</strong>
          <span>{activities.length === 1 ? "activity" : "activities"}</span>
        </div>

        {photo?.photographerUrl && (
          <p className="itinerary-viewer-photo-credit">
            Photo by{" "}
            <a href={photo.photographerUrl} target="_blank" rel="noopener noreferrer">
              {photo.photographer}
            </a>
            {" "}on{" "}
            <a href={photo.unsplashUrl} target="_blank" rel="noopener noreferrer">
              Unsplash
            </a>
          </p>
        )}
      </header>

      {!canEdit && (
        <div className="itinerary-toolbar">
            <p role="status">
                You have read-only access to this itinerary.
                You can view activities but cannot make changes.
            </p>
        </div>
      )}

      {canEdit && ended && (
        <div className="itinerary-toolbar itinerary-toolbar-ended">
          <p>This trip has ended, so AI planning is off. You can still edit or delete activities.</p>
        </div>
      )}

      {/* Preferences + whole-itinerary actions */}
      {canEdit && !ended && (
        <>
      {/* Preferences + whole-itinerary actions */}
      <div className="itinerary-toolbar">
        <div className="itinerary-toolbar-prefs">
          <span className="tb-kicker">
            <Sparkles size={14} aria-hidden="true" /> {preferences ? "Planned with your preferences" : "AI preferences"}
          </span>
          <p>
            {preferences
              ? preferenceSummary(preferences)
              : "Answer a few questions to let the AI plan or replan days for this trip."}
          </p>
          <Link to={preferencesLink} className="itinerary-toolbar-link">
            {preferences ? "Change preferences" : "Set preferences"}
          </Link>
        </div>

        <div className="itinerary-toolbar-actions">
          <button
            type="button"
            className="tb-btn tb-btn-outline"
            disabled={locked || !preferences}
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
          >
            <CheckSquare size={16} aria-hidden="true" />
            {selecting ? "Done selecting" : "Select days"}
          </button>
          <button
            type="button"
            className="tb-btn tb-btn-primary"
            disabled={locked || !preferences}
            onClick={() => setDialog({ type: "all", days: allKeys })}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Regenerate all
          </button>
          <button
            type="button"
            className="tb-btn itinerary-delete-btn"
            disabled={locked || activities.length === 0}
            onClick={() => setDialog({ type: "delete" })}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete itinerary
          </button>
        </div>

        {selecting && (
          <div className="itinerary-selectbar" role="region" aria-label="Selected days">
            <strong>{selectedKeys.length} {selectedKeys.length === 1 ? "day" : "days"} selected</strong>
            <button
              type="button"
              className="itinerary-toolbar-link"
              onClick={() => setSelected(new Set(days.filter((d) => d.events.length === 0).map((d) => d.key).slice(0, MAX_REGENERATE_DAYS)))}
            >
              Select empty days
            </button>
            <button type="button" className="itinerary-toolbar-link" onClick={() => setSelected(new Set())}>
              Clear
            </button>
            {tooMany && <span className="itinerary-selectbar-warn">Pick up to {MAX_REGENERATE_DAYS} days at a time.</span>}
            <button
              type="button"
              className="tb-btn tb-btn-accent"
              disabled={locked || selectedKeys.length === 0 || tooMany}
              onClick={() => setDialog({ type: "days", days: selectedKeys })}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Regenerate selected
            </button>
          </div>
        )}

        {progress && (
          <p className="itinerary-toolbar-status" role="status">
            <span className="itinerary-ai-spinner" aria-hidden="true" />
            Replanning with your preferences… {progress.done} of {progress.total}{" "}
            {progress.total === 1 ? "request" : "requests"} done. This can take up to 30 seconds each.
          </p>
        )}
        {notice && !progress && <p className="itinerary-toolbar-notice" role="status">{notice}</p>}
        {actionError && <p className="itinerary-toolbar-error" role="alert">{actionError}</p>}
      </div>
        </>
      )}

      <div className="itinerary-viewer-intro">
        <h2 className="tb-wide">Day by day</h2>
        <p>
          Edit a day to add, change, move or remove activities. {ended ? "" : "Regenerate a day to replan it with your preferences. "}Changes are saved as you make them.
        </p>
      </div>

      {loading && <p role="status" className="itinerary-viewer-message">Loading saved activities...</p>}
      {!loading && loadError && (
        <div role="alert" className="itinerary-viewer-message itinerary-viewer-error">
          <p>{loadError}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)}>Retry</button>
        </div>
      )}
      {!loading && !loadError && (
        <div className="itinerary-viewer-days">
          {days.map(({ day, date, key, events }) => {
            const cost = dayCost(events);
            const over = cost != null && dailyBudget != null && cost > dailyBudget;
            const isSelected = selected.has(key);

            return (
              <section
                key={key}
                className={`itinerary-viewer-day ${events.length === 0 ? "is-empty" : ""} ${isSelected ? "is-selected" : ""}`}
                aria-label={`Day ${day}: ${readableDate(date)}`}
              >
                <header className="itinerary-viewer-day-heading">
                  {selecting && (
                    <button
                      type="button"
                      className="itinerary-day-check"
                      aria-pressed={isSelected}
                      aria-label={`${isSelected ? "Unselect" : "Select"} Day ${day}`}
                      onClick={() => toggleDay(key)}
                      disabled={busy}
                    >
                      {isSelected ? <CheckSquare size={20} /> : <Square size={20} />}
                    </button>
                  )}
                  <span className="itinerary-viewer-day-pill">Day {day}</span>
                  <div className="itinerary-viewer-day-title">
                    <h3>{readableDate(date)}</h3>
                    <p>
                      {events.length} {events.length === 1 ? "activity" : "activities"}
                      {cost != null && (
                        <span className={`itinerary-day-cost ${over ? "is-over" : dailyBudget ? "is-ok" : ""}`}>
                          ≈ {money(cost, tripCurrency)} per person
                          {dailyBudget != null && (over
                            ? ` · ${money(cost - dailyBudget, tripCurrency)} over your daily budget`
                            : " · within your daily budget")}
                        </span>
                      )}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="itinerary-viewer-day-actions">
                      {preferences && !ended && (
                        <button
                          type="button"
                          className="itinerary-viewer-edit"
                          disabled={locked}
                          onClick={() => setDialog({ type: "days", days: [key] })}
                          aria-label={`Regenerate Day ${day}`}
                        >
                          <RefreshCw size={15} aria-hidden="true" /> {events.length ? "Regenerate" : "Plan with AI"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="itinerary-viewer-edit"
                        disabled={locked}
                        onClick={() => beginEditDay(key, events)}
                        aria-label={`Edit all activities for Day ${day}`}
                      >
                        <Pencil size={15} aria-hidden="true" /> Edit day
                      </button>
                      {!ended && (
                        <Link
                          to={searchLink(trip.id, { type: "activities", date: key, fromItinerary: true })}
                          className="itinerary-viewer-edit itinerary-viewer-search"
                          aria-label={`Add to Day ${day} from search`}
                        >
                          <Search size={15} aria-hidden="true" /> Add from search
                        </Link>
                      )}
                        </div>
                    )}
                </header>

                {editDayKey === key ? (
                  <form className="itinerary-viewer-day-editor" onSubmit={saveDay}>
                    <p className="itinerary-viewer-editor-instruction">Edit the whole day's activities below, then save all changes together.</p>
                    {draftItems.length === 0 && (
                      <p className="itinerary-viewer-empty">No activities in this day yet. Use Add activity to plan one.</p>
                    )}
                    {draftItems.map((draft, index) => (
                      <fieldset key={draft.clientKey} className="itinerary-viewer-draft">
                        <legend>Activity {index + 1}</legend>
                        <button type="button" className="itinerary-viewer-remove" disabled={saving}
                          onClick={() => removeDraft(draft.clientKey)} aria-label={`Remove activity ${index + 1} from day`}>Remove</button>
                        <div className="itinerary-viewer-form">
                          <label>Activity name
                            <input required maxLength={255} disabled={saving} value={draft.title}
                              onChange={(e) => changeDraft(draft.clientKey, "title", e.target.value)} />
                          </label>
                          <label>Date
                            <input type="date" min={startKey} max={endKey} required disabled={saving} value={draft.activityDate}
                              onChange={(e) => changeDraft(draft.clientKey, "activityDate", e.target.value)} />
                          </label>
                          <div className="itinerary-viewer-form-times">
                            <label>Start time
                              <input type="time" disabled={saving} value={draft.startTime}
                                onChange={(e) => changeDraft(draft.clientKey, "startTime", e.target.value)} />
                            </label>
                            <label>End time
                              <input type="time" disabled={saving} value={draft.endTime}
                                onChange={(e) => changeDraft(draft.clientKey, "endTime", e.target.value)} />
                            </label>
                          </div>
                          <label>Category
                            <select disabled={saving} value={draft.category}
                              onChange={(e) => changeDraft(draft.clientKey, "category", e.target.value)}>
                              {!CATEGORIES.includes(draft.category) && <option value={draft.category}>{draft.category}</option>}
                              {CATEGORIES.map((name) => <option key={name} value={name}>{name}</option>)}
                            </select>
                          </label>
                          <label>Location
                            <input maxLength={255} disabled={saving} value={draft.location}
                              onChange={(e) => changeDraft(draft.clientKey, "location", e.target.value)} />
                          </label>
                          <label>Notes
                            <textarea rows={2} disabled={saving} value={draft.notes}
                              onChange={(e) => changeDraft(draft.clientKey, "notes", e.target.value)} />
                          </label>
                        </div>
                      </fieldset>
                    ))}
                    <button type="button" className="itinerary-viewer-add" onClick={addDraft} disabled={saving}>+ Add activity</button>
                    {saveError && <p role="alert" className="itinerary-viewer-save-error">{saveError}</p>}
                    <div className="itinerary-viewer-form-buttons">
                      <button type="button" className="itinerary-viewer-cancel" onClick={cancelDayEdit} disabled={saving}>Cancel</button>
                      <button type="submit" className="itinerary-viewer-save" disabled={saving}>{saving ? "Saving..." : "Save day"}</button>
                    </div>
                  </form>
                ) : events.length === 0 ? (
                  <p className="itinerary-viewer-empty">No activities planned for this day.</p>
                ) : (
                  <ol className="itinerary-viewer-timeline">
                    {events.map((activity) => (
                      <li key={activity.id} className="itinerary-viewer-timeline-item">
                        <span className="itinerary-viewer-icon" aria-hidden="true"><CategoryIcon activity={activity} /></span>
                        <article className="itinerary-viewer-activity">
                          <p className="itinerary-viewer-time">{timeRange(activity)}</p>
                          <h4>{activity.title}</h4>
                          <span className="itinerary-viewer-category">{activity.category}</span>
                          {activity.sourceType && (
                            <span className="itinerary-viewer-source">
                              {activity.sourceType === "FLIGHT"
                                ? "Planned flight"
                                : activity.sourceType === "HOTEL"
                                ? "Planned stay"
                                : "From travel search"}
                            </span>
                          )}
                          {activity.bookedExpenseId != null && (
                            <span className="itinerary-viewer-booked">
                              <BadgeCheck size={13} aria-hidden="true" /> Booked
                            </span>
                          )}

                          {activity.sourceProvider === "demo" && (
                            <span className="itinerary-viewer-demo">
                              Demo
                            </span>
                          )}
                          {activity.estimatedCost != null && (
                            <span className="itinerary-viewer-cost">
                              {activity.sourceType && (
                                <>
                                  {money(Number(activity.estimatedCost), activity.costCurrency || tripCurrency)} total
                                  {" · "}
                                </>
                              )}
                              {money(Number(activity.estimatedCost) / travelers, activity.costCurrency || tripCurrency)} / person
                            </span>
                          )}
                          {activity.location && (
                            <p className="itinerary-viewer-location"><MapPin size={14} aria-hidden="true" /> {activity.location}</p>
                          )}
                          {activity.notes && <p className="itinerary-viewer-notes">{activity.notes}</p>}
                          {canEdit && !ended && bookingId !== activity.id && timeId !== activity.id && (
                            <div className="itinerary-card-actions">
                              {activity.sourceType && activity.estimatedCost != null && activity.bookedExpenseId == null && (
                                <button type="button" className="itinerary-viewer-edit"
                                  onClick={() => setBookingId(activity.id)} disabled={locked}>
                                  <BadgeCheck size={15} aria-hidden="true" /> Mark as booked
                                </button>
                              )}
                              <button type="button" className="itinerary-viewer-edit"
                                onClick={() => setTimeId(activity.id)} disabled={locked}>
                                <Clock size={15} aria-hidden="true" /> Change time
                              </button>
                              <button type="button" className="itinerary-viewer-edit itinerary-remove-btn"
                                onClick={() => setRemoving(activity)} disabled={locked}>
                                <Trash2 size={15} aria-hidden="true" /> Remove
                              </button>
                            </div>
                          )}
                          {timeId === activity.id && (
                            <TimeForm
                              trip={trip}
                              activity={activity}
                              onCancel={() => setTimeId(null)}
                              onSaved={(updated) => {
                                setActivities((current) => current.map((a) => (a.id === updated.id ? updated : a)));
                                setTimeId(null);
                              }}
                            />
                          )}
                          {bookingId === activity.id && (
                            <BookingForm
                              trip={trip}
                              activity={activity}
                              currency={activity.costCurrency || tripCurrency}
                              onCancel={() => setBookingId(null)}
                              onBooked={(updated) => {
                                setActivities((current) => current.map((a) => (a.id === updated.id ? updated : a)));
                                setBookingId(null);
                                setNotice(`"${updated.title}" is marked as booked. What you paid is under Actual expenses on the Budget page.`);
                              }}
                            />
                          )}
                        </article>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            );
          })}
        </div>
      )}

      {removing && (
        <ConfirmDialog
          title={`Remove "${removing.title}"?`}
          onCancel={() => !removeBusy && setRemoving(null)}
          busy={removeBusy}
          actions={
            Number(removing.budgetAmountAdded) > 0
              ? [
                  { label: "Remove, keep budget", tone: "plain", onClick: () => removeActivity(removing, false) },
                  {
                    label: `Remove and take back ${money(removing.budgetAmountAdded, removing.budgetAmountCurrency || tripCurrency)}`,
                    tone: "danger",
                    onClick: () => removeActivity(removing, true),
                  },
                ]
              : [{ label: "Remove", tone: "danger", onClick: () => removeActivity(removing, false) }]
          }
        >
          <p>
            This takes it off the itinerary.
            {removing.sourceType === "FLIGHT" && " Its outbound and return flights are both removed."}
          </p>
          {Number(removing.budgetAmountAdded) > 0 && (
            <p>
              When you added it, {money(removing.budgetAmountAdded, removing.budgetAmountCurrency || tripCurrency)} went into
              your planned budget. You can take that back out now.
            </p>
          )}
          {removing.bookedExpenseId != null && (
            <p>It's marked as booked: the expense you recorded stays under Actual expenses.</p>
          )}
        </ConfirmDialog>
      )}

      {dialog?.type === "days" && (
        <ConfirmDialog
          title={dialog.days.length === 1 ? "Replan this day?" : `Replan ${dialog.days.length} days?`}
          onCancel={() => setDialog(null)}
          busy={busy}
          actions={[{ label: "Regenerate", tone: "primary", onClick: () => regenerateDays(dialog.days) }]}
        >
          <p>
            The AI will plan {dialog.days.length === 1 ? "this day" : "these days"} again using your preferences
            ({preferenceSummary(preferences)}).
          </p>
          <p>
            Manual and AI-generated activities on{" "}
            {dialog.days.length === 1 ? "this day" : "these days"}{" "}
            will be replaced. Travel search items will be preserved.
          </p>
        </ConfirmDialog>
      )}

      {dialog?.type === "all" && (
        <ConfirmDialog
          title="Regenerate the whole itinerary?"
          onCancel={() => setDialog(null)}
          busy={busy}
          actions={totalDays > MAX_REGENERATE_DAYS
            ? []
            : [{ label: "Regenerate all", tone: "primary", onClick: () => regenerateDays(allKeys) }]}
        >
          {totalDays > MAX_REGENERATE_DAYS ? (
            <p>
              This trip is {totalDays} days long, which is too many to replan at once. Use
              <strong> Select days</strong> to replan up to {MAX_REGENERATE_DAYS} days at a time.
            </p>
          ) : (
            <>
              <p>Every day is planned again with your preferences ({preferenceSummary(preferences)}).</p>
              <p>
                Manual and AI-generated activities will be replaced.
                Travel search items, including flights and hotels, will be preserved.
              </p>
            </>
          )}
        </ConfirmDialog>
      )}

      {draftDeleteDialog && (
        <ConfirmDialog
          title="Remove this activity?"
          onCancel={() => setDraftDeleteDialog(null)}
          actions={[
            {
              label: "Remove activity only",
              tone: "plain",
              onClick: () =>
                removeDraft(draftDeleteDialog.clientKey, false),
            },
            {
              label: "Remove & adjust budget",
              tone: "danger",
              onClick: () =>
                removeDraft(draftDeleteDialog.clientKey, true),
            },
          ]}
        >
          <p>
            You are removing{" "}
            <strong>{draftDeleteDialog.activity.title}</strong>.
          </p>
          <p>
            This activity added{" "}
            <strong>
              {new Intl.NumberFormat("en-US", {
                style: "currency",
                currency:
                  draftDeleteDialog.activity.budgetAmountCurrency ||
                  tripCurrency,
              }).format(
                Number(draftDeleteDialog.activity.budgetAmountAdded)
              )}
            </strong>{" "}
            to your planned budget.
          </p>
          <p>
            Would you also like to remove this amount from your budget?
          </p>
          <p>Changes will only take effect when you save.</p>
        </ConfirmDialog>
      )}

      {dialog?.type === "delete" && (
        <ConfirmDialog
          title="Delete this itinerary?"
          onCancel={() => setDialog(null)}
          busy={busy}
          actions={[{ label: busy ? "Deleting..." : "Delete itinerary", tone: "danger", onClick: removeItinerary }]}
        >
          <p>All {activities.length} activities for {trip.name} are deleted. The trip itself and its budget stay.</p>
          <p>This can't be undone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
