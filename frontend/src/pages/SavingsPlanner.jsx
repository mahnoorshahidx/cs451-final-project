import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PencilLine, Plus, X } from "lucide-react";
import Sidebar from "../components/Sidebar";
import ConfirmDialog from "../components/ConfirmDialog";
import SavingsBankCard from "../components/SavingsBankCard";
import SavingsChart from "../components/SavingsChart";
import {
  addContribution,
  deleteContribution,
  getBudgetOverview,
  getSavings,
  getTrip,
  getBudget,
  listTrips,
  saveMyJar,
  saveSavingsGoal,
} from "../api/api";
import { todayIso } from "../lib/formatDate";
import {
  addDays, countdown, daysBetween, makeMoney, savingsForecast, shortDate, splitTrips, suggestedPlan,
} from "../lib/tripMoney";
import "../styles/Dashboard.css";
import "../styles/BudgetPages.css";

import { bankFor } from "../lib/demoBanks";
import { canEditTrip } from "../lib/tripPermissions";

// Savings: every upcoming trip on one page.
// Top: total saved with a chart of savings over time (and the pace forecast), next to the bank card.
// Middle: one "jar" per trip, a ring that fills as you save, with one main button.
// Bottom: recent contributions. Forms open in a dialog. /savings-planner?trip=12 highlights that jar.
// Shared trips: each person who can save has their own jar (an equal share of the trip goal unless
// they set their own target), and the trip jar adds everyone's together. Other people's jars and
// contributions are private; only the trip total is shown.

const STATUS = {
  FUNDED: { label: "Fully funded", tone: "good" },
  ON_TRACK: { label: "On track", tone: "good" },
  BEHIND: { label: "Behind plan", tone: "warn" },
  NO_PLAN: { label: "No monthly plan", tone: "neutral" },
  PAST_DUE: { label: "Target date passed", tone: "warn" },
};

function GoalForm({ trip, savings, onCancel, onSave, busy, error }) {
  const today = todayIso();
  const [form, setForm] = useState(() =>
    savings
      ? {
          targetAmount: String(savings.targetAmount),
          initialSavedAmount: String(savings.initialSavedAmount ?? 0),
          targetDate: savings.targetDate,
          plannedMonthlyContribution:
            savings.plannedMonthlyContribution != null ? String(savings.plannedMonthlyContribution) : "",
        }
      : {
          targetAmount: trip.budgetTotal != null ? String(Math.round(Number(trip.budgetTotal))) : "",
          initialSavedAmount: "",
          // Aim to be funded the day before you leave
          targetDate: trip.startDate > today ? addDays(trip.startDate, -1) : addDays(today, 30),
          plannedMonthlyContribution: "",
        }
  );
  const [localError, setLocalError] = useState("");
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  function submit(e) {
    e.preventDefault();
    const target = Number(form.targetAmount);
    if (!(target > 0)) return setLocalError("Enter a savings target greater than 0.");
    if (!form.targetDate) return setLocalError("Choose a target date.");
    setLocalError("");
    onSave({
      targetAmount: target,
      initialSavedAmount: Number(form.initialSavedAmount) || 0,
      targetDate: form.targetDate,
      plannedMonthlyContribution: form.plannedMonthlyContribution === "" ? null : Number(form.plannedMonthlyContribution),
    });
  }

  return (
    <form className="sv-form" onSubmit={submit} noValidate>
      <div className="sv-form-grid">
        <label className="tb-field">
          Savings target
          <input className="tb-input" type="number" min="0" inputMode="decimal" value={form.targetAmount} onChange={set("targetAmount")} />
        </label>
        <label className="tb-field">
          Target date
          <input className="tb-input" type="date" value={form.targetDate} onChange={set("targetDate")} />
        </label>
        <label className="tb-field">
          <span>Already saved <em>(optional)</em></span>
          <input className="tb-input" type="number" min="0" inputMode="decimal" placeholder="0" value={form.initialSavedAmount} onChange={set("initialSavedAmount")} />
        </label>
        <label className="tb-field">
          <span>Monthly plan <em>(optional)</em></span>
          <input className="tb-input" type="number" min="0" inputMode="decimal" placeholder="e.g. 300" value={form.plannedMonthlyContribution} onChange={set("plannedMonthlyContribution")} />
        </label>
      </div>
      {(localError || error) && <p role="alert" className="error-text">{localError || error}</p>}
      <div className="sv-form-actions">
        <button type="submit" className="tb-btn tb-btn-primary" disabled={busy}>{busy ? "Saving..." : "Save goal"}</button>
        <button type="button" className="tb-btn tb-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function LogForm({ trip, accounts, onCancel, onSave, busy, error }) {
  const today = todayIso();
  const groupTrip = Boolean(trip?.tripJar && trip?.myJar);
  const [form, setForm] = useState({
    amount: "",
    date: today,
    description: "",
    bankAccountId: "",
    forGroup: false,
  });
  const [localError, setLocalError] = useState("");
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  function submit(e) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!(amount > 0)) return setLocalError("Enter an amount greater than 0.");
    const fromBank = accounts.find((a) => String(a.id) === String(form.bankAccountId));
    const available = fromBank ? bankFor(fromBank).balance : null;
    if (available != null && amount > available) {
      return setLocalError(`That account only has ${available.toLocaleString("en-US", { style: "currency", currency: "USD" })} left.`);
    }
    setLocalError("");
    onSave({
      amount,
      date: form.date || null,
      description: form.description.trim() || null,
      bankAccountId: form.bankAccountId ? Number(form.bankAccountId) : null,
      forGroup: groupTrip && form.forGroup,
    });
  }

  return (
    <form className="sv-form" onSubmit={submit} noValidate>
      {groupTrip && (
        <fieldset className="sv-whose">
          <legend>Whose jar?</legend>
          <label className={`sv-whose-option${!form.forGroup ? " is-on" : ""}`}>
            <input type="radio" name="whose" checked={!form.forGroup} onChange={() => setForm((f) => ({ ...f, forGroup: false }))} />
            <span><strong>My jar</strong> Your own share of the trip</span>
          </label>
          <label className={`sv-whose-option${form.forGroup ? " is-on" : ""}`}>
            <input type="radio" name="whose" checked={form.forGroup} onChange={() => setForm((f) => ({ ...f, forGroup: true }))} />
            <span><strong>Group jar</strong> On behalf of everyone going</span>
          </label>
        </fieldset>
      )}
      <div className="sv-form-grid">
        <label className="tb-field">
          Amount
          <input className="tb-input" type="number" min="0" inputMode="decimal" autoFocus value={form.amount} onChange={set("amount")} />
        </label>
        <label className="tb-field">
          Date
          <input className="tb-input" type="date" max={today} value={form.date} onChange={set("date")} />
        </label>
        <label className="tb-field sv-span-2">
          <span>Note <em>(optional)</em></span>
          <input className="tb-input" type="text" maxLength={255} placeholder="e.g. November paycheck" value={form.description} onChange={set("description")} />
        </label>
        <label className="tb-field sv-span-2">
          Contribution source
          <select
            className="tb-input"
            value={form.bankAccountId}
            onChange={set("bankAccountId")}
          >
            <option value="">Manual contribution</option>

            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {bankFor(account).name}{" "}
                {account.accountType === "SAVINGS" ? "Savings" : "Checking"}
                {" "}••{account.accountLast4}
                {bankFor(account).balance != null
                  ? ` · ${bankFor(account).balance.toLocaleString("en-US", { style: "currency", currency: "USD" })} available`
                  : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(localError || error) && <p role="alert" className="error-text">{localError || error}</p>}
      <div className="sv-form-actions">
        <button type="submit" className="tb-btn tb-btn-primary" disabled={busy}>{busy ? "Saving..." : "Add savings"}</button>
        <button type="button" className="tb-btn tb-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

// Ring that fills as the trip is saved for
function Ring({ pct, tone }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`sv-ring is-${tone}`} viewBox="0 0 120 120" aria-hidden="true">
      <circle className="sv-ring-track" cx="60" cy="60" r={r} />
      {pct > 0 && <circle
        className="sv-ring-fill"
        cx="60"
        cy="60"
        r={r}
        strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`}
        transform="rotate(-90 60 60)"
      />}
    </svg>
  );
}

// One line on what's left: per day when the target is close, per month otherwise
function paceLine(trip, savings, money, today) {
  const left = Math.max(0, Number(trip.savingsTarget) - Number(trip.savedAmount || 0));
  if (left <= 0) return "Fully funded. Enjoy the trip!";
  const target = savings?.targetDate || addDays(trip.startDate, -1);
  const days = daysBetween(today, target);
  if (days <= 0) return `${money(left)} to go. The target date has passed.`;
  if (days < 45) return `${money(left)} to go · about ${money(left / days)} a day for ${days} day${days === 1 ? "" : "s"}`;
  const perMonth = trip.myJar?.requiredMonthly ?? savings?.requiredMonthly ?? left / (days / 30.44);
  return `${money(left)} to go · ${money(perMonth)} a month until ${shortDate(target)}`;
}

// On a shared trip the jar shows your own numbers; viewers see the trip total
function withPersonalJar(trip, savings) {
  const shared = savings?.tripJar?.shared;
  if (!shared) return trip;
  const mine = savings.myJar;
  return {
    ...trip,
    tripJar: savings.tripJar,
    myJar: mine,
    savingsTarget: mine ? mine.target : savings.tripJar.target,
    savedAmount: mine ? mine.saved : savings.tripJar.saved,
    savingsStatus: mine ? mine.status : savings.status,
  };
}

// Your target on a shared trip: an equal share unless you set your own
function MyJarForm({ trip, onCancel, onSave, busy, error }) {
  const money = makeMoney(trip.currency);
  const mine = trip.myJar;
  const [target, setTarget] = useState(String(Number(mine.target)));
  const [monthly, setMonthly] = useState(mine.plannedMonthlyContribution != null ? String(mine.plannedMonthlyContribution) : "");
  const [problem, setProblem] = useState("");

  function submit(e) {
    e.preventDefault();
    const t = Number(target);
    if (!(t > 0)) return setProblem("Your target must be more than 0.");
    if (monthly !== "" && !(Number(monthly) >= 0)) return setProblem("Monthly savings can't be negative.");
    onSave({ targetAmount: t, plannedMonthlyContribution: monthly === "" ? null : Number(monthly) });
  }

  return (
    <form className="sv-form" onSubmit={submit}>
      <p className="sv-form-hint">
        Your equal share of the trip goal is <strong>{money(mine.share)}</strong>. Raise it if you want extra spending
        money; it only changes your own jar, not the trip budget or anyone else's jar.
      </p>
      <label className="tb-field">
        Your target ({trip.currency})
        <input className="tb-input" type="number" min="0" step="0.01" inputMode="decimal" value={target}
          onChange={(e) => { setTarget(e.target.value); setProblem(""); }} />
      </label>
      <label className="tb-field">
        You plan to save each month (optional)
        <input className="tb-input" type="number" min="0" step="0.01" inputMode="decimal" value={monthly}
          onChange={(e) => { setMonthly(e.target.value); setProblem(""); }} />
      </label>
      {(problem || error) && <p role="alert" className="error-text">{problem || error}</p>}
      <div className="sv-form-actions">
        {mine.customTarget && (
          <button type="button" className="sv-text-btn" disabled={busy}
            onClick={() => onSave({ targetAmount: null, plannedMonthlyContribution: null })}>
            Go back to an equal share
          </button>
        )}
        <button type="submit" className="tb-btn tb-btn-primary" disabled={busy}>{busy ? "Saving..." : "Save my jar"}</button>
        <button type="button" className="tb-btn tb-btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function Jar({ trip, savings, highlighted, today, busy, onAdd, onEditGoal, onEditMine, onRemove, onUseSuggestion }) {
  const canEdit = canEditTrip(trip);
  const money = makeMoney(trip.currency);
  const when = countdown(trip, today);
  const hasGoal = trip.savingsTarget != null;
  const pct = hasGoal && Number(trip.savingsTarget) > 0
  ? Math.min(100, Math.round((Number(trip.savedAmount || 0) / Number(trip.savingsTarget)) * 100))
  : 0;
  const status = hasGoal ? STATUS[trip.savingsStatus] ?? STATUS.NO_PLAN : null;
  const suggestion = suggestedPlan(trip, today);
  const ref = useRef(null);
  // The last two contributions, newest first
  const recent = [...(savings?.contributions ?? [])]
    .filter((c) => c.date && !c.removedOn)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .slice(0, 2);

  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);

  // Funded by when, at the recent pace (from the backend's projection)
  const projected =
    hasGoal && savings?.projectedCompletionDate && ["ON_PACE", "BEHIND_PACE", "PROJECTED"].includes(savings.projectionStatus)
      ? savings.projectedCompletionDate
      : null;

  return (
    <li ref={ref} className={`sv-jar${highlighted ? " is-highlighted" : ""}`}>
      <div className="sv-jar-top">
        <div>
          <h3>{trip.name}</h3>
          <span className={`sv-when is-${when.tone}`}>{when.label}</span>
        </div>
        {canEdit && hasGoal && (
          <button type="button" className="sv-icon-btn" onClick={onEditGoal} aria-label={`Edit the ${trip.name} trip goal`}
            title={trip.tripJar ? "Edit the trip goal" : "Edit goal"}>
            <PencilLine size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="sv-jar-ring">
        <Ring pct={pct} tone={!hasGoal ? "empty" : status.tone} />
        <div className="sv-jar-ring-text">
          {hasGoal ? (
            <>
              <span className="tb-num">{pct}%</span>
              <small>saved</small>
            </>
          ) : (
            <small>No goal yet</small>
          )}
        </div>
      </div>

      {hasGoal ? (
        <div className="sv-jar-info">
          {trip.tripJar && <p className="sv-jar-label">{trip.myJar ? "Your jar" : "Group jar"}</p>}
          <p className="sv-jar-amount">
            <strong className="tb-num">{money(trip.savedAmount)}</strong> of {money(trip.savingsTarget)}
          </p>
          <span className={`sv-status is-${status.tone}`}>{status.label}</span>
          <p className="sv-jar-line">{paceLine(trip, savings, money, today)}</p>
          {projected && trip.savingsStatus !== "FUNDED" && !trip.tripJar && (
            <p className="sv-jar-line">At your pace: funded by {shortDate(projected)}</p>
          )}
          {trip.tripJar && trip.myJar && (
            <div className="sv-tripjar">
              <p>
                Group jar, {trip.tripJar.people} people: <strong className="tb-num">{money(trip.tripJar.saved)}</strong> of{" "}
                {money(trip.tripJar.target)}
              </p>
              <span className="sv-tripjar-bar" aria-hidden="true">
                <i style={{ width: `${trip.tripJar.percentFunded}%` }} />
              </span>
              {canEdit && (
                <button type="button" className="sv-text-btn" onClick={onEditMine}>
                  {trip.myJar.customTarget ? "Change my target" : "Set my own target"}
                </button>
              )}
            </div>
          )}
          {trip.tripJar && !trip.myJar && (
            <p className="sv-jar-line">Everyone's savings together. Each person's own jar is private.</p>
          )}
        </div>
      ) : (
        <div className="sv-jar-info">
          <p className="sv-jar-amount">
            {trip.budgetTotal != null ? <>Budget <strong className="tb-num">{money(trip.budgetTotal)}</strong></> : "No budget yet"}
          </p>
          <p className="sv-jar-line">
            {trip.budgetTotal == null
              ? <Link to={`/budget-planner/${trip.tripId}`}>Set a budget</Link>
              : suggestion
                ? <>Suggested: <strong>{money(suggestion.monthly)} a month</strong> for {suggestion.months} month{suggestion.months === 1 ? "" : "s"}</>
                : "Leaving soon, so set a goal for what you can still save."}
          </p>
        </div>
      )}

      {canEdit && (
        <div className="sv-jar-actions">
        {hasGoal ? (
          <button type="button" className="tb-btn tb-btn-primary" onClick={onAdd}>
            <Plus size={16} aria-hidden="true" /> Add money
          </button>
        ) : suggestion ? (
          <>
            <button type="button" className="tb-btn tb-btn-accent" onClick={() => onUseSuggestion(suggestion)} disabled={busy}>
              Start saving
            </button>
            <button type="button" className="sv-text-btn" onClick={onEditGoal}>Custom goal</button>
          </>
        ) : (
          <button type="button" className="tb-btn tb-btn-outline" onClick={onEditGoal}>Set a goal</button>
        )}
        </div>
        )}

        {!canEdit && (
            <p className="sv-jar-line" role="status">
                Read-only access
            </p>
        )}

      {recent.length > 0 && (
        <ul className="sv-jar-recent" aria-label={`Recent savings for ${trip.name}`}>
          {recent.map((c) => (
            <li key={c.id}>
              <span className="tb-num">+{money(c.amount)}</span>
              <span>
                {c.description || (c.bankAccountId ? "From your bank" : "Added")}
                {c.forGroup && <em className="sv-group-tag">Group</em>}
              </span>
              <time dateTime={c.date}>{shortDate(c.date)}</time>
              {canEdit && c.canDelete ? (
                <button
                  type="button"
                  className="sv-recent-remove"
                  aria-label={`Remove the ${money(c.amount)} added ${shortDate(c.date)}`}
                  title="Remove (if you made a mistake)"
                  onClick={() => onRemove(c)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function FormDialog({ title, onClose, busy, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div className="tb-dialog-backdrop" onMouseDown={() => !busy && onClose()}>
      <div className="tb-dialog sv-form-dialog" role="dialog" aria-modal="true" aria-labelledby="sv-form-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sv-dialog-head">
          <h2 id="sv-form-title" className="tb-wide">{title}</h2>
          <button type="button" className="sv-icon-btn" onClick={onClose} disabled={busy} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function SavingsPlanner() {
  const [searchParams] = useSearchParams();
  const highlightId = searchParams.get("trip");

  const [overview, setOverview] = useState(null);
  const [sharedTrip, setSharedTrip] = useState(null);
  const [sharedError, setSharedError] = useState("");
  const [error, setError] = useState("");
  const [savingsByTrip, setSavingsByTrip] = useState({}); // tripId -> savings detail
  const [accounts, setAccounts] = useState([]);
  const [bankRefresh, setBankRefresh] = useState(0);
  const [dialog, setDialog] = useState(null); // { tripId, kind: "goal" | "add" }
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [pageError, setPageError] = useState("");
  const [toRemove, setToRemove] = useState(null); // { trip, contribution }
  const [showAll, setShowAll] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [bankFilter, setBankFilter] = useState("all");
  const jarsRef = useRef(null);

  // Overview first, then the savings detail of every trip that has a goal
  const load = useCallback(async () => {
    try {
      const owned = (await getBudgetOverview()).map((trip) => ({
          ...trip,
          role: "OWNER",
      }));
      // Trips shared with you, so you can see your own jar and the trip total there too
      const shared = (await listTrips().catch(() => []))
        .filter((t) => t.role && t.role !== "OWNER" && !owned.some((o) => o.tripId === t.id));
      const sharedSavings = await Promise.all(shared.map((t) => getSavings(t.id).catch(() => null)));
      const sharedTrips = shared.map((t, i) => ({
        ...t,
        tripId: t.id,
        budgetTotal: null,
        savingsTarget: sharedSavings[i]?.targetAmount ?? null,
        savedAmount: sharedSavings[i]?.savedAmount ?? 0,
        percentFunded: sharedSavings[i]?.percentFunded ?? 0,
        savingsStatus: sharedSavings[i]?.status ?? null,
      }));

      const withGoal = owned.filter((t) => t.savingsTarget != null);
      const details = await Promise.all(withGoal.map((t) => getSavings(t.tripId)));
      const byTrip = {
        ...Object.fromEntries(withGoal.map((t, i) => [t.tripId, details[i]])),
        ...Object.fromEntries(sharedTrips.map((t, i) => [t.tripId, sharedSavings[i]])),
      };

      setSavingsByTrip(byTrip);
      // On shared trips, the jar and totals use your own numbers
      setOverview([...owned, ...sharedTrips].map((t) => withPersonalJar(t, byTrip[t.tripId])));
      setError("");
    } catch (err) {
      setError(err.message || "Could not load your savings.");
    }
  }, []);

  useEffect(() => {
    // load() only sets state after its requests finish
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Runs a save; closes the dialog and reloads on success, shows the error otherwise
  async function run(action, { inDialog = true } = {}) {
    setBusy(true);
    setFormError("");
    setPageError("");
    try {
      await action();
      setDialog(null);
      await load();
      setBankRefresh((n) => n + 1);   // bank balances change when money moves in or out
    } catch (err) {
      const message = err.message || "Something went wrong. Please try again.";
      if (inDialog) setFormError(message);
      else setPageError(message);
    } finally {
      setBusy(false);
    }
  }

  const closeDialog = useCallback(() => {
    setDialog(null);
    setFormError("");
  }, []);

  const scrollToJars = useCallback(() => {
    jarsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  useEffect(() => {
      let cancelled = false;

      setSharedTrip(null);
      setSharedError("");

      if (!highlightId || !overview) return;

      if (overview.some((t) => String(t.tripId) === highlightId)) {
          return;
      }

      async function loadSharedTrip() {
          try {
              const trip = await getTrip(highlightId);

              const [savings, budget] = await Promise.all([
                  getSavings(highlightId),
                  getBudget(highlightId),
              ]);

              if (cancelled) return;

              setSharedTrip(withPersonalJar({
                  ...trip,
                  tripId: trip.id,
                  budgetTotal: budget?.totalBudget ?? null,
                  savingsTarget: savings?.targetAmount ?? null,
                  savedAmount: savings?.savedAmount ?? 0,
                  percentFunded: savings?.percentFunded ?? 0,
                  savingsStatus: savings?.status ?? null,
              }, savings));

              setSavingsByTrip((previous) => ({
                  ...previous,
                  [trip.id]: savings,
              }));
          } catch (err) {
              if (!cancelled) {
                  setSharedError(
                      err.message || "Could not load shared trip savings."
                  );
              }
          }
      }

      loadSharedTrip();

      return () => {
          cancelled = true;
      };
  }, [highlightId, overview]);

  const today = todayIso();
  const { upcoming, past } = splitTrips(overview, today);

  // Totals and chart in the most common currency among upcoming trips
  const currencies = [...new Set(upcoming.map((t) => t.currency))];
  const mainCurrency = currencies.sort(
    (a, b) => upcoming.filter((t) => t.currency === b).length - upcoming.filter((t) => t.currency === a).length
  )[0] || "USD";
  const money = makeMoney(mainCurrency);
  const goalTrips = upcoming.filter((t) => t.savingsTarget != null && t.currency === mainCurrency);
  const goalTotal = goalTrips.reduce((s, t) => s + Number(t.savingsTarget), 0);
  const savedTotal = goalTrips.reduce((s, t) => s + Number(t.savedAmount || 0), 0);
  const lastTarget = goalTrips
    .map((t) => savingsByTrip[t.tripId]?.targetDate || addDays(t.startDate, -1))
    .sort()
    .pop() || today;

  // Dated entries for the chart (money saved before the goal was set counts from the first entry)
  const chartEntries = goalTrips.flatMap((t) => {
    const s = savingsByTrip[t.tripId];
    if (!s) return [];
    // Your own savings only: money you added for the group fills the group jar, not yours
    // A removed contribution counts from when it was added until it was removed (the chart dips there)
    const dated = s.contributions
      .filter((c) => c.date && !c.forGroup)
      .flatMap((c) => [
        { date: c.date, amount: Number(c.amount) },
        ...(c.removedOn ? [{ date: c.removedOn, amount: -Number(c.amount) }] : []),
      ]);
    const firstDate = dated.map((c) => c.date).sort()[0] || today;
    const initialIsMine = !s.tripJar?.shared || t.role === "OWNER";
    return Number(s.initialSavedAmount) > 0 && initialIsMine
      ? [{ date: firstDate, amount: Number(s.initialSavedAmount) }, ...dated]
      : dated;
  });
  const forecast = savingsForecast(chartEntries, goalTotal, lastTarget, today);

  let forecastNote = "";
  if (
    goalTrips.length > 0 &&
    goalTrips.every(
      (t) => Number(t.savedAmount || 0) >= Number(t.savingsTarget)
    )
  ) {
    forecastNote = `All ${mainCurrency} savings goals are fully funded.`;
  } else if (goalTotal > 0 && savedTotal >= goalTotal) {
    forecastNote = "Your combined savings cover the total goal, but some trips are still underfunded.";
  }
  else if (forecast.reachDate && forecast.reachDate <= lastTarget) forecastNote = `At your pace you'll reach ${money(goalTotal)} around ${shortDate(forecast.reachDate)}.`;
  else if (forecast.atEnd != null) forecastNote = `At your pace you'll have about ${money(forecast.atEnd)} by ${shortDate(lastTarget)}, ${money(goalTotal - forecast.atEnd)} short.`;
  else if (goalTotal > 0) forecastNote = "Add money a few times and we'll forecast when you'll be funded.";

  // Recent contributions across every trip, newest first
  const visibleSharedTrip =
    sharedTrip && String(sharedTrip.tripId) === highlightId
        ? sharedTrip
        : null;

  const tripsById = Object.fromEntries(
      [
          ...(overview || []),
          ...(visibleSharedTrip ? [visibleSharedTrip] : []),
      ].map((t) => [t.tripId, t])
  );
  const history = Object.entries(savingsByTrip)
    .flatMap(([id, s]) => {
      const trip = tripsById[id];
      if (!s || !trip) return [];
      // A removed contribution shows twice: when it was added, and when it was taken out
      const items = s.contributions.flatMap((c) => [
        { ...c, trip, canDelete: c.canDelete && !c.removedOn },
        ...(c.removedOn
          ? [{
              ...c,
              id: `removed-${c.id}`,
              trip,
              date: c.removedOn,
              amount: -Number(c.amount),
              description: `Removed${c.description ? `: ${c.description}` : ""}`,
              removal: true,
              canDelete: false,
            }]
          : []),
      ]);
      if (Number(s.initialSavedAmount) > 0 && (!s.tripJar?.shared || trip.role === "OWNER")) {
        items.push({ id: `start-${id}`, amount: s.initialSavedAmount, date: null, description: "Already saved when the goal was set", trip, initial: true });
      }
      return items;
    })
    .sort((a, b) => (b.date || "0000").localeCompare(a.date || "0000"));
  const filteredHistory = history.filter((c) => {
    if (startDate && (!c.date || c.date < startDate)) return false;
    if (endDate && (!c.date || c.date > endDate)) return false;
    if (bankFilter === "manual" && c.bankAccountId != null) return false;
    if (bankFilter !== "all" && bankFilter !== "manual" &&
        String(c.bankAccountId) !== bankFilter) return false;

    return true;
  });

const shownHistory = showAll ? filteredHistory : [];

  const dialogTrip = dialog ? tripsById[dialog.tripId] : null;

  return (
    <div className="dashboard-page bp-page">
      <aside className="dashboard-sidebar">
        <Sidebar />
      </aside>

      <main className="dashboard-main bp-main">
        <header className="bp-header">
          <div className="bp-title">
            <span className="tb-kicker">Savings</span>
            <h1 className="tb-wide">Saving up for every trip</h1>
          </div>
          {overview && goalTotal > 0 && (
            <div className="sv-headline" aria-label="Saved across your trips">
              <span className="tb-kicker">Saved so far</span>
              <p>
                <strong className="tb-num">{money(savedTotal)}</strong> of {money(goalTotal)}
                <span className="sv-overview-pct tb-num">{Math.min(100, Math.round((savedTotal / goalTotal) * 100))}%</span>
              </p>
            </div>
          )}
        </header>

        <SavingsBankCard
          onAccountsChange={setAccounts}
          onLogSavings={scrollToJars}
          refreshKey={bankRefresh}
        />

        {error && <p role="alert" className="error-text">{error}</p>}
        {sharedError && (
            <p role="alert" className="error-text">
                {sharedError}
            </p>
        )}
        {pageError && <p role="alert" className="error-text">{pageError}</p>}
        {!overview && !error && <p role="status" className="bp-muted">Loading your savings...</p>}

        {overview && upcoming.length === 0 && (
          <p className="bp-muted">
            No upcoming trips. <Link to="/create-trip">Plan a trip</Link> to start saving for it.
          </p>
        )}

        <ul ref={jarsRef} className="sv-jars" aria-label="Your trips">
          {[
                ...(visibleSharedTrip ? [visibleSharedTrip] : []),
                ...upcoming,
            ].map((trip) => (
            <Jar
              key={trip.tripId}
              trip={trip}
              savings={savingsByTrip[trip.tripId]}
              highlighted={String(trip.tripId) === highlightId}
              today={today}
              busy={busy}
              onAdd={() => setDialog({ tripId: trip.tripId, kind: "add" })}
              onEditGoal={() => setDialog({ tripId: trip.tripId, kind: "goal" })}
              onEditMine={() => setDialog({ tripId: trip.tripId, kind: "mine" })}
              onRemove={(contribution) => setToRemove({ trip, contribution })}
              onUseSuggestion={(s) => {
                if (!canEditTrip(trip)) return;

                return run(
                    () =>
                        saveSavingsGoal(trip.tripId, {
                            targetAmount: s.target,
                            initialSavedAmount: 0,
                            targetDate: s.targetDate,
                            plannedMonthlyContribution: s.monthly,
                        }),
                    { inDialog: false }
                );
            }}
            />
          ))}
        </ul>

        <div className="sv-bottom">
          <section className="sv-overview tb-card" aria-labelledby="sv-overview-title">
            <div className="sv-overview-head">
              <h2 id="sv-overview-title" className="tb-wide">Your pace</h2>
              {forecastNote && <p className="sv-forecast">{forecastNote}</p>}
            </div>
            {overview && (
              <>
                <SavingsChart entries={chartEntries} goal={goalTotal} endDate={lastTarget} today={today} money={money} />
                <div className="sv-chart-legend">
                  <span><i className="is-saved" /> Saved</span>
                  <span><i className="is-pace" /> At this pace</span>
                  <span><i className="is-goal" /> Goal</span>
                </div>
              </>
            )}
          </section>
        </div>

        {history.length === 0 ? (
          null
        ) : (
          <section className="sv-history tb-card" aria-labelledby="sv-history-title">
            <div className="sv-card-head">
              <h2 id="sv-history-title" className="tb-wide">All activity</h2>
              <button type="button" className="sv-text-btn" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                {showAll ? "Hide" : `Show all ${history.length}`}
              </button>
            </div>
            {showAll && (
              <div className="sv-history-filters">
                <label>
                  Start date
                  <input
                    className="tb-input"
                    type="date"
                    value={startDate}
                    max={endDate || undefined}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </label>

                <label>
                  End date
                  <input
                    className="tb-input"
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>

                <label>
                  Bank account
                  <select
                    className="tb-input"
                    value={bankFilter}
                    onChange={(e) => setBankFilter(e.target.value)}
                  >
                    <option value="all">All sources</option>
                    <option value="manual">No linked bank account</option>
                    {[...new Set(history
                      .filter((c) => c.bankAccountId != null)
                      .map((c) => String(c.bankAccountId))
                    )].map((id) => {
                      const matchedAccount = accounts.find(
                        (a) => String(a.id) === id
                      );

                      return (
                        <option key={id} value={id}>
                          {matchedAccount
                            ? `${bankFor(matchedAccount).name} ${matchedAccount.accountType === "SAVINGS" ? "Savings" : "Checking"} ••${matchedAccount.accountLast4}`
                            : `Bank account #${id}`}
                        </option>
                      );
                    })}
                  </select>
                </label>

                <button
                  type="button"
                  className="tb-btn tb-btn-outline"
                  onClick={() => {
                    setStartDate("");
                    setEndDate("");
                    setBankFilter("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
          )}

          {showAll && filteredHistory.length === 0 && (
            <p className="sv-history-empty" role="status">
              No contributions match your selected filters.
            </p>
          )}
            <ul hidden={!showAll}>
              {shownHistory.map((c) => {
                const m = makeMoney(c.trip.currency);
                const isPast = past.some((t) => t.tripId === c.trip.tripId);
                return (
                  <li key={c.id} className="sv-history-row">
                    <span className="sv-history-date">{c.date ? shortDate(c.date, c.date.slice(0, 4) !== today.slice(0, 4)) : "Start"}</span>
                    <span className="sv-history-desc">
                      {c.description || "Savings contribution"}
                      {c.forGroup && <em className="sv-group-tag">Group jar</em>}
                      <small>
                        {c.trip.name}
                        {isPast ? " · past trip" : ""}
                        {c.bankAccountId ? (c.removal ? " · back to your bank" : " · from your bank") : ""}
                      </small>
                    </span>
                    <strong className={`tb-num sv-history-amount${c.removal ? " is-removal" : ""}`}>
                      {c.removal ? `−${m(Math.abs(c.amount))}` : `+${m(c.amount)}`}
                    </strong>
                    {!c.initial && c.canDelete && canEditTrip(c.trip) ? (
                      <button
                        type="button"
                        className="sv-icon-btn"
                        aria-label={`Remove the ${m(c.amount)} contribution`}
                        onClick={() => setToRemove({ trip: c.trip, contribution: c })}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    ) : (
                      <span />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>

      {dialog && dialogTrip && canEditTrip(dialogTrip) && (
        <FormDialog
          title={
            dialog.kind === "add"
              ? `Add money · ${dialogTrip.name}`
              : dialog.kind === "mine"
                ? `Your jar · ${dialogTrip.name}`
                : `${dialogTrip.savingsTarget != null ? "Edit" : "Set"} ${dialogTrip.tripJar ? "trip " : ""}goal · ${dialogTrip.name}`
          }
          onClose={closeDialog}
          busy={busy}
        >
          {dialog.kind === "mine" && dialogTrip.myJar ? (
            <MyJarForm
              trip={dialogTrip}
              busy={busy}
              error={formError}
              onCancel={closeDialog}
              onSave={(jar) => run(() => saveMyJar(dialogTrip.tripId, jar))}
            />
          ) : dialog.kind === "add" ? (
            <LogForm
              trip={dialogTrip}
              accounts={accounts}
              busy={busy}
              error={formError}
              onCancel={closeDialog}
              onSave={(contribution) => {
                  if (!canEditTrip(dialogTrip)) return;
                  return run(() => addContribution(dialogTrip.tripId, contribution));
              }}
            />
          ) : (
            <GoalForm
              trip={dialogTrip}
              savings={savingsByTrip[dialogTrip.tripId]}
              busy={busy}
              error={formError}
              onCancel={closeDialog}
              onSave={(goal) => {
                  if (!canEditTrip(dialogTrip)) return;
                  return run(() => saveSavingsGoal(dialogTrip.tripId, goal));
              }}
            />
          )}
        </FormDialog>
      )}

      {toRemove &&
        canEditTrip(tripsById[toRemove.trip.tripId]) &&
        toRemove.contribution.canDelete && (
        <ConfirmDialog
          title="Remove this contribution?"
          busy={busy}
          onCancel={() => setToRemove(null)}
          actions={[
            {
              label: busy ? "Removing..." : "Remove",
              tone: "danger",
              onClick: () =>
                run(
                  async () => {
                    if (
                        !canEditTrip(tripsById[toRemove.trip.tripId]) ||
                        !toRemove.contribution.canDelete
                    ) return;
                    await deleteContribution(toRemove.trip.tripId, toRemove.contribution.id);
                    setToRemove(null);
                  },
                  { inDialog: false }
                ),
            },
          ]}
        >
          <p>
            {makeMoney(toRemove.trip.currency)(toRemove.contribution.amount)} for {toRemove.trip.name}
            {toRemove.contribution.date ? ` on ${shortDate(toRemove.contribution.date, true)}` : ""} comes off your saved total.
            {toRemove.contribution.bankAccountId ? " It goes back to your bank balance." : ""}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
