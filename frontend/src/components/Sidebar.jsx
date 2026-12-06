import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  House,
  LogOut,
  Plane,
  Plus,
  Search,
  Settings,
  TrendingUp,
  Users,
  Wallet,
  Landmark,
  Menu,
  X,
} from "lucide-react";
import { clearSession } from "../api/client";
import TripbudgetMark from "./TripbudgetMark";
import useNotifications from "../lib/useNotifications";
import "../styles/Sidebar.css";

// Grouped by what people do most: their trips first, then money, then planning.
// Bank accounts are set up once, so they sit at the bottom with Settings.
const menuGroups = [
  {
    label: "Trips",
    items: [
      { name: "Home", path: "/dashboard", Icon: House },
      { name: "My Trips", path: "/trips", Icon: Plane },
      { name: "Shared Trips", path: "/shared-trips", Icon: Users },
    ],
  },
  {
    label: "Money",
    items: [
      { name: "Budget", path: "/budget-planner", Icon: Wallet },
      { name: "Savings", path: "/savings-planner", Icon: TrendingUp },
    ],
  },
  {
    label: "Plan",
    items: [
      { name: "Search", path: "/search", Icon: Search },
      { name: "Itinerary", path: "/itineraries", Icon: CalendarDays },
    ],
  },
];

function Sidebar() {
  const { unread } = useNotifications();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobileMenu = () => setMobileOpen(false);

  const linkClass = ({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`;

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="sidebar-header">
        <button
          type="button"
          className="sidebar-mobile-toggle"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
        <NavLink
            to="/dashboard"
            className="sidebar-brand"
            title="TripJar home"
            onClick={closeMobileMenu}
          >
          <TripbudgetMark size={34} />
          <span className="tb-wide">TripJar</span>
        </NavLink>

        <button
          type="button"
          className="sidebar-toggle"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Main">
        {/* The most common action, always one click away */}
        <NavLink
          to="/create-trip"
          title="New trip"
          aria-label="New trip"
          className={({ isActive }) => `sidebar-new-trip ${isActive ? "active" : ""}`}
          onClick={closeMobileMenu}
        >
          <Plus className="sidebar-icon" size={19} strokeWidth={2.4} aria-hidden="true" />
          <span>New trip</span>
        </NavLink>

        {menuGroups.map(({ label, items }) => {
          const headingId = `sidebar-group-${label.toLowerCase()}`;
          return (
            <div key={label} className="sidebar-group" role="group" aria-labelledby={headingId}>
              <p id={headingId} className="sidebar-group-label">{label}</p>
              {items.map(({ name, path, Icon }) => (
                <NavLink
                  key={path}
                  to={path}
                  title={name}
                  aria-label={name}
                  className={linkClass}
                  onClick={closeMobileMenu}
                >
                  <Icon className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
                  <span>{name}</span>
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <NavLink
          to="/notifications"
          title={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className={linkClass}
          onClick={closeMobileMenu}
        >
          <Bell className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
          <span>Notifications</span>
          {unread > 0 && <b className="sidebar-count" aria-hidden="true">{unread > 9 ? "9+" : unread}</b>}
        </NavLink>

        <NavLink
          to="/bank-connection"
          title="Bank accounts"
          aria-label="Bank accounts"
          className={linkClass}
          onClick={closeMobileMenu}
        >
          <Landmark className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
          <span>Bank accounts</span>
        </NavLink>

        <NavLink
          to="/settings"
          title="Settings"
          aria-label="Settings"
          className={linkClass}
          onClick={closeMobileMenu}
        >
          <Settings className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
          <span>Settings</span>
        </NavLink>

        {/* Logging out clears the saved token, then goes back to the landing page */}
        <NavLink
          to="/"
          onClick={() => {
            closeMobileMenu();
            clearSession();
          }}
          title={collapsed ? "Log out" : undefined}
          className="sidebar-link sidebar-logout"
        >
          <LogOut className="sidebar-icon" size={19} strokeWidth={2} aria-hidden="true" />
          <span>Log out</span>
        </NavLink>
      </div>
    </aside>
  );
}

export default Sidebar;
