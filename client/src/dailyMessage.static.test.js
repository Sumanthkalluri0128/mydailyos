import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("flag on: Home shows one coach message and drops the advice cards, keeping check-in as a button", () => {
  const h = read("./components/home/HomeDashboard.jsx");
  assert.match(h, /daily && <Safe name="DailyMessage">/);
  assert.match(h, /coach=\{daily \? null : coach\}/);
  assert.match(h, /!daily && showCard\("sidequest"\)/);
  for (const c of ["CoachNextActionCard", "DayGuideCard", "OverDayCard"]) assert.match(h, new RegExp(`!daily && !tone\\.gentle && <Safe name="${c}">`));
  assert.match(h, /<CheckIn button=\{daily\}/);
});
test("the removed cards are still reachable on the Coach page", () => {
  const e = read("./components/CoachExtras.jsx");
  for (const c of ["DayGuideCard", "OverDayCard", "SideQuest"]) assert.match(e, new RegExp(`<${c}`));
  assert.match(read("./pages/CoachPage.jsx"), /daily && <CoachExtras/);
});
