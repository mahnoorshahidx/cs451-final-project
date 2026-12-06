import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import useNotifications, { markAllRead, markRead } from "../lib/useNotifications";
import { kindOf, timeAgo } from "../lib/notificationKinds";
import "../styles/NotificationBell.css";

const SHOWN = 5;

// The bell in the top-right of a page header: a small panel with the latest notifications
// and a link to the full Notifications page.
export default function NotificationBell() {
  const { notifications, unread, error } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef(null);
  const buttonRef = useRef(null);
  const navigate = useNavigate();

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

  function open(n) {
    if (!n.isRead) markRead(n.id);
    setIsOpen(false);
    navigate(kindOf(n).link(n));
  }

  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <div className="nbell">
      <button
        ref={buttonRef}
        type="button"
        className={`nbell-button ${isOpen ? "is-open" : ""}`}
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={label}
        title="Notifications"
      >
        <Bell size={19} strokeWidth={2} aria-hidden="true" />
        {unread > 0 && <span className="notification-badge" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {isOpen && (
        <div ref={panelRef} className="nbell-panel" role="dialog" aria-label="Latest notifications">
          <div className="nbell-head">
            <h3>Notifications</h3>
            {unread > 0 && (
              <button type="button" className="notification-text-btn" onClick={markAllRead}>Mark all as read</button>
            )}
          </div>

          {error && <p className="notification-error" role="alert">{error}</p>}
          {!error && notifications.length === 0 && <p className="notification-empty">You're all caught up.</p>}

          <ul className="notification-list">
            {notifications.slice(0, SHOWN).map((n) => {
              const { Icon } = kindOf(n);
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

          <Link to="/notifications" className="nbell-all" onClick={() => setIsOpen(false)}>
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
