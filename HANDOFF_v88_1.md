# What is still open after v88.1

**Needs you**
1. A real, monitored contact email for `client/public/privacy.html` (placeholder `YOUR-CONTACT-EMAIL@example.com`), then `node tools/checkStoreReady.mjs` must print READY.
2. Decisions made by default and not yet confirmed: existing accounts stay unverified until they enter the emailed code; email verification at sign-up is not mandatory (the `409 account exists` enumeration remains, bounded by per-IP sign-up limits); portrait lock and OTA unchanged; art stays the original placeholders (if you supply art: stickers `<who>/<category>-<n>.webp`; hero scenes 1800x663 web / 1200 wide phone with the quote on the RIGHT; widget `bg-<who>.jpg` 1000x500).
3. A lawyer should go through `docs/LAWYER_CHECKLIST.md`; a native speaker through `docs/TRANSLATION_REVIEW.md`.

**Not verified (no browser, device, EAS or real Google in the sandbox)**
- Web e2e scripts (`client/e2e/*.mjs`, Playwright; no browser could be installed) and the manual browser checks: sign-up with the 18+ box, Google flow, offline replay, lazy language switch, PDF with Telugu/Hindi/Tamil names, sign-out clearing caches.
- Everything in `docs/PHONE_PREVIEW_CHECKLIST.md`. The `eas env:create` flags in it were not run.
- Real Google OAuth; real email delivery.

**Engineering left**
- Mobile lint: ~340 React-Compiler warnings (refs, set-state-in-effect, purity, static-components) untouched.
- i18n: the 487 strings in `ui-en.json` have no translations; sentences that share a line with a value are still in the code; server messages not yet tagged with a `code` stay English only; `mobile` screens were not extracted.
- Older Google accounts cannot be told apart from password accounts that linked Google, so "Set a password" is offered to every Google-linked account.
