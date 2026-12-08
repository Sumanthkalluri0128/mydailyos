// Bumped whenever the phone app starts to rely on something new from the server. /api/health reports it, and tools/checkServerReady.mjs
// compares it with what the phone build needs, so "deploy the server first" can be CHECKED instead of remembered.
//   60  goal-range: remainingKg, likelyDays, startDate, endDate, same "now" as the goal card; goal card checkLine / lastWeighIn;
//       PUT /api/plan startMode ("keep" | "fresh") + startChoice in the preview; protein hint wording.
//   61  the phone reads what it needs to know about this server from here instead of guessing from answers: day-include (GET /api/progress/day?include=),
//       lift-periods (GET /api/lifts overview `periods`), overlap-minutes (day summary `overlapMinutes`), ledger-v1 (GET /api/plan/over-days `engine`).
//   62  v88 auth contract: Google sign-in is PKCE (POST /api/auth/exchange needs { code, verifier }; /api/google/start needs `challenge`), sign-up needs
//       `ageConfirmed: true`, DELETE /api/account/me needs { password }, POST /api/auth/logout revokes the token, X-Refreshed-Token renews a session,
//       X-Local-Date sets the caller's own "today", and email verification (POST /api/auth/verify-email, /resend-verification).
const API_LEVEL = 62;
const FEATURES = ['goal-range-v2', 'goal-check-line', 'plan-start-mode', 'protein-range-hint', 'day-include', 'lift-periods', 'overlap-minutes', 'ledger-v1', 'auth-pkce', 'age-gate', 'delete-password', 'email-verify', 'local-date'];
module.exports = { API_LEVEL, FEATURES };
