# Checklist for a lawyer (facts from the code, no legal conclusions)

Prepared from the v88.1 code. Everything under "Facts" was read from the code or configuration and can be checked by pointing at the file named. Nothing here is a legal conclusion, and nothing here says the app complies with any law. The "Questions" sections are for counsel to answer. Items marked **[owner to confirm]** are things the code cannot tell us (contracts, hosting settings, real contact details).

Open before any submission: the privacy policy (`client/public/privacy.html`) still contains the placeholder contact email `YOUR-CONTACT-EMAIL@example.com`. A real, monitored address is needed. `node tools/checkStoreReady.mjs` stays red until it is replaced.

## 1. Who it is for (age)
**Facts**
- Sign-up requires a checkbox "I am 18 or older" (`ageConfirmed: true`), otherwise the server refuses with code `AGE_CONFIRMATION_REQUIRED` (`server/routes/authRoutes.js`). The time of the confirmation is stored as `adultConfirmedAt` on the user. Accounts created with Google also get `adultConfirmedAt`. The date of birth is not collected; the profile holds `age` (a number the person types).
- The checkbox is a self-declaration. Nothing verifies age.
- Accounts that existed before v88 have no `adultConfirmedAt`.
- If a profile age under 18 is entered anyway, the calorie and weight-loss rules switch to a maintenance-only safety mode (`server/lib/safety.js`; tests in `server/test`). The app does not block or delete such accounts.
- Store listings and the app text say the app is for adults. **[owner to confirm]** the age rating answers in the Play Console.

**Questions for counsel**
1. Under the Digital Personal Data Protection Act, 2023 (India): is a self-declared 18+ checkbox enough for a service that is not meant for children, or is more needed? What should happen to an existing account whose profile age is under 18, or a person who later says they are under 18?
2. What does the Act require if a child's data is processed, even by accident (verifiable parental consent, the restrictions on tracking and targeted advertising)? The app has no advertising and no behavioural tracking.
3. Do other countries' child-privacy rules matter if the app is installable worldwide (the app is not geo-restricted in the code)?

## 2. Personal data the app handles
All stored in one MongoDB database (Atlas, Singapore region per `render.yaml` comments **[owner to confirm]**) and, on the phone, in local storage. Models are in `server/models/`.

| Data | Where it is stored | Needed to use the app? | Notes |
|---|---|---|---|
| Name, email address | `User` | Yes | Email is used for sign-in, verification codes, password reset and optional emails |
| Password | `User.passwordHash` (bcrypt, one-way) | Yes for email sign-in. Google-only accounts have a random placeholder until the person sets one | Reset and verification codes are stored only as hashes and expire |
| Google account id | `User.googleId` | Only if "Continue with Google" is used | Only the identity scopes openid, email and profile are requested; nothing else from Google is stored (`server/routes/googleRoutes.js`) |
| Age, sex, height, current weight, activity level, body type | `Profile` | Entered during onboarding; used for calorie and training targets | Health-related; see section 4 |
| Goals and plans: calorie target and floor, protein, water, steps, target weight, weekly pace, diet breaks | `Profile`, `Goal`, `CoachState` | Optional | |
| Training setup: place, level, days, minutes, equipment, **limits (injuries or restrictions)**, focus | `Profile.training` | Optional | Free-text-like health information; "limits" can describe injuries |
| Food and water logs, saved meals, recipes, meal plans, custom foods, food reports | `FoodLog`, `WaterLog`, `SavedMeal`, `Recipe`, `MealPlan`, `Food`, `FoodReport` | Optional features | |
| Weight logs, body measurements | `WeightLog`, `HealthLog` | Optional | |
| Vitals and health readings (steps, sleep, heart rate, resting heart rate, exercise) | `HealthLog` | Optional; may come from Health Connect on Android or be typed in | Source and notes fields exist |
| Daily readiness (sleep hours, energy, soreness, stress) | `Readiness` | Optional | |
| Workouts, lifts, programs, templates | `ActivityLog`, `LiftEntry`, `TrainingProgram`, `WorkoutTemplate`, `WorkoutPlanItem`, `PlanTemplate`, `BodyPlanSession` | Optional | |
| **Medicines (name, dose, times, notes) and whether each dose was taken** | `Medicine`, `MedLog` | Optional (medicine reminders) | Likely the most sensitive item in the app |
| Habits, tasks, fasts | `Habit`, `HabitLog`, `Task`, `Fast` | Optional | |
| Sticker collection and companion choice | `Collection`, `FoodPreference` | Optional | Not sensitive |
| Offline-sync bookkeeping | `SyncRecord`, `SyncCounter`, `UsedToken` | Automatic | |
| Shareable link (which items a visitor may see, label, view count) | `ShareLink` (token stored as a hash) | Only if the person creates one | Anyone with the link can see the chosen items, no sign-in needed |
| Progress photos | **Phone only**, never uploaded (`flexfit-mobile/src/app/photos.tsx`) | Optional | Removed when the app is uninstalled |
| Technical logs (IP address, request time) | Hosting providers (Render, Vercel) and standard server logs | Automatic | Retention is set by the providers **[owner to confirm]** |
| Error reports | Sentry, only if a DSN is configured (web `VITE_SENTRY_DSN`, phone and server DSNs) | Optional, off unless configured | `tracesSampleRate` 0.1 to 0.2 and phone session tracking are enabled when it is on. What Sentry receives (user ids, request data) should be reviewed **[owner to confirm]** |

Not collected: precise location (the weather feature sends a place name and rounded coordinates the person enters, see section 3), contacts, microphone audio, advertising ids. No analytics SDK was found in the dependency lists.

## 3. Who else receives data
| Recipient | What they receive | Why |
|---|---|---|
| Render (server hosting), Vercel (website hosting) | Everything the app sends to the server, in transit and in server memory, plus request logs | Running the service |
| MongoDB Atlas | All stored data above | Database |
| Email provider: Gmail API (Google), Brevo, Resend or SMTP, whichever is configured | Recipient address and the message. Backup emails carry **attachments with the person's exported data** (`server/lib/backupEmail.js`) | Verification codes, resets, optional weekly summary, optional weekly backup |
| Google (sign-in) | The sign-in request; Google tells us id, email, name | "Continue with Google" |
| Open Food Facts | A barcode number sent by our server | Product lookup |
| Open-Meteo | A place name and rounded coordinates | Weather-based water goal |
| Sentry (if enabled) | Error details and performance samples | Monitoring |
| Anyone given a shareable link | The items the person selected | Sharing, only if created |

**[owner to confirm]** which email provider is live, whether data-processing terms exist with each provider, and whether any provider sub-processes outside India.

## 4. Health-related data
**Facts**
- The app stores body measurements, weight history, vitals, sleep, medicines and doses taken, food intake and training limits. It gives calorie, protein and training suggestions and a "coach" with rules about pace, diet breaks and under-eating.
- Built-in safeguards in code: a calorie floor; a maximum weekly loss rate; maintenance-only mode for profile age under 18; body-value bounds; warnings and pauses of weight rewards when patterns look unsafe (`server/lib/safety.js`, `foodSafety.js`, `coachRoutes.js`).
- Screens carry text such as "for tracking only, not medical advice". The app makes no diagnostic claim in the code.
- Hindi, Telugu and Tamil health and safety text was machine-translated and has not been reviewed by a native speaker (`docs/TRANSLATION_REVIEW.md`).
- On Android the app can read Health Connect steps, weight, sleep, heart rate, resting heart rate and exercise sessions if the person allows it (`app.json` permissions).

**Questions for counsel**
1. Does handling this data make the service a processor of sensitive or health data under the Act or under other rules that may apply (for example the person's country), and what extra duties follow (consent wording, purpose limits, retention)?
2. Is the "not medical advice" wording and the safety design enough to stay out of medical-device or health-claims rules in the markets where the app is available? Which market list is intended?
3. Is a machine-translated warning acceptable to show to users before native review, or should the English text be shown until reviewed?
4. Should medicine reminders carry a stronger disclaimer?

## 5. Consent, rights, retention, deletion
**Facts**
- Consent is not collected through a separate consent screen; the person accepts by creating an account (check the sign-up screens and policy link for the exact wording **[owner to confirm]**).
- Export: the person can download their data (JSON, CSV, PDF) in the app.
- Delete: Profile, Delete account. It asks for the password (Google-only accounts first use "Set a password", which emails a code). It permanently deletes the account and logs from the database. It cannot be undone.
- Sessions: sign-in tokens are revoked when the password changes or the account is deleted.
- Optional emails (weekly summary, weekly backup) are off unless the person turns them on, and since v88 they pause until the email address is verified.
- Backups held by the hosting providers, and logs, may outlive a deletion for a period set by those providers **[owner to confirm]**; the privacy policy wording about this should be checked.
- There is no automatic deletion of long-inactive accounts in the code.

**Questions for counsel**
1. Is the current consent flow (accepting by signing up, with a linked policy) acceptable, or must consent be separate, itemised and withdrawable, with a stated purpose per item?
2. Is a grievance officer or data protection contact required, and what must be published? What deadlines apply to access, correction and erasure requests?
3. What retention period is acceptable for inactive accounts, provider backups and logs?
4. Are there breach-notification duties and does a process need to exist (none is documented in the repo)?
5. Cross-border transfer: the servers are in Singapore and some providers are outside India. Is any notice or contract term needed?
6. Does the operator need to register or appoint anyone, and does the app's scale make it a "significant" data fiduciary?

## 6. Google API user-data policy and OAuth verification
**Facts**
- Scopes requested: openid, email, profile only. No restricted or sensitive scopes, no refresh token, no Google Drive/Sheets/Gmail access for users (`server/routes/googleRoutes.js`). The server sends its own email through a Gmail API refresh token owned by the operator; that is the operator's account, not user data.
- Google data stored: Google account id and the name and email already used for the account.
- The privacy policy contains a section on Google API data and the Limited Use statement. The contact email in it is still a placeholder.
- A privacy policy URL on the same domain as the app, a homepage and an authorised domain are needed for OAuth verification **[owner to confirm]** (`https://<your-site>/privacy.html`).

**Questions for counsel**
1. Does the policy text meet Google's API Services User Data Policy and Limited Use requirements for these scopes?
2. Is the policy wording about "Sign in with Google" linking to existing email accounts accurate (v88 links to a verified account only after proof of the mailbox)?

## 7. Play Console forms (draft answers derived from the code; the owner must check and submit)
**Data safety form, suggested answers**
| Play data type | Collected | Shared | Optional | Purpose |
|---|---|---|---|---|
| Name | Yes | No | No | Account management, app functionality |
| Email address | Yes | Yes (email delivery provider, as a service provider) | No | Account management, app functionality, communications |
| User IDs (account id, Google id) | Yes | No | No | Account management, authentication |
| Health info (weight, vitals, sleep, medicines, readiness, health conditions via training limits) | Yes | No | Yes | App functionality, personalisation |
| Fitness info (exercise, steps, workouts) | Yes | No | Yes | App functionality, personalisation |
| Food and nutrition logs (listed under Health and fitness / other) | Yes | No | Yes | App functionality |
| Photos | No (progress photos stay on the phone) | No | Yes | n/a |
| Approximate location | No device location is read. Weather uses a typed place name | Yes, place name and rounded coordinates to Open-Meteo | Yes | App functionality |
| App interactions, crash logs, diagnostics | Only if Sentry is enabled | Yes, with Sentry as a service provider | Yes | Analytics / app functionality |
| Other user-generated content (notes, task titles, food and habit names) | Yes | No | Yes | App functionality |

Also to state: data is encrypted in transit (HTTPS); people can ask for deletion (in-app delete plus the web path). Play requires an account-deletion web link: **[owner to decide]** which public URL describes how to delete an account.

**Other declarations that apply from the manifest and dependencies**
- Health Connect permissions (steps, weight, sleep, heart rate, resting heart rate, exercise): Play needs a Health Connect permissions declaration and the app must show a privacy policy that covers it. **[owner to confirm]**
- Health apps declaration (the app is in the Health and fitness area).
- Sensitive permissions: `ACTIVITY_RECOGNITION`, `CAMERA` (barcode scan and progress photos), `SCHEDULE_EXACT_ALARM` (reminders), `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, biometrics (`USE_BIOMETRIC`, `USE_FINGERPRINT`, app lock). Play may ask for a reason for each.
- Android backup of app data is off (`allowBackup: false`).
- Target audience and content rating: adults, see section 1.

## 8. Other items counsel may want to see
- Terms of use: none is bundled in the repo **[owner to confirm]** whether one exists.
- Art: the nine companions, 360 stickers, eight scenes and nine widget backgrounds are original procedural placeholders generated by `repo-root-tools/art/*.py`. No third-party artwork remains. If commissioned or licensed art is added later, keep its licence with the files.
- Third-party software licences: the dependency lists are in each `package.json`; a licence report has not been generated.
- Names: check that the app name and the sticker/companion names do not clash with trademarks in the intended markets.
