import { useCallback, useState } from "react";
import { readChoice, writeChoice } from "./choiceStore";

/** Like useState for a short string choice that survives a reload. `override` (for example a link that asks for a specific tab) wins over the saved one. */
export function usePersistedChoice(key, fallback, allowed, override) {
  const [value, setRaw] = useState(() => (override != null ? override : readChoice(key, allowed, fallback)));
  const set = useCallback((v) => { setRaw(v); writeChoice(key, v); }, [key]);
  return [value, set];
}
