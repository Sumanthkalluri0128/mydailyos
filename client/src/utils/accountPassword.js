// Rules for choosing a password in the app, kept in one tested place (the server enforces the same 8 to 128 characters).
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

/** "" when the password is acceptable, otherwise a short message the person can act on. */
export function passwordProblem(pw) {
  const s = typeof pw === "string" ? pw : "";
  if (s.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (s.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  return "";
}

/** The Google "Set a password" card is offered to every account linked to Google (see GET /api/account/me). */
export const offersSetPassword = (user) => !!user && user.googleLinked === true;
