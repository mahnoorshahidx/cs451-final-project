import { CalendarClock, UserCheck, UserPlus } from "lucide-react";

// What each kind of notification looks like and where clicking it goes
export const NOTIFICATION_KINDS = {
  TRIP_REMINDER: {
    label: "Trip reminder",
    Icon: CalendarClock,
    link: (n) => (n.tripId ? `/budget-planner/${n.tripId}` : "/trips"),
  },
  TRIP_INVITE: { label: "Invitation", Icon: UserPlus, link: () => "/shared-trips" },
  MEMBER_JOINED: {
    label: "Joined your trip",
    Icon: UserCheck,
    link: (n) => (n.tripId ? `/shared-trips?tripId=${n.tripId}` : "/shared-trips"),
  },
};

export function kindOf(n) {
  return NOTIFICATION_KINDS[n.kind] ?? NOTIFICATION_KINDS.TRIP_REMINDER;
}

export function timeAgo(value) {
  if (!value) return "";
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}
