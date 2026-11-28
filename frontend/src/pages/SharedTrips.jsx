import { useEffect, useMemo, useState } from "react";

import {
  ArrowLeft, ArrowRight, CalendarDays, Check,
  CheckCircle2, ClipboardList, Copy, Link2, MapPin,
  MessageCircle, Plane, Share2, UserPlus, Wallet,
  Plus, CircleHelp,
} from "lucide-react";

import Sidebar from "../components/Sidebar";

import "../styles/Dashboard.css";

import "../styles/SharedTrips.css";

import { Link, useSearchParams } from "react-router-dom";

import {
  getBudgetOverview,
  getSavings,
  getBudget,
  listSharedTrips,
  listTripMembers,
  createTripInvitation,
  listTripInvitations,
} from "../api/api";

import useDestinationPhoto from "../lib/useDestinationPhoto";

import { getCurrentUser } from "../api/client";

const ACTIVITY_META = {
  contribution: { label: "Contribution", Icon: Wallet },
  comment: { label: "Comment", Icon: MessageCircle },
  plan: { label: "Plan update", Icon: ClipboardList },
  member: { label: "Member update", Icon: UserPlus },
};

const money = (amount, currency = "USD") =>
  Number(amount ?? 0).toLocaleString("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  });

const day = (dateString) =>
  new Date(`${dateString}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const dateRange = (trip) =>
  `${day(trip.startDate)} – ${day(trip.endDate)}, ${trip.endDate.slice(0, 4)}`;

const contributed = (trip) => Number(trip.savedAmount ?? 0);

const percentFunded = (trip) =>
  trip.budget > 0 ? Math.min(100, Math.round((contributed(trip) / trip.budget) * 100)) : 0;

function AvatarStack({ members }) {
  return (
    <div className="st-avatars" aria-label={`${members.length} trip members`}>
      {members.slice(0, 5).map((member, index) => (
        <span className={`st-avatar st-avatar-${index % 4}`} title={member.name} key={member.id}>
          {member.initials}
        </span>
      ))}
      {members.length > 5 && <span className="st-avatar st-avatar-extra">+{members.length - 5}</span>}
    </div>
  );
}

function ScreenHeading({ eyebrow, title, description, onBack, action }) {
  return (
    <div className="st-screen-head">
      <div>
        <button className="st-back" type="button" onClick={onBack}><ArrowLeft size={17} /> Back</button>
        <p className="st-eyebrow">{eyebrow}</p>
        <h1 className="st-screen-title">{title}</h1>
        <p className="st-description">{description}</p>
      </div>
      {action}
    </div>
  );
}

function initials(name = "") {
  return name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "Y";
}

// One shared trip as a box led by its headcount: who's joined, open seats, then the trip
function CrewCard({ trip, me, onOpen, onInvite }) {
  const joined = trip.members.length;
  const planned = Math.max(joined, Number(trip.numberOfTravelers) || 1);
  const open = planned - joined;
  const pct = percentFunded(trip);

  return (
    <li className="st-crew">
      <div className="st-crew-top">
        <div className="st-crew-count">
          <span className="tb-num"><b>{joined}</b>/{planned}</span>
          <small>{planned === 1 ? "traveler" : "travelers"} joined</small>
        </div>
        <div className="st-crew-people" aria-label={`${joined} of ${planned} travelers joined`}>
          <span className="st-seat is-you" title={me}>{initials(me)}</span>
          {trip.members.filter((m) => !m.you).slice(0, 3).map((m, i) => (<span key={m.id ?? i} className="st-seat is-member">{initials(m.name)}</span>
          ))}
          {Array.from({ length: Math.min(open, 3) }, (_, i) =>
            trip.role === "OWNER" ? (
              <button
                key={`open-${i}`}
                type="button"
                className="st-seat is-open"
                onClick={() => onInvite(trip)}
                aria-label={`Invite a traveler to ${trip.title}`}
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            ) : (
              <span
                key={`open-${i}`}
                className="st-seat is-open"
                aria-label="Open traveler seat"
              >
                <Plus size={15} aria-hidden="true" />
              </span>
            )
          )}
          {open > 3 && <span className="st-seat-more">+{open - 3}</span>}
        </div>
        <span className="st-crew-seats">{open > 0 ? `${open} seat${open === 1 ? "" : "s"} open` : "Everyone's in"}</span>
      </div>

      <div className="st-crew-body">
        <strong>{trip.title}</strong>
        <span><MapPin size={14} aria-hidden="true" /> {trip.destination}</span>
        <span><CalendarDays size={14} aria-hidden="true" /> {dateRange(trip)}</span>
        {trip.budget != null ? (
          <div className="st-crew-money">
            <span><b>{money(contributed(trip), trip.currency)}</b> saved together · {pct}%</span>
            <span className="st-crew-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
          </div>
        ) : (
          <span>Budget not set</span>
        )}
      </div>

      <div className="st-crew-actions">
        {trip.role === "OWNER" && (
          <button
            type="button"
            className="tb-btn tb-btn-outline"
            onClick={() => onInvite(trip)}
          >
            <UserPlus size={16} aria-hidden="true" /> Invite
          </button>
        )}
        <button type="button" className="tb-btn tb-btn-primary" onClick={() => onOpen(trip)}>
          Open <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

const STEPS = [
  { Icon: Plane, title: "Pick a trip", text: "Choose one of the trips you've already planned." },
  { Icon: Link2, title: "Send the link", text: "Copy the invite link and drop it in your group chat." },
  { Icon: MessageCircle, title: "Plan together", text: "Everyone sees the budget, savings and plans in one place." },
];

function HowItWorks({ onClose, onStart }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="tb-dialog-backdrop" onMouseDown={onClose}>
      <div className="tb-dialog st-how" role="dialog" aria-modal="true" aria-labelledby="st-how-title" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="st-how-title" className="tb-wide">How sharing works</h2>
        <ol>
          {STEPS.map(({ Icon, title, text }) => (
            <li key={title}>
              <span className="st-how-icon" aria-hidden="true"><Icon size={18} /></span>
              <div>
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            </li>
          ))}
        </ol>
        <div className="tb-dialog-actions">
          <button type="button" className="tb-btn tb-btn-ghost" onClick={onClose}>Close</button>
          <button type="button" className="tb-btn tb-btn-accent" onClick={onStart}>Invite your crew</button>
        </div>
      </div>
    </div>
  );
}

function WelcomeScreen({ setView, sharedTrips, onOpenTrip, onInvite }) {
  const [showHow, setShowHow] = useState(false);
  const me = getCurrentUser()?.name || "You";

  return (
    <>
      <header className="st-page-head">
        <div>
          <span className="tb-kicker">Shared trips</span>
          <h1 className="tb-wide">Plan together</h1>
          <p>Bring your travel buddies into one place for budgets, savings and plans.</p>
        </div>
        <div className="st-page-actions">
          <button type="button" className="st-how-link" onClick={() => setShowHow(true)}>
            <CircleHelp size={17} aria-hidden="true" /> How it works
          </button>
          <button type="button" className="tb-btn tb-btn-accent" onClick={() => setView("share")}>
            <UserPlus size={18} aria-hidden="true" /> Invite your crew
          </button>
        </div>
      </header>

      {sharedTrips.length > 0 ? (
        <section className="st-crews" aria-labelledby="st-yours">
          <h2 id="st-yours" className="tb-kicker">Your crews · {sharedTrips.length}</h2>
          <ul>
            {sharedTrips.map((trip) => (
              <CrewCard key={trip.id} trip={trip} me={me} onOpen={onOpenTrip} onInvite={onInvite} />
            ))}
          </ul>
        </section>
      ) : (
        <section className="st-empty">
          <div className="st-empty-seats" aria-hidden="true">
            <span className="st-seat is-you">{initials(me)}</span>
            <span className="st-seat is-open"><Plus size={16} /></span>
            <span className="st-seat is-open"><Plus size={16} /></span>
          </div>
          <h2 className="tb-wide">No crew yet</h2>
          <p>Pick one of your trips and invite your travel buddies to plan it with you.</p>
          <button type="button" className="tb-btn tb-btn-primary" onClick={() => setView("share")}>
            <Share2 size={17} aria-hidden="true" /> Share a trip
          </button>
        </section>
      )}

      {showHow && (
        <HowItWorks
          onClose={() => setShowHow(false)}
          onStart={() => {
            setShowHow(false);
            setView("share");
          }}
        />
      )}
    </>
  );
}

function InviteLinkPanel({ trip, onInvitationCreated }) {
  const [role, setRole] = useState("VIEWER");
  const [inviteLink, setInviteLink] = useState("");
  const [generating, setGenerating] = useState(false);
  const [copyState, setCopyState] = useState("idle");
  const [error, setError] = useState("");

  async function generateLink() {
    if (trip.role !== "OWNER" || generating || inviteLink) {
      return;
    }

    setGenerating(true);
    setError("");

    try {
      const invitation = await createTripInvitation(
        trip.id,
        role
      );

      setInviteLink(
        window.location.origin + invitation.invitePath
      );
      onInvitationCreated(trip.id);
    } catch (err) {
      setError(
        err.message || "Unable to create invitation."
      );
    } finally {
      setGenerating(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="st-panel st-invite-panel">
      <div className="st-invite-icon">
        <Link2 size={24} />
      </div>

      <p className="st-eyebrow">INVITE YOUR CREW</p>

      <h2>Create an invitation</h2>

      <p className="st-subtle">
        Invite someone to join {trip.title}.
        Choose their access permissions below.
      </p>

      <label htmlFor="invite-role">
        Member permissions
      </label>

      <select
        id="invite-role"
        value={role}
        onChange={(event) => setRole(event.target.value)}
        disabled={generating || Boolean(inviteLink)}
      >
        <option value="VIEWER">Viewer</option>
        <option value="EDITOR">Editor</option>
      </select>

      <p className="st-subtle">
        {role === "EDITOR"
          ? "Can view and edit shared trip details."
          : "Can view shared trip details."}
      </p>

      {!inviteLink && (
        <button
          className="st-button st-button-primary st-button-full"
          type="button"
          onClick={generateLink}
          disabled={generating}
        >
          <Link2 size={18} />

          {generating
            ? "Generating invitation..."
            : "Generate invitation link"}
        </button>
      )}

      {inviteLink && (
        <>
          <div
            className="st-link-preview"
            style={{ overflowWrap: "anywhere" }}
          >
            {inviteLink}
          </div>

          <button
            className="st-button st-button-primary st-button-full"
            type="button"
            onClick={copyLink}
          >
            {copyState === "copied"
              ? <Check size={18} />
              : <Copy size={18} />}

            {copyState === "copied"
              ? "Invitation copied"
              : "Copy invitation link"}
          </button>
        </>
      )}

      {copyState === "error" && (
        <p className="st-error" role="status">
          Clipboard unavailable. Copy the link manually.
        </p>
      )}

      {error && (
        <p className="st-error" role="alert">
          {error}
        </p>
      )}

      <p className="st-disclaimer">
        Each invitation link can be used once
        and expires after seven days.
      </p>
    </div>
  );
}

function ShareScreen({ trips, selectedTrip, chooseTrip,
  onBack, tripsLoading, tripsError, onInvitationCreated, }) {
  return (
    <section>
      <ScreenHeading
        eyebrow="INVITE YOUR CREW"
        title="Share an existing trip"
        description="Choose a trip you've already created, or create a new trip."
        onBack={onBack}
      />

      <div className="st-share-grid">
        <div className="st-panel st-select-panel">
          <h2>Choose a trip</h2>
          <p className="st-subtle">
            Select one of your saved trips to share.
          </p>

          <div className="st-pick-list">
            {tripsLoading && (
              <p className="st-subtle">Loading your trips...</p>
            )}

            {tripsError && (
              <p className="st-error" role="alert">
                Unable to load trips: {tripsError}
              </p>
            )}

            {!tripsLoading && !tripsError && trips.length === 0 && (
              <p className="st-subtle">
                You haven't created any trips yet.
              </p>
            )}

            {trips.map((trip) => {
              const isSelected =
                String(selectedTrip?.id) === String(trip.id);

              return (
                <button
                  key={trip.id}
                  className={`st-pick ${isSelected ? "is-selected" : ""}`}
                  type="button"
                  onClick={() => chooseTrip(trip.id)}
                  aria-pressed={isSelected}
                >
                  <span className="st-pick-icon">
                    <Plane size={19} />
                  </span>

                  <span className="st-pick-info">
                    <strong>{trip.name}</strong>
                    <small>
                      {trip.destination} · {trip.numberOfTravelers} travelers
                    </small>
                  </span>

                  {isSelected ? (
                    <CheckCircle2
                      className="st-pick-check"
                      size={22}
                    />
                  ) : (
                    <span className="st-radio-ring" />
                  )}
                </button>
              );
            })}

            {/* Always the last option */}
            <Link
              to="/create-trip"
              className="st-pick"
              style={{ textDecoration: "none" }}
            >
              <span className="st-pick-icon">+</span>

              <span className="st-pick-info">
                <strong>Create Trip</strong>
                <small>Start planning a new trip</small>
              </span>

              <ArrowRight size={20} />
            </Link>
          </div>
        </div>

        {selectedTrip && (
          <InviteLinkPanel
            key={selectedTrip.id}
            trip={selectedTrip}
            onInvitationCreated={onInvitationCreated}
          />
        )}
      </div>
    </section>
  );
}

// Stable, readable contributor colors for the donut, legend, and activity feed.
const CONTRIBUTOR_COLORS = [
  // The app palette: sage, coast blue, marigold, coral, navy, olive
  "#6C8569", "#638FB3", "#E9AB42", "#DB6E5F", "#213253", "#C9C8A3",
];

function ContributionDonut({ amount, budget, segments, label }) {
  const total = Number(budget) || 0;
  const percentage = total > 0
    ? Math.min(100, Math.round((amount / total) * 100))
    : 0;

  // Each segment fills its contributor's portion of the trip budget.
  // Any remaining circumference stays unfilled.
  const arcs = segments.reduce((list, segment) => {
    const used = list.reduce((sum, arc) => sum + arc.length, 0);
    const available = Math.max(0, 100 - used);
    const length = total > 0
      ? Math.min(available, (segment.amount / total) * 100)
      : 0;
    return [...list, { ...segment, length, offset: -used }];
  }, []);

  return (
    <div
      className="st-donut"
      role="img"
      aria-label={`${label}: ${percentage}% of the trip budget saved`}
    >
      <svg viewBox="0 0 42 42" aria-hidden="true">
        <circle
          cx="21" cy="21" r="16" fill="none"
          className="st-donut-track" strokeWidth="4.5"
        />
        {arcs.map((arc) => (
          <circle
            key={arc.id}
            cx="21" cy="21" r="16"
            fill="none"
            pathLength="100"
            stroke={arc.color}
            strokeWidth="4.5"
            strokeDasharray={`${arc.length} ${100 - arc.length}`}
            strokeDashoffset={arc.offset}
          />
        ))}
      </svg>
      <span className="st-donut-value">
        <strong>{percentage}%</strong>
        <small>SAVED</small>
      </span>
    </div>
  );
}

function DetailScreen({ trip, onBack, onShare }) {
  const [photo, clearPhoto] = useDestinationPhoto(trip.destination);
  const [savings, setSavings] = useState(null);
  const [savingsLoading, setSavingsLoading] = useState(true);
  const [savingsError, setSavingsError] = useState("");
  const [selectedContributor, setSelectedContributor] = useState("all");

  useEffect(() => {
    // This screen remounts for each trip (key={trip.id}), so state starts fresh
    let active = true;

    getSavings(trip.id)
      .then((data) => {
        if (active) setSavings(data);
      })
      .catch((error) => {
        if (active) setSavingsError(error.message || "Could not load savings.");
      })
      .finally(() => {
        if (active) setSavingsLoading(false);
      });

    return () => { active = false; };
  }, [trip.id]);

  // Group savings using the attribution provided by the backend
  const savingsEntries = useMemo(() => {
    if (!savings) return [];

    const history = (savings.contributions ?? []).map((entry) => {
      const addedByYou = entry.addedByYou === true;

      return {
        id: `savings-${entry.id}`,

        contributorId: addedByYou
          ? "self"
          : "other",

        contributorName: addedByYou
          ? "You"
          : "Other contributions",

        amount: Number(entry.amount) || 0,
        date: entry.date || null,
        description: entry.description || "Savings contribution",
        initial: false,
      };
    });

    const initial = Number(savings.initialSavedAmount) || 0;

    if (initial > 0) {
      history.push({
        id: "initial-savings",
        contributorId: "initial",
        contributorName: "Starting balance",
        amount: initial,
        date: null,
        description: "Already saved when the savings goal was created",
        initial: true,
      });
    }

    return history;
  }, [savings]);

  const contributors = useMemo(() => {
    const groups = new Map();
    for (const entry of savingsEntries) {
      const existing = groups.get(entry.contributorId);
      if (existing) {
        existing.amount += entry.amount;
      } else {
        groups.set(entry.contributorId, {
          id: entry.contributorId,
          name: entry.contributorName,
          amount: entry.amount,
        });
      }
    }
    return [...groups.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((person, index) => ({
        ...person,
        color: CONTRIBUTOR_COLORS[index % CONTRIBUTOR_COLORS.length],
      }));
  }, [savingsEntries]);

  const selectedPerson = contributors.find((p) => p.id === selectedContributor);
  const savedTotal = savings
    ? Number(savings.savedAmount ?? 0)
    : Number(trip.savedAmount ?? 0);
  const displayedAmount = selectedContributor === "all"
    ? savedTotal
    : (selectedPerson?.amount ?? 0);
  const chartSegments = selectedPerson
    ? [selectedPerson]
    : contributors.length > 0
      ? contributors
      : displayedAmount > 0
        ? [{ id: "unattributed", amount: displayedAmount, color: "#9BA9B5" }]
        : [];

  // Savings entries are real backend activity. Additional collaboration
  // activity can join this feed once the membership system supports it.
  const activityEvents = [
    ...savingsEntries.map((entry) => ({
      id: entry.id,
      type: "contribution",
      actorId: entry.contributorId,
      actor: entry.contributorName,
      summary: entry.initial ? "Starting savings" : "Savings added",
      details: entry.description,
      amount: entry.amount,
      date: entry.date,
    })),
    ...(trip.activities ?? []),
  ]
    .filter((event) =>
      selectedContributor === "all" ||
      String(event.actorId ?? event.contributorId ?? "") === selectedContributor
    )
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));


  return (
    <section className="st-detail-screen">
      <button className="st-back" type="button" onClick={onBack}><ArrowLeft size={17} /> Back</button>

      <header className="st-detail-hero">
        {photo?.imageUrl && (
          <img
            className="st-detail-hero-photo"
            src={photo.imageUrl}
            alt=""
            onError={clearPhoto}
          />
        )}

        <div className="st-detail-hero-content">
          <div className="st-detail-labels"><span className="st-status-inverse">{trip.status}</span><span><CalendarDays size={15} /> {dateRange(trip)}</span></div>
          <h1>{trip.title}</h1>
          <p><MapPin size={17} />{trip.destination}</p>
          <div className="st-detail-crew">
            <AvatarStack members={trip.members} />

            <span>
              {trip.members.length === 1
                ? "Just you so far"
                : `${trip.members.length} travelers planning together`}
            </span>

            {trip.role === "OWNER" && (
              <button type="button" onClick={onShare}>
                <UserPlus size={17} /> Invite more
              </button>
            )}
          </div>
        </div>

        {photo?.photographerUrl && photo?.unsplashUrl && (
          <p className="st-detail-photo-credit">
            Photo by{" "}
            <a
              href={photo.photographerUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {photo.photographer}
            </a>
            {" "}on{" "}
            <a
              href={photo.unsplashUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Unsplash
            </a>
          </p>
        )}

      </header>

      <div className="st-stat-grid">
        <article className="st-panel st-contribution-card">
          <ContributionDonut
            amount={displayedAmount}
            budget={trip.budget}
            segments={chartSegments}
            label={selectedPerson?.name || "All contributors"}
          />

          <div className="st-contribution-info">
            <div className="st-contribution-topline">
              <p className="st-eyebrow">GROUP CONTRIBUTION</p>
              <label className="st-contributor-filter">
                <span>Traveler</span>
                <select
                  value={selectedContributor}
                  onChange={(event) => setSelectedContributor(event.target.value)}
                  aria-label="Filter contributions by traveler"
                  disabled={savingsLoading || contributors.length === 0}
                >
                  <option value="all">All travelers</option>
                  {contributors.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {trip.budget != null ? (
              <h2>
                {money(displayedAmount, trip.currency)}
                <span> of {money(trip.budget, trip.currency)}</span>
              </h2>
            ) : (
              <h2>Budget not set</h2>
            )}

            <p>
              {selectedPerson
                ? `Showing contributions: ${selectedPerson.name}.`
                : "Savings recorded in Budget & Savings."}
            </p>

            {savingsLoading && <p role="status">Loading contribution history...</p>}
            {savingsError && (
              <p className="st-error" role="alert">{savingsError}</p>
            )}

            {contributors.length > 0 && (
              <div className="st-contributor-legend" aria-label="Contribution totals by traveler">
                {contributors
                  .filter((person) => selectedContributor === "all" || person.id === selectedContributor)
                  .map((person) => (
                    <span className="st-contributor-legend-item" key={person.id}>
                      <span className="st-contributor-swatch" style={{ backgroundColor: person.color }} />
                      {person.name}: {money(person.amount, trip.currency)}
                    </span>
                  ))}
              </div>
            )}
          </div>
        </article>
      </div>

      <div className="st-detail-grid">
        <div className="st-timeline-column">
          <div className="st-timeline-header">
            <div>
              <p className="st-eyebrow">SAVINGS & ACTIVITY</p>
              <h2>What your crew is doing</h2>
            </div>
            <span>Newest first</span>
          </div>

          <div className="st-activity-list">
            {!savingsLoading && !savingsError && activityEvents.length === 0 && (
              <p className="st-subtle">No recorded contributions or activity for this selection.</p>
            )}
            {activityEvents.map((activity) => {
              const meta = ACTIVITY_META[activity.type] || ACTIVITY_META.contribution;
              const Icon = meta.Icon;
              const color = contributors.find((p) => p.id === String(activity.actorId))?.color;
              return (
                <article className={`st-activity st-activity-${activity.type}`} key={activity.id}>
                  <div
                    className="st-activity-symbol"
                    style={color ? { color, borderColor: color } : undefined}
                  >
                    <Icon size={20} />
                  </div>
                  <div
                    className="st-panel st-activity-body"
                    style={color ? { borderLeft: `3px solid ${color}` } : undefined}
                  >
                    <div className="st-activity-top">
                      <div>
                        <p className="st-eyebrow">{meta.label}</p>
                        <h3>{activity.summary}</h3>
                      </div>
                      <time dateTime={activity.date || undefined}>
                        {activity.date
                          ? new Date(`${activity.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                          : "Starting balance"}
                      </time>
                    </div>
                    <p className="st-activity-details">{activity.details}</p>
                    <div className="st-activity-footer">
                      {activity.actor === "You"
                        ? "Added by you"
                        : activity.actor === "Starting balance"
                          ? "Starting balance"
                          : "Contributor not identified"}
                      {activity.amount != null && (
                        <strong>+{money(activity.amount, trip.currency)}</strong>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        <aside className="st-detail-aside" aria-label="Shared trip information">
          <section className="st-panel st-aside-panel">
            <header><h2>Trip members</h2><span className="st-small-pill">{trip.members.length}</span></header>
            <div className="st-member-list">
              {trip.members.map((member, index) => (
                <div className="st-member" key={member.id}>
                  <span className={`st-avatar st-avatar-${index % 4}`}>{member.initials}</span>
                  <div className="st-member-info">
                    <strong>
                      {member.name}{member.you ? " (You)" : ""}
                    </strong>

                    <span>
                      {member.role.charAt(0) +
                        member.role.slice(1).toLowerCase()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {trip.role === "OWNER" && (
              <button
                className="st-aside-action"
                type="button"
                onClick={onShare}
              >
                <UserPlus size={17} /> Invite more members
              </button>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}

export default function SharedTrips() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTripId = searchParams.get("tripId");

  const [screen, setScreen] = useState("welcome");

  const view = requestedTripId ? "detail" : screen;
  // Trips loaded from the existing backend
  const [savedTrips, setSavedTrips] = useState([]);
  const [joinedTrips, setJoinedTrips] = useState([]);
  const [membersByTrip, setMembersByTrip] = useState({});
  const [pendingByTrip, setPendingByTrip] = useState({});
  const [tripsLoading, setTripsLoading] = useState(true);
  const [tripsError, setTripsError] = useState("");

  const [selectedTripId, setSelectedTripId] = useState(null);

  // Load owned trips, joined trips and actual trip members
  useEffect(() => {
    let active = true;

    async function loadTrips() {
      try {
        const [ownedData, joinedData] = await Promise.all([
          getBudgetOverview(),
          listSharedTrips(),
        ]);

        const owned = Array.isArray(ownedData)
          ? ownedData
          : [];

        const joined = Array.isArray(joinedData)
          ? joinedData
          : [];

        const tripIds = [
          ...new Set([
            ...owned.map((trip) => trip.tripId),
            ...joined.map((trip) => trip.id),
          ]),
        ];

        const memberEntries = await Promise.all(
          tripIds.map(async (tripId) => {
            const members = await listTripMembers(tripId);

            return [
              String(tripId),
              Array.isArray(members) ? members : [],
            ];
          })
        );

        // Retrieve pending invitations for owned trips only
        const pendingEntries = await Promise.all(
          owned.map(async (trip) => {
            const invitations = await listTripInvitations(
              trip.tripId
            );

            const pending = Array.isArray(invitations)
              ? invitations.filter(
                (invite) => invite.status === "PENDING"
              )
              : [];

            return [
              String(trip.tripId),
              pending.length,
            ];
          })
        );

        const joinedWithFinances = await Promise.all(
          joined.map(async (trip) => {
            const [budget, savings] = await Promise.all([
              getBudget(trip.id),
              getSavings(trip.id),
            ]);

            return {
              ...trip,
              budgetTotal: budget?.totalBudget ?? null,
              savedAmount: savings?.savedAmount ?? 0,
            };
          })
        );

        if (active) {
          setSavedTrips(owned);
          setJoinedTrips(joinedWithFinances);
          setMembersByTrip(
            Object.fromEntries(memberEntries)
          );

          setPendingByTrip(
            Object.fromEntries(pendingEntries)
          );
        }
      } catch (error) {
        if (active) {
          setTripsError(
            error.message || "Unable to load shared trips."
          );
        }
      } finally {
        if (active) {
          setTripsLoading(false);
        }
      }
    }

    loadTrips();

    return () => {
      active = false;
    };
  }, []);

  // Adapt owned and joined trips to the existing UI
  const availableTrips = useMemo(() => {
    const owned = savedTrips.map((trip) => ({
      ...trip,
      id: trip.tripId,
      role: "OWNER",
    }));

    const allTrips = [...owned, ...joinedTrips];

    return allTrips.map((trip) => ({
      ...trip,
      title: trip.name,
      status: "planning",

      budget:
        trip.budgetTotal == null
          ? null
          : Number(trip.budgetTotal),

      savedAmount: Number(trip.savedAmount ?? 0),
      currency: trip.currency || "USD",

      members: (membersByTrip[String(trip.id)] ?? [])
        .map((member) => ({
          id: member.userId,
          name: member.name,
          initials: initials(member.name),
          role: member.role,
          joinedAt: member.joinedAt,
          you: member.you,
          email: member.email,
        })),

      plans: [],
      activities: [],
    }));
  }, [savedTrips, joinedTrips, membersByTrip]);

  // Find the exact trip requested through the URL
  const detailTrip = availableTrips.find(
    (trip) => String(trip.id) === requestedTripId
  ) || null;

  // Trips joined through invitations or owned with other members
  const sharedTrips = availableTrips.filter(
    (trip) =>
      trip.role !== "OWNER" ||
      trip.members.some(
        (member) => member.role !== "OWNER"
      ) ||
      (pendingByTrip[String(trip.id)] ?? 0) > 0
  );

  // Only owned trips can be used to invite new members
  const ownedTrips = availableTrips.filter(
    (trip) => trip.role === "OWNER"
  );

  // Only select owned trips for the invitation screen
  const selectedTrip = ownedTrips.find(
    (trip) => String(trip.id) === String(selectedTripId)
  ) || ownedTrips[0] || null;

  // Update the pending invitation count after successful creation
  function handleInvitationCreated(tripId) {
    setPendingByTrip((previous) => ({
      ...previous,
      [String(tripId)]:
        (previous[String(tripId)] ?? 0) + 1,
    }));
  }

  function navigate(nextView) {
    setScreen(nextView);

    if (requestedTripId) {
      setSearchParams({}, { replace: true });
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openTrip(trip) {
    setSearchParams({
      tripId: String(trip.id),
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="dashboard-page shared-trips-page">
      <aside className="dashboard-sidebar">
        <Sidebar />
      </aside>

      <main className="dashboard-main shared-trips-main">

        {tripsLoading && (
          <p className="st-subtle" role="status">
            Loading your shared trips...
          </p>
        )}

        {tripsError && (
          <p className="st-error" role="alert">
            {tripsError}
          </p>
        )}

        {view === "welcome" && !tripsLoading && !tripsError && (
          <WelcomeScreen
            setView={navigate}
            sharedTrips={sharedTrips}
            onOpenTrip={openTrip}
            onInvite={(trip) => {
              setSelectedTripId(trip.id);
              navigate("share");
            }}
          />
        )}

        {view === "share" && (
          <ShareScreen
            trips={ownedTrips}
            selectedTrip={selectedTrip}
            chooseTrip={setSelectedTripId}
            onBack={() => navigate("welcome")}
            tripsLoading={tripsLoading}
            tripsError={tripsError}
            onInvitationCreated={handleInvitationCreated}
          />
        )}
        {view === "detail" && detailTrip && (
          <DetailScreen
            key={detailTrip.id}
            trip={detailTrip}
            onBack={() => navigate("welcome")}
            onShare={() => {
              if (detailTrip.role !== "OWNER") return;

              setSelectedTripId(detailTrip.id);
              navigate("share");
            }}
          />
        )}

        {view === "detail" &&
          !tripsLoading &&
          !tripsError &&
          !detailTrip && (
            <section className="st-empty">
              <h2 className="tb-wide">Trip unavailable</h2>

              <p>
                This trip does not exist or you no longer
                have access to it.
              </p>

              <button
                type="button"
                className="tb-btn tb-btn-primary"
                onClick={() => navigate("welcome")}
              >
                Back to Shared Trips
              </button>
            </section>
          )}

      </main>
    </div>
  );
}
