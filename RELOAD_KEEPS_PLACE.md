# Reload keeps your place (web)

- Reload (F5) or the back button returns to the same page AND the same scroll position. Tapping a tab still opens a page at its top.
- Positions are kept per page in sessionStorage (this tab only), for 6 hours; sign-out clears them. The page waits for its data before scrolling; if the list got shorter it goes to the end; scrolling yourself cancels it.
- New "↻ Refresh this page" button in the header: fetches that page's data again without reloading the app, and keeps your place.
- Code: client/src/utils/scrollMemory.js (rules, tested), scrollRestore.js (browser side), pageRefresh.js; wired in App.jsx and components/AppNav.jsx. Test: client/src/utils/scrollMemory.test.js.
- A browser reload still restarts the app's JavaScript (that cannot be avoided); this makes it come back to the same place.
