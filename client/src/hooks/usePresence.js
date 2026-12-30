import { useEffect, useState } from "react";

// Keeps the last value for a moment after it goes, so it can animate out.
export function usePresence(value, wait = 260) {
  const [kept, keep] = useState(value);
  if (value && value !== kept) keep(value);
  useEffect(() => {
    if (value || !kept) return;
    const timer = setTimeout(() => keep(null), wait);
    return () => clearTimeout(timer);
  }, [value, kept, wait]);
  return { value: value || kept, leaving: !value && !!kept };
}
