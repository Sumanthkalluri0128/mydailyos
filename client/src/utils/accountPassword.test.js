import test from "node:test";
import assert from "node:assert/strict";
import { passwordProblem, offersSetPassword, MIN_PASSWORD, MAX_PASSWORD } from "./accountPassword.js";

test("passwordProblem accepts 8 to 128 characters and explains anything else", () => {
  assert.equal(passwordProblem("a".repeat(MIN_PASSWORD)), "");
  assert.equal(passwordProblem("a".repeat(MAX_PASSWORD)), "");
  assert.match(passwordProblem("a".repeat(MIN_PASSWORD - 1)), /at least 8/);
  assert.match(passwordProblem("a".repeat(MAX_PASSWORD + 1)), /at most 128/);
  for (const bad of [undefined, null, 12345678, {}]) assert.match(passwordProblem(bad), /at least 8/);
});

test("the Set a password card is for Google-linked accounts only", () => {
  assert.equal(offersSetPassword({ googleLinked: true, hasPassword: false }), true);
  assert.equal(offersSetPassword({ googleLinked: true, hasPassword: true }), true, "older Google accounts: we cannot tell, so it is offered");
  assert.equal(offersSetPassword({ googleLinked: false, hasPassword: true }), false);
  assert.equal(offersSetPassword(null), false);
  assert.equal(offersSetPassword({}), false);
});

test("both password screens keep the fresh token the server returns (it signs this device's old token out)", async () => {
  const { readFileSync } = await import("node:fs");
  const here = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(here("../components/DataControls.jsx"), /startSession\(data\.token\)/);
  assert.match(here("../components/SetPasswordCard.jsx"), /startSession\(d\.token\)/);
});
