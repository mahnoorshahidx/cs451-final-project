import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { getProfile } from "./api/api";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import CreateTrip from "./pages/CreateTrip";
import MyTrips from "./pages/MyTrips";
import CreateItinerary from "./pages/CreateItinerary";
import Settings from "./pages/Settings";
import ProtectedRoute from "./components/ProtectedRoute";
import EditTrip from "./pages/EditTrip";
import BudgetDashboard from "./pages/BudgetDashboard";
import MyItineraries from "./pages/MyItineraries";
import ViewItinerary from "./pages/ViewItinerary";
import SharedTrips from "./pages/SharedTrips";
import BudgetPlanner from "./pages/BudgetPlanner";
import SavingsPlanner from "./pages/SavingsPlanner";
import BankAccounts from "./pages/BankAccounts";
import Invite from "./pages/Invite";
import TravelSearch from "./pages/TravelSearch";
import Notifications from "./pages/Notifications";

function App() {

  // Load the user's saved appearance
  useEffect(() => {
    getProfile()
      .then((user) => {
        document.documentElement.setAttribute(
          "data-theme",
          user.appearance
        );
      })
      .catch(() => {
        // Use light mode if the user is not logged in
        document.documentElement.setAttribute("data-theme", "light");
      });
  }, []);

  return (
    <BrowserRouter>
      <Routes>

        {/* Landing page (public) */}
        <Route path="/" element={<Landing />} />

        {/* UC9: Public invitation acceptance page */}
        <Route path="/invite/:token" element={<Invite />} />

        {/* Login */}
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* Sign Up */}
        <Route path="/signup" element={<Signup />} />

        {/* Dashboard */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />

        {/* Create Trip */}
        <Route
          path="/create-trip"
          element={
            <ProtectedRoute>
              <CreateTrip />
            </ProtectedRoute>
          }
        />

        {/* My Trips */}
        <Route
          path="/trips"
          element={
            <ProtectedRoute>
              <MyTrips />
            </ProtectedRoute>
          }
        />

        <Route
          path="/shared-trips"
          element={
            <ProtectedRoute>
              <SharedTrips />
            </ProtectedRoute>
          }
        />

        {/* Create Itinerary */}
        <Route
          path="/create-itinerary"
          element={
            <ProtectedRoute>
              <CreateItinerary />
            </ProtectedRoute>
          }
        />

        <Route
          path="/my-trips"
          element={<Navigate to="/trips" replace />}
        />

        {/* Edit Trip */}
        <Route
          path="/trips/:tripId/edit"
          element={
            <ProtectedRoute>
              <EditTrip />
            </ProtectedRoute>
          }
        />

        {/* Notifications */}
        <Route
          path="/notifications"
          element={
            <ProtectedRoute>
              <Notifications />
            </ProtectedRoute>
          }
        />

        {/* Settings */}
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <Settings />
            </ProtectedRoute>
          }
        />

        <Route path="/budget" element={<ProtectedRoute><BudgetDashboard /></ProtectedRoute>} />
        <Route path="/budget/:tripId" element={<ProtectedRoute><BudgetDashboard /></ProtectedRoute>} />
        
        {/* Savings Planner */}
        <Route
          path="/savings"
          element={
            <ProtectedRoute>
              <BudgetDashboard />
            </ProtectedRoute>
          }
        />

        <Route
        path="/budget-planner"
        element={
          <ProtectedRoute>
            <BudgetPlanner />
          </ProtectedRoute>
        }
      />

      <Route
        path="/budget-planner/:tripId"
        element={
          <ProtectedRoute>
            <BudgetPlanner />
          </ProtectedRoute>
        }
      />

      <Route
        path="/savings-planner"
        element={
          <ProtectedRoute>
            <SavingsPlanner />
          </ProtectedRoute>
        }
      />

        <Route
          path="*"
          element={<Navigate to="/dashboard" replace />}
        />

        {/* Saved itinerary listing */}
        <Route
          path="/itineraries"
          element={
            <ProtectedRoute>
              <MyItineraries />
            </ProtectedRoute>
          }
        />

        {/* View a saved itinerary */}
        <Route
          path="/itineraries/:tripId"
          element={
            <ProtectedRoute>
              <ViewItinerary />
            </ProtectedRoute>
          }
        />

        {/* Travel search (UC6): flights, stays, food and things to do for a trip */}
        <Route path="/search" element={<ProtectedRoute><TravelSearch /></ProtectedRoute>} />
        <Route path="/search/:tripId" element={<ProtectedRoute><TravelSearch /></ProtectedRoute>} />

        <Route
          path="/bank-connection"
          element={
            <ProtectedRoute>
              <BankAccounts />
            </ProtectedRoute>
          }
        />

      </Routes>
    </BrowserRouter>
  );
}

export default App;
