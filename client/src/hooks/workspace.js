import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@clerk/react";
import api from "../config/api";
import { read, save, errorText } from "../utils";
export function usePreferences() {
  const { userId } = useAuth(),
    key = "prefs." + userId;
  const [prefs, set] = useState(() => {
    try {
      return JSON.parse(read(key, "{}")) || {};
    } catch {
      return {};
    }
  });
  function change(patch) {
    const next = { ...prefs, ...patch };
    set(next);
    save(key, JSON.stringify(next));
  }
  return [prefs, change];
}
export function useClock(ms = 15000) {
  const [now, set] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => set(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
export function useApi() {
  const { getToken } = useAuth();
  return useCallback(
    async (path, options = {}) => {
      const token = await getToken();
      if (!token) throw Object.assign(new Error(), { response: { status: 401 } });
      return (
        await api({
          url: "/api/meetings" + path,
          ...options,
          headers: { Authorization: "Bearer " + token },
        })
      ).data;
    },
    [getToken],
  );
}
export function useLoad(path) {
  const call = useApi();
  const [count, retry] = useState(0),
    [result, set] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();

    call(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) set({ data, path, count });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          set({ error: errorText(e), status: e.response?.status, path, count });
      });
    return () => controller.abort();
  }, [call, path, count]);
  return {
    ...(result.path === path && result.count === count ? result : {}),
    retry: () => retry((n) => n + 1),
  };
}
