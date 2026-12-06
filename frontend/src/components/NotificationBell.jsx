import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CalendarClock, UserCheck, UserPlus, X } from "lucide-react";
import {
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "../api/api";
import "../styles/NotificationBell.css";

// What each kind of notification looks like and where clicking it goes
const KINDS = {
  TRIP_REMINDER: { Icon: CalendarClock, link: (n) => (n.tripId ? `/budget-planner/${n.tripId}` : "/trips") },
  TRIP_INVITE: { Icon: UserPlus, link: () => "/shared-trips" },
  MEMBER_JOINED: { Icon: UserCheck, link: (n) => (n.tripId ? `/shared-trips?tripId=${n.tripId}` : "/shared-trips") },
};

function timeAgo(value) {
  if (!value) return "";
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

// Notifications, in the sidebar on every page. Refreshes every 30 seconds.
export default function NotificationBell({ collapsed = false, onNavigate }) {
  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState("");
  const panelRef = useRef(null);
  const buttonRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const data = await getNotifications();
        if (active) {
          setNotifications(Array.isArray(data) ? data : []);
          setError("");
        }
      } catch {
        if (active) setError("Couldn't load notifications.");
      }
    };
    load();
    const interval = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Close on Escape or a click outside
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onClick = (e) => {
      if (!panelRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [isOpen]);

  const unread = notifications.filter((n) => !n.isRead).length;

  async function markRead(id) {
    setNotifications((list) => list.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    try {
      await markNotificationAsRead(id);
    } catch {
      setError("Couldn't mark that as read.");
    }
  }

  async function markAll() {
    setNotifications((list) => list.map((n) => ({ ...n, isRead: true })));
    try {
      await markAllNotificationsAsRead();
    } catch {
      setError("Couldn't mark them as read.");
    }
  }

  function open(n) {
    if (!n.isRead) markRead(n.id);
    setIsOpen(false);
    onNavigate?.();
    const kind = KINDS[n.kind] ?? KINDS.TRIP_REMINDER;
    navigate(kind.link(n));
  }

  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <div className="notification-container">
      <button
        ref={buttonRef}
        type="button"
        className={`sidebar-link notification-toggle ${isOpen ? "is-open" : ""}`}
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={label}
        title={collapsed ? label : undefined}
      >
        <span className="notification-icon-wrap">
          <Bell className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
          {unread > 0 && <span className="notification-badge" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
        </span>
        <span>Notifications</span>
      </button>

      {isOpen && (
        <div ref={panelRef} className="notification-panel" role="dialog" aria-label="Notifications">
          <div className="notification-panel-head">
            <h3>Notifications</h3>
            {unread > 0 && (
              <button type="button" className="notification-text-btn" onClick={markAll}>Mark all as read</button>
            )}
            <button type="button" className="notification-close" onClick={() => setIsOpen(false)} aria-label="Close notifications">
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {error && <p className="notification-error" role="alert">{error}</p>}

          {!error && notifications.length === 0 && (
            <p className="notification-empty">
              Nothing yet. You'll hear about trips starting soon, invitations and friends joining here.
            </p>
          )}

          <ul className="notification-list">
            {notifications.map((n) => {
              const { Icon } = KINDS[n.kind] ?? KINDS.TRIP_REMINDER;
              return (
                <li key={n.id} className={`notification-item ${n.isRead ? "is-read" : "is-unread"}`}>
                  <button type="button" className="notification-open" onClick={() => open(n)}>
                    <span className="notification-kind" aria-hidden="true"><Icon size={16} /></span>
                    <span className="notification-text">
                      {!n.isRead && <span className="tb-sr-only">Unread: </span>}
                      {n.message}
                      <small>{timeAgo(n.createdAt)}</small>
                    </span>
                    {!n.isRead && <span className="notification-dot" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
