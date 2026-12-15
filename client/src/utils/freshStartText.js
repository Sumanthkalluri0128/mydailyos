// Words of the Fresh start confirm dialog (no imports, so tests can load it alone).
export const FRESH_TITLE = "Start fresh?";

/** The confirm text: what stays, what resets, and the day it starts from. */
export function freshStartMessage(date) {
  return [
    `Starting from ${date}.`,
    "Stays: all your logs and history",
    "Resets: targets, plan, coach, predictions, XP, badges, streaks",
    "This cannot be undone.",
  ].join("\n");
}
