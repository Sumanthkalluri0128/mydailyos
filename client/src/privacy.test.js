// The privacy policy must describe what the product really does (review item 15). If a feature below changes, this test says the page needs a look.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync(new URL("../public/privacy.html", import.meta.url), "utf8").replace(/\s+/g, " ");
const has = (re, why) => assert.match(page, re, why);

test("it no longer claims password-reset codes are the only emails", () => {
  assert.doesNotMatch(page, /These are the only emails we send/i);
  has(/weekly progress summary/i, "the weekly summary email");
  has(/weekly backup email/i, "the weekly backup email");
  has(/verify your email address/i, "the verification email");
  has(/single-use download link/i, "the backup link is a link, not an attachment");
  has(/nothing to an email address that has not been verified/i);
});
test("it names the services the product really talks to", () => {
  for (const name of ["Open-Meteo", "Open Food Facts", "Vercel", "Render", "MongoDB", "Brevo", "Resend", "SMTP", "Gmail", "Sentry"]) has(new RegExp(name, "i"), name);
});
test("it covers shareable health links and the Health Connect reads", () => {
  has(/Shareable link/i); has(/anyone who has the link/i);
  has(/Health Connect/i); for (const w of ["steps", "weight", "sleep", "heart rate", "resting heart rate", "exercise"]) has(new RegExp(w, "i"), w);
});
test("it says FlexFit is for adults (18+), not just 'not under 13'", () => {
  has(/aged <strong>18 or older<\/strong>|aged 18 or older/i);
  assert.doesNotMatch(page, /not intended for children under 13/i);
});
test("it describes local storage, device-backup being off, and sign-out", () => {
  has(/turns off device backup/i); has(/Signing out ends that sign-in on our server/i); has(/asks for your password again/i);
});
test("it has a date from this release or later and a contact address", () => {
  has(/Last updated: \d{1,2} [A-Z][a-z]+ 2026/);
  has(/mailto:[^"]+@[^"]+/);
});
