export function canEditTrip(trip) {
  return trip?.role === "OWNER" || trip?.role === "EDITOR";
}

export function canDeleteTrip(trip) {
  return trip?.role === "OWNER";
}

export function canManageMembers(trip) {
  return trip?.role === "OWNER";
}

export function isTripViewer(trip) {
  return trip?.role === "VIEWER";
}

export function canViewTrip(trip) {
  return ["OWNER", "EDITOR", "VIEWER"].includes(trip?.role);
}