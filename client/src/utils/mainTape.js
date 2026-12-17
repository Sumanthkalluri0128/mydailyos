// ONE source for body tape measurements and body fat: the server's HealthLog (the Health page, the Body plan and the Gym log all write there).
// Same idea as utils/mainWeight.js: utils/tapeLoader.js fills this store, the Gym log READS it. The logic lives in the shared utils/bodyTape.js.
import { useSyncExternalStore } from "react";
import { createTapeStore } from "./bodyTape.js";

const store = createTapeStore();
export const getMainTape = () => store.get();
export const subscribeMainTape = store.subscribe;
export const setMainTapeRows = store.setRows;
export const addPendingTape = store.addPending;
export const setTapeMigrated = store.setMigrated;
export const resetMainTape = store.reset;
export function useMainTape() { return useSyncExternalStore(store.subscribe, store.get, store.get); }
