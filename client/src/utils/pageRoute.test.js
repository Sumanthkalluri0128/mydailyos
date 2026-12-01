import test from "node:test";
import assert from "node:assert/strict";
import { PAGES, pageFromHash, urlForPage } from "./pageRoute.js";

test("every page survives a round trip through the address", () => {
  for (const p of PAGES) {
    const url = urlForPage(p, { pathname: "/", search: "" });
    assert.equal(pageFromHash(url.includes("#") ? url.slice(url.indexOf("#")) : ""), p);
  }
});
test("Home has no hash; unknown, empty and Google sign-in hashes open Home", () => {
  assert.equal(urlForPage("dashboard", { pathname: "/", search: "?a=1" }), "/?a=1");
  for (const h of ["", "#", "#/nope", "#google=ok&token=x", "#/weight/extra"]) assert.equal(pageFromHash(h), "dashboard");
});
test("the old #admin link still opens admin", () => assert.equal(pageFromHash("#admin"), "admin"));
test("every page App.jsx renders is listed", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
  const used = new Set([...src.matchAll(/currentPage === "(\w+)"/g)].map((m) => m[1]));
  for (const u of used) assert.ok(PAGES.includes(u), `${u} missing from PAGES`);
});
