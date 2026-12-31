# One coach message a day (flag `daily-message`, off by default)
Turn on: admin flags screen, or PUT /api/admin/flags/daily-message with { "enabled": true, "percent": 100 } (or "allow": ["you@example.com"]).
- Server: GET /api/coach/today (chosen once a day, stored in CoachState.dailyMessage), POST /api/coach/today/seen.
- Priority: plan change to approve or made today (with undo), training, logging, steady.
- Home: the next-step, day guide, over-day and side quest cards move to the Coach page ("More from your coach").
- New accounts created while the flag is on get Profile.companionsStartOff.
- Phone: at most one coach notification a day.
Deploy the server first, then web and phone.
