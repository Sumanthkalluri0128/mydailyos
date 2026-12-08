# Phone checklist for an EAS preview build (v88.1)

Nothing in this list could be run in the development sandbox: there is no device, no EAS build and no real Google sign-in there. Do it on a real Android phone (and an iPhone if you ship iOS) with a preview build pointed at a **staging** server.

**Build setup**
1. Deploy the staging server first and check it: `node tools/checkServerReady.mjs https://YOUR-STAGING-API 62` prints READY.
2. Give the preview build its server: `eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://YOUR-STAGING-API --visibility plaintext` (check the flags against `eas env:create --help` for your EAS CLI version). A preview build with no URL refuses to talk to the live API, by design.
3. `eas build --profile preview --platform android`, install the APK/AAB.

**Tick each one (write what you saw if it fails)**
- [ ] App opens; the first screen says nothing about third-party characters; companions are the 9 new ones.
- [ ] Sign up: submit without the 18+ box and see the message; with the box ticked the account is created. A code arrives by email and verifying works.
- [ ] Continue with Google (PKCE): browser opens, comes back to the app signed in. Try it with an email that already has an unverified password account: it should end up as your account with a new password to set.
- [ ] Profile → Set a password appears for a Google account. Ask for the code, enter it with a new 8+ character password. The app stays signed in afterwards.
- [ ] Profile → Change password: stays signed in afterwards (before v88.1 this signed the phone out).
- [ ] Profile → Delete account asks for the password; a wrong one is refused and nothing is deleted. (Use a throw-away account.)
- [ ] Import: Settings → Import data → "Choose file" with a small CSV works; cancel does nothing; an .xlsx or empty file shows a clear message; pasting still works.
- [ ] Offline: turn on airplane mode, log a meal and water, turn it off, and see them sync once (no duplicates).
- [ ] Native modules load without a crash: `expo-crypto` (Google sign-in), `expo-document-picker` (import), `react-native-reanimated` (animated companions and sheets).
- [ ] Health Connect: allow, see steps/weight/sleep arrive; deny and the app still works.
- [ ] Camera: barcode scan works; denying camera shows a message, not a crash.
- [ ] Notifications and exact alarms for reminders fire at the right time; reboot the phone and they still fire.
- [ ] Widgets: add each widget; the new backgrounds (one per companion) show and are readable.
- [ ] Android backup is off: `adb shell bmgr list transports` / a device-to-device restore must not bring back sign-in tokens (check with your usual restore test).
- [ ] Portrait lock and no over-the-air update prompt (current settings; change only if the product decides).
- [ ] Language: switch to Hindi, Telugu, Tamil; text changes; coach health text shows (still marked "needs native review").
