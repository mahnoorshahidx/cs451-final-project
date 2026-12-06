import { useEffect, useSyncExternalStore } from "react";
import {
  clearReadNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "../api/api";

// One shared copy of the user's notifications, so the sidebar count, the bell and the
// Notifications page always agree. Refreshes every 30 seconds while something shows it.
let state = { list: [], loaded: false, error: "" };
const listeners = new Set();
let timer = null;
let users = 0;

function set(next) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export async function refreshNotifications() {
  try {
    const data = await getNotifications();
    set({ list: Array.isArray(data) ? data : [], loaded: true, error: "" });
  } catch {
    set({ loaded: true, error: "Couldn't load notifications." });
  }
}

export async function markRead(id) {
  set({ list: state.list.map((n) => (n.id === id ? { ...n, isRead: true } : n)) });
  try {
    await markNotificationAsRead(id);
  } catch {
    set({ error: "Couldn't mark that as read." });
  }
}

export async function markAllRead() {
  set({ list: state.list.map((n) => ({ ...n, isRead: true })) });
  try {
    await markAllNotificationsAsRead();
  } catch {
    set({ error: "Couldn't mark them as read." });
  }
}

export async function removeNotification(id) {
  const before = state.list;
  set({ list: state.list.filter((n) => n.id !== id) });
  try {
    await deleteNotification(id);
  } catch {
    set({ list: before, error: "Couldn't remove that notification." });
  }
}

export async function clearRead() {
  const before = state.list;
  set({ list: state.list.filter((n) => !n.isRead) });
  try {
    await clearReadNotifications();
  } catch {
    set({ list: before, error: "Couldn't clear your read notifications." });
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export default function useNotifications() {
  const snapshot = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    users += 1;
    if (users === 1) {
      refreshNotifications();
      timer = setInterval(refreshNotifications, 30000);
    }
    return () => {
      users -= 1;
      if (users === 0) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);

  return {
    notifications: snapshot.list,
    loaded: snapshot.loaded,
    error: snapshot.error,
    unread: snapshot.list.filter((n) => !n.isRead).length,
  };
}
