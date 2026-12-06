// Every backend endpoint the frontend uses, in one place.
import { apiFetch, ApiError } from "./client";

// ---- Auth ----
// Step 1: email + password. Returns { twoFactorRequired, challengeId, sentTo, ... } or { token, name, email }
export const login = (email, password) =>
  apiFetch("/api/auth/login", { method: "POST", body: { email, password } });

// Step 2 (two-factor): the 6-digit code. Returns { token, name, email }
export const verifyLoginCode = (challengeId, code) =>
  apiFetch("/api/auth/verify", { method: "POST", body: { challengeId, code } });

export const resendLoginCode = (challengeId) =>
  apiFetch("/api/auth/resend", { method: "POST", body: { challengeId } });

export const register = (data) =>
  apiFetch("/api/auth/register", { method: "POST", body: data });

export const requestPasswordReset = (email) =>
  apiFetch("/api/auth/forgot-password", { method: "POST", body: { email } });

export const resetPassword = (email, code, newPassword) =>
  apiFetch("/api/auth/reset-password", { method: "POST", body: { email, code, newPassword } });

// ---- Currencies ----
export const getCurrencies = () => apiFetch("/api/currencies");
export const convertCurrency = (from, to, amount) =>
  apiFetch(`/api/currencies/convert?${new URLSearchParams({ from, to, amount })}`);

// ---- Trips ----
export const listTrips = () => apiFetch("/api/trips");
export const getTrip = (id) => apiFetch(`/api/trips/${id}`);
export const createTrip = (trip) => apiFetch("/api/trips", { method: "POST", body: trip });
export const updateTrip = (id, trip) => apiFetch(`/api/trips/${id}`, { method: "PUT", body: trip });
export const deleteTrip = (id) => apiFetch(`/api/trips/${id}`, { method: "DELETE" });

// ---- Shared trips (UC9) ----

// Retrieve trips shared with the current user
export const listSharedTrips = () =>
  apiFetch("/api/trips/shared");

// Retrieve all members of a trip
export const listTripMembers = (tripId) =>
  apiFetch(`/api/trips/${tripId}/members`);

// Change a trip member's permissions
export const updateTripMemberRole = (tripId, userId, role) =>
  apiFetch(`/api/trips/${tripId}/members/${userId}`, {
    method: "PUT",
    body: { role },
  });

// Remove a member or leave a shared trip
export const removeTripMember = (tripId, userId) =>
  apiFetch(`/api/trips/${tripId}/members/${userId}`, {
    method: "DELETE",
  });

// Create a shareable link or email invitation
export const createTripInvitation = (tripId, role, email) =>
  apiFetch(`/api/trips/${tripId}/invitations`, {
    method: "POST",
    body: {
      role,
      ...(email ? { email: email.trim() } : {}),
    },
  });

// Retrieve pending invitations for an owned trip
export const listTripInvitations = (tripId) =>
  apiFetch(`/api/trips/${tripId}/invitations`);

// Resend an invitation and generate a new token
export const resendTripInvitation = (tripId, invitationId) =>
  apiFetch(
    `/api/trips/${tripId}/invitations/${invitationId}/resend`,
    { method: "POST" }
  );

// Revoke an outstanding invitation
export const revokeTripInvitation = (tripId, invitationId) =>
  apiFetch(
    `/api/trips/${tripId}/invitations/${invitationId}`,
    { method: "DELETE" }
  );

// ---- Trip budget ----
// Returns null when the trip has no budget yet (404)
export async function getBudget(tripId) {
  try {
    return await apiFetch(`/api/trips/${tripId}/budget`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const saveBudget = (tripId, budget) =>
  apiFetch(`/api/trips/${tripId}/budget`, { method: "PUT", body: budget });

// ---- Actual expense tracking (UC11) ----

// Retrieve all expenses for a trip
export const listExpenses = (tripId) =>
  apiFetch(`/api/trips/${tripId}/expenses`);

// Retrieve total spending and category breakdown
export const getExpenseSummary = (tripId) =>
  apiFetch(`/api/trips/${tripId}/expenses/summary`);

// Compare planned budget with actual spending
export const getExpenseComparison = (tripId) =>
  apiFetch(`/api/trips/${tripId}/expenses/comparison`);

// Retrieve a specific expense
export const getExpense = (tripId, expenseId) =>
  apiFetch(`/api/trips/${tripId}/expenses/${expenseId}`);

// Add a new expense
export const createExpense = (tripId, expense) =>
  apiFetch(`/api/trips/${tripId}/expenses`, {
    method: "POST",
    body: expense,
  });

// Update an existing expense
export const updateExpense = (tripId, expenseId, expense) =>
  apiFetch(`/api/trips/${tripId}/expenses/${expenseId}`, {
    method: "PUT",
    body: expense,
  });

// Delete an expense
export const deleteExpense = (tripId, expenseId) =>
  apiFetch(`/api/trips/${tripId}/expenses/${expenseId}`, {
    method: "DELETE",
  });

// ---- Bank accounts ----
export const listBankAccounts = () => apiFetch("/api/bank-accounts");
export const connectBankAccount = (account) =>
  apiFetch("/api/bank-accounts", { method: "POST", body: account });
export const disconnectBankAccount = (id) =>
  apiFetch(`/api/bank-accounts/${id}`, { method: "DELETE" });


// ---- User profile ----
// Gets the logged-in user's profile
export const getProfile = () =>
  apiFetch("/api/users/me");

// Updates the logged-in user's name and email
export const updateProfile = (profile) =>
  apiFetch("/api/users/me", {
    method: "PUT",
    body: profile,
  });

// ---- Account security ----
// Changes the logged-in user's password
export const changePassword = (passwords) =>
  apiFetch("/api/users/me/password", {
    method: "PUT",
    body: passwords,
  });

// ---- Notifications ----
// Gets notifications for the logged-in user
export const getNotifications = () =>
  apiFetch("/api/notifications");

// Removes one notification, or every read one
export const deleteNotification = (id) =>
  apiFetch(`/api/notifications/${id}`, { method: "DELETE" });
export const clearReadNotifications = () =>
  apiFetch("/api/notifications/read", { method: "DELETE" });

// Marks all of the user's notifications as read
export const markAllNotificationsAsRead = () =>
  apiFetch("/api/notifications/read-all", { method: "PATCH" });

// Marks a notification as read
export const markNotificationAsRead = (id) =>
  apiFetch(`/api/notifications/${id}/read`, {
    method: "PATCH",
  });

 // Updates the user's trip reminder preference
 export const updateNotificationPreference = (enabled) =>
 apiFetch("/api/users/me/notifications", {
   method: "PUT",
   body: { tripRemindersEnabled: enabled },
 });

// ---- User preferences ----
// Saves currency, date format, and appearance
export const updatePreferences = (preferences) =>
apiFetch("/api/users/me/preferences", {
  method: "PUT",
  body: preferences,
});

// ---- Recommendations (Create Trip wizard) ----
export const recommendTiming = (body) =>
  apiFetch("/api/recommendations/timing", { method: "POST", body });

export const recommendBudget = (body) =>
  apiFetch("/api/recommendations/budget", { method: "POST", body });

// ---- Budget page & savings ----
// Every trip with its budget total and savings progress
export const getBudgetOverview = () => apiFetch("/api/budget-overview");

// Returns null when the trip has no savings goal yet (404)
export async function getSavings(tripId) {
  try {
    return await apiFetch(`/api/trips/${tripId}/savings`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export const saveSavingsGoal = (tripId, goal) =>
  apiFetch(`/api/trips/${tripId}/savings`, { method: "PUT", body: goal });

export const addContribution = (tripId, contribution) =>
  apiFetch(`/api/trips/${tripId}/savings/contributions`, { method: "POST", body: contribution });

export const deleteContribution = (tripId, contributionId) =>
  apiFetch(`/api/trips/${tripId}/savings/contributions/${contributionId}`, { method: "DELETE" });


 // ---- Itinerary activities ----

// Retrieve all activities for a trip
export const listItineraryActivities = (tripId) =>
  apiFetch(`/api/trips/${tripId}/activities`);

// Save a new activity to MySQL
export const createItineraryActivity = (tripId, activity) =>
  apiFetch(`/api/trips/${tripId}/activities`, {
    method: "POST",
    body: activity,
  });

// Update an existing activity
export const updateItineraryActivity = (tripId, activityId, activity) =>
  apiFetch(`/api/trips/${tripId}/activities/${activityId}`, {
    method: "PUT",
    body: activity,
  });

// Delete an activity
// adjustBudget: also take back what a search item added to the budget (UC6)
export const deleteItineraryActivity = (tripId, activityId, { adjustBudget = false } = {}) =>
  apiFetch(`/api/trips/${tripId}/activities/${activityId}${adjustBudget ? "?adjustBudget=true" : ""}`, {
    method: "DELETE",
  });

// Delete the whole itinerary (every activity in the trip). The trip itself is kept.
export const deleteItinerary = (tripId) =>
  apiFetch(`/api/trips/${tripId}/activities`, { method: "DELETE" });

// AI: generate and save suggested activities from the questionnaire answers.
// Optional startDate / endDate ("YYYY-MM-DD", at most 14 days) plan only those days;
// with replaceExisting: true only those days are cleared first. avoidTitles: places not to repeat.
// preferences: { pace: "relaxed" | "balanced" | "packed", foodPreferences: [], interests: [],
//                specialRequests: "", replaceExisting: false }
// Returns the new activities. Throws ApiError with status 503 if the AI isn't available.
export const generateItinerary = (tripId, preferences) =>
  apiFetch(`/api/trips/${tripId}/activities/generate`, {
    method: "POST",
    body: preferences,
  });
  
 // ---- Destination photographs ----
export const getDestinationPhoto = (destination) =>
  apiFetch(
    `/api/destination-photo?destination=${encodeURIComponent(destination)}`
  );

// ---- UC5: AI itinerary options to compare ----
// Makes a budget, balanced and luxury option as drafts (replaces older drafts)
export const generateItineraryOptions = (tripId, preferences) =>
  apiFetch(`/api/trips/${tripId}/itinerary-options`, { method: "POST", body: preferences });

export const listItineraryOptions = (tripId) => apiFetch(`/api/trips/${tripId}/itinerary-options`);

// Copies the chosen option into the itinerary; returns the new activities
export const applyItineraryOption = (tripId, optionId, replaceExisting) =>
  apiFetch(`/api/trips/${tripId}/itinerary-options/${optionId}/apply?replaceExisting=${replaceExisting ? "true" : "false"}`, {
    method: "POST",
  });

export const discardItineraryOptions = (tripId) =>
  apiFetch(`/api/trips/${tripId}/itinerary-options`, { method: "DELETE" });

 // ---- UC9: Trip invitation acceptance ----

 // Retrieve invitation details without requiring login
 export const previewInvitation = (token) =>
   apiFetch(`/api/invitations/preview/${encodeURIComponent(token)}`);

 // Accept a trip invitation using its token
 export const acceptInvitation = (token) =>
   apiFetch("/api/invitations/accept", {
     method: "POST",
     body: { token },
   });

 // Retrieve pending email invitations for the logged-in user
 export const listReceivedInvitations = () =>
   apiFetch("/api/invitations");

// Accept a received email invitation by its ID
export const acceptInvitationById = (invitationId) =>
  apiFetch(`/api/invitations/${invitationId}/accept`, {
    method: "POST",
  });

 // Decline an email invitation using its ID
 export const declineInvitation = (invitationId) =>
   apiFetch(`/api/invitations/${invitationId}/decline`, {
     method: "POST",
   });

// Decline an invitation using its link token
export const declineInvitationByToken = (token) =>
  apiFetch("/api/invitations/decline", {
    method: "POST",
    body: { token },
  });
// ---- Travel search (UC6) ----
// Demo provider info: { provider, live, types, notice }
export const getSearchProvider = () => apiFetch("/api/search/provider");

// type: "flights" | "hotels" | "restaurants" | "activities". Empty filters are left out,
// so the backend fills in the trip's own dates. exclude: names already shown, to get new ones.
export function searchTravel(tripId, type, filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      // Spring splits a single value on commas, so commas in names become spaces
      value.forEach((v) => v && params.append(key, String(v).replace(/,/g, " ")));
    } else if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value).trim());
    }
  });
  const query = params.toString();
  return apiFetch(`/api/trips/${tripId}/search/${type}${query ? `?${query}` : ""}`);
}

// Adds a result to the itinerary. updateBudget: true also adds its cost to the budget.
// Returns { activities, item, budgetChange, notice }
export const addSearchItem = (tripId, item) =>
  apiFetch(`/api/trips/${tripId}/search/items`, { method: "POST", body: item });

// Every booking site's price for one hotel result (Google Hotels). Uses one SerpApi search.
// Returns { hotel, currency: "USD", checkIn, checkOut, nights, prices: [{ source, link, official, nightly, total, taxesIncluded, freeCancellation }] }
export const getHotelPrices = (tripId, itemId) =>
  apiFetch(`/api/trips/${tripId}/search/hotels/prices?${new URLSearchParams({ itemId })}`);

// UC11 "Mark as booked": records what was actually paid for an itinerary item as an expense.
// body: { amount, expenseDate?: "YYYY-MM-DD", description?, category? }. Returns { activity, expense }
export const markActivityBooked = (tripId, activityId, body) =>
  apiFetch(`/api/trips/${tripId}/activities/${activityId}/booking`, { method: "POST", body });

// The return flights for one outbound Google Flights result, each priced as a full round trip.
// Uses one SerpApi search. Returns the same shape as searchTravel.
export const getReturnFlights = (tripId, itemId) =>
  apiFetch(`/api/trips/${tripId}/search/flights/returns?${new URLSearchParams({ itemId })}`);

// Your own jar on a shared trip: { targetAmount (null = equal share), plannedMonthlyContribution }
export const saveMyJar = (tripId, jar) =>
  apiFetch(`/api/trips/${tripId}/savings/my-jar`, { method: "PUT", body: jar });
// Switch a trip to another currency; the backend converts all of its amounts (owner only)
export const changeTripCurrency = (tripId, currency) =>
  apiFetch(`/api/trips/${tripId}/currency`, { method: "PUT", body: { currency } });
