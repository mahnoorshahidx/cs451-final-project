import { useNavigate } from "react-router-dom";
import { Bell, X } from "lucide-react";
import Sidebar from "../components/Sidebar";
import useNotifications, { clearRead, markAllRead, markRead, removeNotification } from "../lib/useNotifications";
import { kindOf, timeAgo } from "../lib/notificationKinds";
import "../styles/Dashboard.css";
import "../styles/NotificationBell.css";

// Every notification: trip reminders, invitations and friends joining your trips
function NotificationRow({ n, onOpen }) {
  const kind = kindOf(n);
  const Icon = kind.Icon;
  return (
    <li className={`notification-item npage-item ${n.isRead ? "is-read" : "is-unread"}`}>
      <button type="button" className="notification-open" onClick={() => onOpen(n)}>
        <span className="notification-kind" aria-hidden="true"><Icon size={17} /></span>
        <span className="notification-text">
          <span className="npage-kind">{kind.label}</span>
          {n.message}
          <small>{timeAgo(n.createdAt)}</small>
        </span>
        {!n.isRead && <span className="notification-dot" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="npage-remove"
        onClick={() => removeNotification(n.id)}
        aria-label={`Remove notification: ${n.message}`}
        title="Remove"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

// Every notification: new (unread) ones first, then earlier ones you've already seen
export default function Notifications() {
  const { notifications, unread, loaded, error } = useNotifications();
  const navigate = useNavigate();

  const fresh = notifications.filter((n) => !n.isRead);
  const earlier = notifications.filter((n) => n.isRead);

  function open(n) {
    if (!n.isRead) markRead(n.id);
    navigate(kindOf(n).link(n));
  }

  return (
    <div className="dashboard-page">
      <aside className="dashboard-sidebar">
        <Sidebar />
      </aside>

      <main className="dashboard-main npage">
        <header className="npage-header">
          <div>
            <span className="tb-kicker">{unread > 0 ? `${unread} new` : "All caught up"}</span>
            <h1 className="tb-wide">Notifications</h1>
            <p>Trip reminders, invitations and friends joining your trips.</p>
          </div>
          {unread > 0 && (
            <button type="button" className="tb-btn tb-btn-outline" onClick={markAllRead}>Mark all as read</button>
          )}
        </header>

        {!loaded && <p className="notification-empty" role="status">Loading...</p>}
        {error && <p className="notification-error" role="alert">{error}</p>}

        {loaded && !error && notifications.length === 0 && (
          <section className="npage-card npage-empty">
            <Bell size={28} aria-hidden="true" />
            <p>Nothing here yet. Trip reminders, invitations and friends joining your trips show up here.</p>
          </section>
        )}

        {fresh.length > 0 && (
          <section className="npage-section" aria-labelledby="npage-new">
            <h2 id="npage-new" className="npage-section-title">New <span>{fresh.length}</span></h2>
            <ul className="notification-list npage-card npage-list">
              {fresh.map((n) => <NotificationRow key={n.id} n={n} onOpen={open} />)}
            </ul>
          </section>
        )}

        {earlier.length > 0 && (
          <section className="npage-section" aria-labelledby="npage-earlier">
            <div className="npage-section-head">
              <h2 id="npage-earlier" className="npage-section-title">Earlier <span>{earlier.length}</span></h2>
              <button type="button" className="notification-text-btn" onClick={clearRead}>Clear read</button>
            </div>
            <ul className="notification-list npage-card npage-list">
              {earlier.map((n) => <NotificationRow key={n.id} n={n} onOpen={open} />)}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
