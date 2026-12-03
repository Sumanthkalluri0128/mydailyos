# Free hosting, sleeping servers and the offline-first approach

FlexFit's API runs on Render's **free** plan. A free web service **spins down after 15 minutes without inbound traffic**, and the
next request waits about a minute while Render starts it again. Nothing inside the app can shorten that wait, so FlexFit is built
to be **offline-first**: the apps stay usable while the server is asleep and catch up when it wakes.

## What is NOT included
* There is **no keep-alive GitHub Actions workflow** in this project (only `ci.yml`). Earlier versions of this page said there was; that was wrong.
* There is **no external monitor or cron** (UptimeRobot, cron-job.org and similar). The project deliberately does not depend on one.

## What the apps and server do instead
**Server**
* `/api/health` answers in milliseconds as soon as the process listens; the database connects in the background. Requests that
  need the database wait for the connection (up to 30 s) instead of failing.
* Indexes and catalogue seeding are marker-gated, so a wake-up does not repeat them.

**Both apps**
* One health check when the app opens, and a "The server is waking up" banner if the server has not answered after a couple of
  seconds. The banner says plainly that you are seeing saved data and that anything you add is kept.
* Screens show the last saved copy straight away while fresh data loads.

**Phone app**
* It checks again when it returns from the background after more than 10 minutes.
* A read that has a saved copy waits only a few seconds for the server before giving up and showing that copy.
* Reads are retried inside one overall time limit, so a 502/503/504 or timeout while the host is waking is not shown as an error.

**Writes (phone app)**
* A write gets exactly one live attempt. If it fails because the network is down or the server is waking, it goes into the **offline queue**
  and is replayed **in the order it was made**.
* Every create carries a `clientId`, so a request that reached the server but whose reply was lost is **not duplicated** on replay.
* A 401 pauses the queue (nothing is lost; sign in again). Other 4xx answers are dropped and reported, because they can never succeed.

## The one server-side ping: self-ping
`server/lib/keepAwake.js` makes the server request its own public `/api/health` every 4 minutes **while it is already awake**.
It is on by default on Render and is turned off with the environment variable `KEEP_AWAKE=false`.

* It cannot wake a sleeping server; it only stops an awake one from going back to sleep.
* Once a server has been woken it therefore stays up until Render restarts it. That is roughly 720-744 instance hours a month, and the
  free pool is **750 hours per workspace per month**. One service fits; two do not. When the pool runs out, Render suspends all
  free services until next month.
* With `KEEP_AWAKE=false` the server sleeps normally after 15 minutes and uses only the hours it is actually awake.

Pick one on purpose: leave it on for fewer cold starts, or turn it off to behave as a pure offline-first app.

## Known limits of a sleeping server
* **Scheduled emails.** The weekly digest (Mondays, UTC) and the weekly backup email (Sundays, UTC) are triggered by an hourly check
  *inside* the server. If the server is asleep during those days they are simply not sent. Running `npm run send-weekly` /
  `npm run send-backups` from a cron would fix that, but that is an external schedule, which this project avoids.
* **Admin page.** "Keep-alive: quiet" on the admin health page is expected when no one has used the app for 15 minutes. It is not an error.
* **First open after a long idle** still takes about a minute for fresh data; saved data shows immediately.

## Where it runs (region)
`render.yaml` pins `plan: free` and `region: singapore`. Without `plan`, a Blueprint creates a **paid** instance for a new service.
Keep the MongoDB Atlas cluster in **AWS Singapore (ap-southeast-1)** so the server and database are in the same area; each request
makes several database round trips, and every one of them pays the server-to-database distance.

**Check the regions**
* Render: dashboard -> your service -> **Settings** -> **Region**.
* Atlas: **Database** -> your cluster -> the provider and region label under the cluster name (for example "AWS / Singapore (ap-southeast-1)").

**Moving regions** (neither Render nor free Atlas moves a live service/cluster in place)
1. Atlas: create a new free cluster in Singapore, then export from the old one (`mongodump`) and import (`mongorestore`) into the new one. Add a database user and network access.
2. Render: create a new service from this Blueprint (it now says `region: singapore`) with the new `MONGO_URI` and the same other variables.
3. Point both apps at the new `onrender.com` address, check `/api/health`, then **delete the old Render service** so it does not use the shared 750 hours.

## Making it permanent
If FlexFit needs to answer instantly at any hour, the options are a paid Render instance or a host that does not sleep. Neither
is set up in this project; decide before moving anything.
