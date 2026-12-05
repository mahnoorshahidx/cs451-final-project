import { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  House,
  LogOut,
  PiggyBank,
  Plane,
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
import "../styles/Sidebar.css";

const menuItems = [
  { name: "Home", path: "/dashboard", Icon: House },
  { name: "My Trips", path: "/trips", Icon: Plane },
  { name: "Itinerary", path: "/itineraries", Icon: CalendarDays },
  { name: "Search", path: "/search", Icon: Search },
  { name: "Budget", path: "/budget-planner", Icon: Wallet },
  { name: "Savings", path: "/savings-planner", Icon: TrendingUp },
  { name: "Bank Connection", path: "/bank-connection", Icon: Landmark },
  { name: "Shared Trips", path: "/shared-trips", Icon: Users },
];

function Sidebar() {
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
            title="Tripbudget home"
            onClick={closeMobileMenu}
          >
          <TripbudgetMark />
          <span className="tb-wide">Tripbudget</span>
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
        {menuItems.map(({ name, path, Icon }) => (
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
      </nav>

      <div className="sidebar-footer">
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
