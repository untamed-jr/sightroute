# Owner setup checklist

Everything the owner has to do by hand to take Sightroute from this repository to TestFlight and
the Play testing tracks, in the order to do it. Each step lists its **cost** and roughly **how
long it takes** (your time, then any waiting).

Facts and prices were checked against the linked official pages on 2026-12-18. Prices and rules
change, so glance at the linked page before paying for anything.

## Where things stand (2026-12-18)

Done:

- ✅ **Apple Developer Program (organization).** Enrollment is accepted and active. That also
  covers the website, domain email and D-U-N-S requirements (steps 1, 2 and 8) as far as Apple
  is concerned.
- ✅ **App ID registered.** The identifier `app.sightroute` exists in Certificates, Identifiers &
  Profiles.
- ✅ **App record created** in App Store Connect (step 10, iOS half).
- ✅ **GitHub Pages enabled** (step 3.2). The site is live at `https://sightroute.app/`
  and the privacy page at `https://sightroute.app/privacy.html`.
- ✅ **Default branch is `main`**, and **head branches are deleted automatically** after a pull
  request is merged (step 3.1).
- ✅ **Google Play Console organization account created.**
- ✅ **Cloudflare** (steps 4 and 6): a separate **Sightroute** account; `CLOUDFLARE_ACCOUNT_ID` and
  `CLOUDFLARE_API_TOKEN` saved in GitHub; the relay is deployed at
  `https://sightroute-relay.sightroute.workers.dev` with `UPSTREAM_API_KEY` and `APP_TOKEN` set;
  `EXPO_PUBLIC_RELAY_TOKEN` (secret) and `EXPO_PUBLIC_RELAY_URL` (variable) saved in GitHub.
  `UPSTREAM_API_KEY` still holds the Stadia key, which the new relay code can't use (see below).

Changed:

- 🔁 **Routing and search moved from Stadia Maps to Geoapify** (2026-12-18). Stadia's terms don't
  allow calling its API through a relay like ours; Geoapify's free plan allows commercial use and
  a server-side relay. The relay code now talks to Geoapify. The Stadia account isn't needed any
  more (you can close it), and the email to Stadia no longer matters. Step 5 is now the Geoapify
  account.
- ✅ **Expo** (step 7, first part): account, **sightroute** organization, `sightroute-builder`
  robot with a token, and the project (ID `00832563-e4f9-4717-92fe-c7fba3a1d3c6`, now in
  `app.config.ts`).

Waiting on someone else:

- ⏳ **Google Play identity verification is pending.** Until Google finishes it, you can't
  create the Play app record (step 10, Play half) or use the testing tracks (step 14). Nothing to
  do but wait; check the Play Console for emails or requests for documents.

Not started: the Geoapify key (5), swapping it into the relay (6.1), the rest of step 3 (3.3 to
3.8), the rest of Expo (7.4 and 7.5), credentials (11), builds (12) and testing (13, 14).

### What to do next, in order

1. **Step 5: make a Geoapify account and API key.** About 10 minutes.
2. **Step 6.1: swap the key into the relay, deploy, then run the smoke test**, in that order.
   Until the Geoapify key is in place, a relay deployed from the new code answers every route and
   search with "temporarily unavailable".
3. **Rest of step 3**: workflow permissions, private vulnerability reporting, About box,
   squash merging, labels. Add the Actions secrets as you get them.
4. **Step 7**: the rest of Expo, plus the relay values on expo.dev.
5. **Rest of step 10**: copy the **Apple ID** number from App Store Connect → App Information
   and send it to the lead, so it goes into `apps/mobile/eas.json` (`submit.production.ios.ascAppId`).
   Fill in the App Store listing and App Privacy from `store/`. If Play verification has finished,
   create the Play app record too.
6. **Step 11**: signing credentials and submission keys (needs the Expo account and the Apple
   Account).
7. **Step 12**: first builds. Start with Android `preview`, then `production` with submit.
8. **Step 13**: TestFlight. This is the first thing testers can use.
9. **Step 14**: Play testing tracks, once Google has verified you.
10. **Steps 15 and 16** are optional and can happen any time.

## Summary

| #   | Step                                           | Status                   | Cost              | Your time | Waiting                                   |
| --- | ---------------------------------------------- | ------------------------ | ----------------- | --------- | ----------------------------------------- |
| 0   | Change the repo default branch to `main`       | ✅ done                  | $0                | done      | n/a                                       |
| 1   | Check the website and domain-email requirement | ✅ done for Apple        | $0, or a domain   | 15 min    | n/a                                       |
| 2   | Get a D-U-N-S number for the LLC               | ✅ done for Apple        | $0                | 15 min    | n/a                                       |
| 3   | GitHub repository settings                     | partly: 3.1 and 3.2 done | $0                | 20 min    | n/a                                       |
| 4   | Cloudflare account and API token               | ✅ done                  | $0 (Workers Free) | 15 min    | n/a                                       |
| 5   | Geoapify account and API key                   | to do (replaces Stadia)  | $0 (Free plan)    | 10 min    | n/a                                       |
| 6   | Set the relay's secrets and deploy it          | done; redo the key (6.1) | $0                | 15 min    | n/a                                       |
| 7   | Expo account, project and token                | in progress              | $0 (Free plan)    | 30 min    | n/a                                       |
| 8   | Apple Developer Program (organization)         | ✅ done                  | $99/year          | done      | n/a                                       |
| 9   | Google Play Console (organization)             | account made, verifying  | $25 once          | done      | Google's verification, up to several days |
| 10  | Create the app records in both stores          | Apple done; Play blocked | $0                | 30 min    | Play record waits for verification        |
| 11  | Signing credentials and submission keys        | to do (after 7)          | $0                | 45 min    | n/a                                       |
| 12  | First builds                                   | to do                    | $0                | 15 min    | about 30–90 min of build time             |
| 13  | TestFlight: internal, then a public link       | to do                    | $0                | 30 min    | Beta App Review, often about a day        |
| 14  | Play: internal, then closed testing            | blocked on 9             | $0                | 30 min    | Play review for closed testing            |
| 15  | Optional: token so CI runs on release PRs      | optional                 | $0                | 10 min    | n/a                                       |
| 16  | Connect your Mac to a Claude Code session      | optional                 | $0                | 10 min    | n/a                                       |

Running costs at launch: Apple $99/year, Google $25 once, Geoapify $0 (or $59/month for the
"API 10" plan if 3,000 credits a day stop being enough). Everything else starts free.

---

## 1. Check the website and domain-email requirement

> ✅ **Done for Apple** (enrollment is active). Google Play asks for the same organization
> website, so keep it up.

**Cost:** $0 if the LLC already has a website and email on its own domain; otherwise a domain
name (your registrar's price) and a simple one-page site. **Time:** 15 minutes to check.

Apple's organization enrollment requires
([Apple: enrollment](https://developer.apple.com/programs/enroll/)):

- "Your organization's website must be publicly available and functional, and its domain name
  must be associated with your organization." Social-media pages and registrar parking pages are
  not accepted.
- "Your work email address needs to [be] associated with your organization's domain name."

> ✅ **Domain bought 2026-12-21:** `sightroute.app`, at Cloudflare. It serves the website through
> GitHub Pages and forwards support@ mail.

A `github.io` address is not the LLC's own domain. Pick one:

- **If the LLC already has a website and email on its own domain**, use those. Nothing to buy.
- **If not**, buy a domain for the LLC now (it doesn't have to be the app's name), set up email
  on it (your registrar's email forwarding is enough to receive Apple's messages), and put a
  short page on it that names the LLC. GitHub Pages can serve it from the same repository later.

Google Play's organization form also asks for an organization website
([Google: organization accounts](https://support.google.com/googleplay/android-developer/answer/13628312)).

## 2. Get a free D-U-N-S number for the LLC

> ✅ **Done for Apple.** The same number is used for Google Play (below).

**Cost:** $0 (Apple's route is free; ignore third parties that charge). **Time:** 15 minutes,
then up to 5 business days for Dun & Bradstreet and up to 2 more for Apple to receive it.

1. Open Apple's [D-U-N-S lookup tool](https://developer.apple.com/enroll/duns-lookup/) and sign in
   with the Apple Account you'll use for the developer program (step 8).
2. Search for the LLC. D&B may already have a number for it.
3. If it isn't listed, submit the form. Have ready: **legal entity name** exactly as registered,
   **headquarters address**, **mailing address**, and your **work contact details**. D&B may call
   or email to verify, so keep the LLC's registration documents handy.
4. Wait. Apple says to allow "up to 5 business days" for D&B and then "up to 2 business days" for
   Apple to receive it. If it takes more than two weeks, contact D&B through
   [Apple's D&B support link](https://support.dnb.com/?CUST=APPLEDEV)
   ([Apple: D-U-N-S help](https://developer.apple.com/help/account/membership/D-U-N-S/)).

The same number is used for Google Play (step 9). Google requires the name and address in your
Google payments profile to "exactly match the details in your Dun & Bradstreet profile", so
write down exactly what D&B has on file.

## 3. GitHub repository settings

**Cost:** $0. **Time:** 20 minutes. Do these in the repository on github.com.

1. ✅ **Default branch → `main`.** Done. (Settings → General → Default branch.) Also done:
   Settings → General → Pull Requests → **Automatically delete head branches**, so merged
   branches clean themselves up.
2. ✅ **Pages from GitHub Actions. Done.** Settings → Pages → Build and deployment → Source → **GitHub
   Actions** ([GitHub docs](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)).
   The site and camera dataset publish at `https://sightroute.app/`.
3. **Let Actions open the release PR.** Settings → Actions → General → Workflow permissions →
   tick **Allow GitHub Actions to create and approve pull requests** → Save. release-please's
   docs say this may be needed.
4. **Private vulnerability reporting.** Settings → Security and quality → Advanced Security →
   Private vulnerability reporting → **Enable**
   ([GitHub docs](https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository)).
   `SECURITY.md` points reporters here.
5. **Description and topics.** On the repository home page, click the gear next to **About**.
   - Description: `Free, privacy-first navigation that shows license plate reader, speed and red-light cameras from OpenStreetMap and plans Privacy routes. No accounts, no tracking.`
   - Website: `https://sightroute.app/`
   - Topics: `navigation`, `privacy`, `alpr`, `license-plate-reader`, `surveillance`,
     `speed-camera`, `red-light-camera`, `openstreetmap`, `maplibre`, `expo`, `react-native`,
     `typescript`, `ios`, `android`, `foldable`, `cloudflare-workers`, `valhalla`, `open-data`.
6. **Actions secrets and variables.** Settings → Security and quality → Secrets and variables →
   Actions ([GitHub docs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)).
   You'll add values from later steps:

   | Name                      | Kind                         | From step | Used by                   |
   | ------------------------- | ---------------------------- | --------- | ------------------------- |
   | `CLOUDFLARE_API_TOKEN`    | Secret                       | 4         | `relay-deploy.yml`        |
   | `CLOUDFLARE_ACCOUNT_ID`   | Secret                       | 4         | `relay-deploy.yml`        |
   | `EXPO_TOKEN`              | Secret                       | 7         | `eas-build.yml`           |
   | `EXPO_PUBLIC_RELAY_TOKEN` | Secret                       | 6         | `eas-build.yml` (iOS job) |
   | `EXPO_PUBLIC_RELAY_URL`   | **Variable** (Variables tab) | 6         | `eas-build.yml` (iOS job) |
   | `RELEASE_PLEASE_TOKEN`    | Secret, optional             | 15        | `release-please.yml`      |
   | `RELAY_DIAG_TOKEN`        | Secret, optional             | 6         | `relay-smoke.yml`         |

   The relay deploy runs in the GitHub environment **`production`** (Settings → Environments → New
   environment). Give it a deployment-branch rule that allows only `main`, ideally a required
   reviewer, and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` there as environment
   secrets too. The data workflows (`places-index.yml`, `speed-limit-packs-publish.yml`) still read
   the repository-level copies.

7. **Squash merging.** Settings → General → Pull Requests: keep **Allow squash merging** on and
   set its default message to **Pull request title**; turn off merge commits and rebase merging.
   Each PR title then becomes one Conventional Commit on `main`, which release-please reads.
8. **Labels used by the issue forms.** Issues → Labels → **New label** for `triage` and
   `camera-data` (`bug`, `enhancement` already exist; Dependabot creates `dependencies`). Issue
   forms silently skip labels that don't exist.

## 4. Cloudflare account and API token

**Cost:** $0. The Workers Free plan includes 100,000 requests per day; Workers Paid starts at $5
per month if the app ever outgrows it
([Cloudflare: Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)).
**Time:** 15 minutes.

1. Create a free account at [cloudflare.com](https://www.cloudflare.com/) and verify the email.
2. Open **Workers & Pages** once. Cloudflare asks you to pick a `workers.dev` subdomain (for
   example `sightroute`). The relay is deployed under the name `sightroute-relay`, so its address
   will be `https://sightroute-relay.<your-subdomain>.workers.dev`. You'll need that address in
   step 6. The app has no built-in relay address: a build without `EXPO_PUBLIC_RELAY_URL` has
   no search or routing, and the build workflow refuses to make one.
3. Create the API token: **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers"
   template → Use template**. Under Account Resources pick your account; under Zone Resources
   pick "All zones" (you have none, which is fine). **Continue to summary → Create Token**, and
   copy it now; Cloudflare shows it only once
   ([Cloudflare: create a token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)).
   The template grants Workers Scripts, Routes, KV, R2 write and Tail read
   ([template list](https://developers.cloudflare.com/fundamentals/api/reference/template/)).
4. Save it as the GitHub secret **`CLOUDFLARE_API_TOKEN`** (step 3.6).
5. Copy your **Account ID** (Workers & Pages → Overview, in the right-hand column) and save it as
   the GitHub secret **`CLOUDFLARE_ACCOUNT_ID`**. The deploy workflow needs both secrets.

## 5. Geoapify account and API key (routing and search)

**Cost:** $0. The Free plan gives 3,000 credits a day and up to 5 requests a second, and allows
commercial apps in production as long as they show the required credit
([Geoapify: pricing](https://www.geoapify.com/pricing/)). The app already shows "Powered by
Geoapify" next to routes and search results, and the OpenStreetMap credit. If the app outgrows
the Free plan, "API 10" is $59/month for 10,000 credits a day. **Time:** 10 minutes.

What a credit buys: a normal route costs 1 credit, a Privacy route should cost up to 13 (the app
asks again up to six times, avoiding cameras, at 2 credits a round), each search costs 1 (the app
waits for a pause in typing before it searches) and each nearby-places chip costs 1. The
speed-limit sign (on by default) adds 1 credit to every route request, and so does each Route
option a user turns on (avoid tolls, highways or ferries): a Privacy route with the sign and all
three options on can reach 41 (see `workers/relay/README.md`). The Privacy route figure assumes
Geoapify charges all the camera points in one request as one "batch", which its pricing page
implies but doesn't spell out. After the first smoke test in step 6.1, compare the usage counter
on myprojects.geoapify.com
before and after: one run should use under 10 credits.

1. Open [myprojects.geoapify.com](https://myprojects.geoapify.com/) and sign up. No credit card
   is needed.
2. Create a new project, for example **Sightroute relay**.
3. Open the project's **API Keys** section. Geoapify makes one key automatically. Copy it.
4. Leave the key's optional restrictions (allowed IP addresses, HTTP referrers, origins) empty.
   The relay calls Geoapify from Cloudflare's servers, whose addresses change, and it sends no
   referrer or origin, so a restriction would block it.
5. Keep the key private: it goes into the relay in step 6.1, never into the app.

Geoapify's [privacy policy](https://www.geoapify.com/privacy-policy/) says it keeps request data
for successful requests generally no longer than 24 hours. Because of that, the store privacy
answers declare route points and search text as collected but not linked to you
(`store/privacy-labels.md`, `store/data-safety.md`).

## 6. Set the relay's secrets and deploy it

**Cost:** $0. **Time:** 15 minutes. You need Node 22 on your computer (or do it from the Mac
session in step 16).

The relay needs two secrets
([Wrangler commands](https://developers.cloudflare.com/workers/wrangler/commands/)):

```bash
cd workers/relay
npx wrangler login                          # opens the browser once
npx wrangler secret put UPSTREAM_API_KEY    # paste the Geoapify API key from step 5
openssl rand -hex 32                        # makes a random app token; copy it
npx wrangler secret put APP_TOKEN           # paste that token
openssl rand -hex 32                        # optional: a diagnostics token for the smoke test
npx wrangler secret put DIAG_TOKEN          # paste it; save the same value as RELAY_DIAG_TOKEN
```

Then deploy it: on GitHub, **Actions → Deploy relay → Run workflow** on `main` (any other branch
is refused). It tests the relay and
then deploys it, using the two Cloudflare secrets from step 4. (If you deploy before the Worker
secrets exist, `wrangler secret put` still works afterwards.) You don't need the optional
`PROVIDER`, `ROUTE_URL` and `GEOCODING_URL` settings unless you later host your own routing
server (see `workers/relay/README.md`).

Check it with the address from the deploy log (the health check needs no token):

```bash
curl https://sightroute-relay.YOUR-SUBDOMAIN.workers.dev/v1/health
```

It should print `{"ok":true}`.

Now record the two values the app needs:

- **`EXPO_PUBLIC_RELAY_URL`**: the relay address from the deploy log, for example
  `https://sightroute-relay.YOUR-SUBDOMAIN.workers.dev`.
- **`EXPO_PUBLIC_RELAY_TOKEN`**: exactly the same value as `APP_TOKEN`.

Add them to GitHub (step 3.6: the token as a secret, the URL as a variable) **and** to Expo
(step 7.5). The token is compiled into the app, so anyone can extract it. That is expected: it
only stops casual misuse, and the relay's rate limit does the real protecting. Never put the
Geoapify key in the app.

### 6.1 Swap in the Geoapify key (once, after step 5)

The relay was first deployed with a Stadia key. Do this after the Geoapify change has been merged
into `main` (the deploy workflow deploys `main`). Between steps 1 and 2 the live relay has the
new key but the old code, so routes and search fail for those few minutes. Nobody is using it yet,
so that's fine.

1. In a terminal on your computer:

   ```bash
   cd workers/relay
   npx wrangler secret put UPSTREAM_API_KEY    # paste the Geoapify key from step 5
   ```

   Wrangler asks "Enter a secret value:". Paste the key and press Return. It replaces the Stadia
   key straight away.

2. On GitHub, open **Actions → Deploy relay → Run workflow → Run workflow** (branch `main`). Wait
   for the green tick.
3. Then open **Actions → Relay smoke test → Run workflow → Run workflow**. It calls the live relay
   like the app does and prints a short summary. A green tick means routes, a Privacy-style route,
   search and address lookup all work through Geoapify. If it fails, the log says which check
   failed; send that to the lead. A yellow warning about "no_route" is not a failure.

## 7. Expo account, project and access token

**Cost:** $0. The Free plan includes "up to 15 Android and 15 iOS builds" at low priority; the
Starter plan is $19/month ([Expo: pricing](https://expo.dev/pricing)). iOS builds in this repo
run on GitHub's runners, so they don't use Expo build credits. (Expo's cloud `sdk-58` image
reportedly has Xcode 27.1 too, so iOS could later build on EAS instead.) **Time:** 30 minutes.

1. Create an account at [expo.dev/signup](https://expo.dev/signup). You can create an Expo
   organization named after the LLC and own the project there.
2. Link the project, once, from a computer with the repository and Node 22:

   ```bash
   cd apps/mobile
   npx eas-cli@latest login
   npx eas-cli@latest init
   ```

   `init` creates the project on expo.dev and prints its project ID. You can also create it on
   the website instead: in the organization, **Projects → Create a project** with the slug
   `sightroute`. Sightroute's project already exists: its ID and the `sightroute` owner are set in
   `app.config.ts`. A fork that builds under its own Expo account sets `EAS_PROJECT_ID` to its own
   ID; builds fail with "EAS project not configured" without one.

3. Create the token: **expo.dev → Account settings → Access tokens → Create token**
   ([Expo: programmatic access](https://docs.expo.dev/accounts/programmatic-access/)). A
   **robot user** token is best for CI, because it can't sign in anywhere; give the robot the
   Developer role on the project.
4. Save it as the GitHub secret **`EXPO_TOKEN`**.
5. Add the relay values on Expo, because cloud builds read variables from Expo's servers, not from
   GitHub ([Expo: environment variables](https://docs.expo.dev/eas/environment-variables/)):
   expo.dev → your project → **Environment variables** → add `EXPO_PUBLIC_RELAY_URL` and
   `EXPO_PUBLIC_RELAY_TOKEN` for the **preview** and **production** environments, with visibility
   **Plain text** or **Sensitive**. Not "Secret": Expo says secrets "do not provide any additional
   security for values that you end up embedding", and the app embeds these. Expo picks the
   environment from the profile: store builds (our `production` profile) use **production**,
   other builds (our `preview` profile) use **preview**
   ([Expo: environment variable usage](https://docs.expo.dev/eas/environment-variables/usage/)).
   Without these, builds fall back to a placeholder relay address and the token `dev`, and
   routing and search won't work.

## 8. Apple Developer Program as an organization

> ✅ **Done.** Apple accepted the enrollment. The notes below stay for reference (renewal is
> yearly, and the Free Apps agreement is worth a check in step 10).

**Cost:** $99 per membership year. **Time:** 30 minutes to apply; Apple's verification can take
from a day to a couple of weeks, and Apple may phone you. Needs steps 1 and 2 done.

Requirements ([Apple: enrollment](https://developer.apple.com/programs/enroll/)):

- The LLC must be "a legal entity that can enter into contracts with Apple". DBAs and trade names
  are not accepted. The LLC's legal name becomes the seller name on the App Store.
- A D-U-N-S number (step 2).
- **Legal binding authority:** you must be the owner or founder, an executive, or otherwise
  authorized to sign agreements for the LLC.
- A public website on the LLC's domain and a work email on that domain (step 1).
- An Apple Account with two-factor authentication, using your **legal first and last name**.
  Ideally use the LLC-domain email for it.

Steps:

1. Go to [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll/) →
   **Start Your Enrollment** (or use the Apple Developer app on your iPhone).
2. Choose **Company / Organization**, enter the D-U-N-S number and details exactly as D&B has
   them, and submit.
3. When Apple confirms, accept the Program License Agreement and pay.
4. In [App Store Connect](https://appstoreconnect.apple.com) → **Business**, accept the Free Apps
   agreement if prompted (no banking needed for a free app).

## 9. Google Play Console as an organization

> ⏳ **The account exists; identity verification is pending.** Wait for Google. Don't pay or
> create anything twice. Step 10 (Play app record) and step 14 wait on this.

**Cost:** US$25 once ([Google: registration](https://support.google.com/googleplay/android-developer/answer/6112435)).
**Time:** 30 minutes; identity and organization verification can take several days. Needs
step 2.

1. Sign up at [play.google.com/console/signup](https://play.google.com/console/signup) with a
   Google account for the LLC and choose **Organization**.
2. You'll need the D-U-N-S number, the organization's website (step 1), and a contact name,
   email and phone, plus a developer email and phone. Google verifies the emails and phone with
   one-time codes ([Google: organization accounts](https://support.google.com/googleplay/android-developer/answer/13628312)).
3. Link or create a **Google payments profile** whose legal name and address match D&B exactly,
   and pay the fee.

**Testing rule:** Google's requirement to run a closed test with at least 12 testers for 14 days
before production is documented for **personal accounts created after 13 November 2023**
([Google: testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)),
and Google's registration page lists testing requirements under personal accounts. An
organization account is the right choice here. Run a closed test anyway (step 14).

## 10. Create the app records

**Cost:** $0. **Time:** 30 minutes.

**App Store Connect** → Apps → **+** → New App:

- ✅ **Done:** the identifier `app.sightroute` is registered and the app record exists
  (platform iOS, name **Sightroute**, language English (U.S.), SKU `sightroute-ios`).
- **Still to do:** note the **Apple ID** number shown under App Information. That's the `ascAppId`; send it to the
  lead so it goes into `apps/mobile/eas.json` (`submit.production.ios.ascAppId`). Non-interactive
  TestFlight uploads need it.
- **Still to do:** fill the listing from `store/app-store.md`, App Privacy from `store/privacy-labels.md`, and the
  age rating from `store/app-store.md`.

**Play Console** (⏳ waits for identity verification) → **Create app**: name from `store/google-play.md`, default language en-US, App,
Free. Then work through the Dashboard's setup tasks using `store/google-play.md` and
`store/data-safety.md`. The package name `app.sightroute` is fixed by the first upload.

The bundle ID and package name are permanent after the first upload.

## 11. Signing credentials and submission keys (one time)

**Cost:** $0. **Time:** about 45 minutes. CI runs with `--non-interactive` and can't create
credentials, so do this once by hand, on any computer with the repository.

```bash
cd apps/mobile
npx eas-cli@latest credentials -p ios
```

- Choose the **production** profile → sign in with your Apple Account → let EAS create the
  **Distribution Certificate** and **Provisioning Profile**.
- Still in that menu: **App Store Connect: Manage your API Key → Set up your project to use an
  API Key for Expo Submit**, so CI can upload to TestFlight
  ([Expo: submit to the App Store](https://docs.expo.dev/submit/ios/)).
- For `preview` (ad hoc) builds: register your iPhone Duo with `npx eas-cli@latest device:create`
  and open the link on the phone. Then run `npx eas-cli@latest credentials -p ios` again, choose
  the **preview** profile, and let EAS create the ad hoc provisioning profile that includes the
  phone. Repeat this whenever you add a device.

```bash
npx eas-cli@latest credentials -p android
```

- Choose **production** → let EAS **generate a new keystore**. EAS keeps it; never lose access to
  the Expo account, because Play requires the same upload key for every update.
- Create a Google Cloud **service account** that can release to your Play Console app, and
  download its JSON key. Expo's step-by-step guide with screenshots:
  [Creating a Google Service Account](https://expo.fyi/creating-google-service-account). Then, in
  the same `credentials` menu, choose **Google Service Account → Manage your Google Service Account
  Key for Play Store Submissions → Set up a Google Service Account Key for Play Store
  Submissions** and give it the JSON file
  ([Expo: submit to Google Play](https://docs.expo.dev/submit/android/)). Keep the JSON file
  private and out of the repository.

More: [Expo: app credentials](https://docs.expo.dev/app-signing/app-credentials/).

## 12. First builds

**Cost:** $0. **Time:** 15 minutes, then about 30–90 minutes of build time (the Free plan's
Android queue is low priority).

1. GitHub → **Actions → EAS build → Run workflow**.
2. Start with `platform: android`, `profile: preview` to check everything works. Install the APK
   from the build page on an emulator.
3. Then `platform: all`, `profile: production`, **submit: on**.
   - Android: built on Expo's servers and submitted to the Play **internal testing** track.
     **Until the app has been published once, Google only accepts draft releases** ("The app
     stays in draft status in Play Console until you complete the store listing and setup
     tasks"). `apps/mobile/eas.json` already sets `"track": "internal"` and
     `"releaseStatus": "draft"` under `submit.production.android`, so press **Start rollout**
     on the draft in Play Console once the listing and setup tasks are done. Or, for this first
     build, run with submit off, download the `.aab` from the build page on expo.dev, and upload
     it yourself under Internal testing → Create new release.
   - iOS: built on GitHub's Xcode 27.1 runner, attached to the run as an `.ipa`, and uploaded to
     TestFlight.

If the iOS job fails at signing, re-run step 11's iOS part. If it fails at submit, check the
`ascAppId` from step 10.

## 13. TestFlight: internal testing, then a public link

**Cost:** $0. **Time:** 30 minutes; Beta App Review for the first external build typically takes
about a day.

1. App Store Connect → your app → **TestFlight**. Once the build finishes processing, fill in
   **Test Information** (beta description and feedback email; text in `store/review-notes.md`)
   and answer the export compliance question if asked.
2. **Internal testing:** create a group, add yourself, install **TestFlight** on the iPhone Duo,
   and test.
3. **External testing:** under External Testing, create a group, add the build, and submit it for
   **Beta App Review**. "The first build you submit requires a full review, but later builds for
   the same version might not."
4. When approved: group → Testers → **Create Public Link** → **Open to Anyone** (optionally set
   a tester limit; Apple allows up to 10,000) → **Confirm**, and share the link
   ([Apple: invite external testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers)).

## 14. Google Play: internal, then closed testing

**Cost:** $0. **Time:** 30 minutes; closed testing goes through Play's review.

1. Play Console → **Test and release → Testing → Internal testing** → Testers: add an email list
   (up to 100 testers) → copy the join link. The build from step 12 is already here.
2. Finish the **App content** declarations (`store/google-play.md`), including the **foreground
   service** declaration with a short video, and the store listing.
3. **Closed testing**: create or use the closed track, add testers by email list or a Google
   Group, **promote** the internal build to it, and submit for review. The opt-in link appears
   once the status is "Published"
   ([Google: testing tracks](https://support.google.com/googleplay/android-developer/answer/9845334)).

You have no Android phone, so test on the Android Studio emulator (`store/screenshots.md`
explains the setup) and with volunteer testers from the closed track.

## 15. Optional: let CI run on release PRs

**Cost:** $0. **Time:** 10 minutes.

Pull requests opened by the workflow's built-in token don't trigger other workflows, so CI does
not run on release-please's PR. To fix that: GitHub → your avatar → **Settings → Developer
settings → Personal access tokens → Fine-grained tokens → Generate new token**, limited to this
repository, with **Contents: Read and write** and **Pull requests: Read and write**. Save it as the
secret **`RELEASE_PLEASE_TOKEN`**. The workflow uses it automatically when it exists. Renew it
before it expires.

## 16. Connect your Mac to a Claude Code session

**Cost:** $0 with your Claude plan. **Time:** 10 minutes. Needed only for Mac-only work, such as
the iOS Simulator screenshots or a local iOS build.

1. On the Mac, install or update the [Claude desktop app](https://claude.ai/download) and sign in.
2. Clone the repository into a normal folder, for example `~/Developer/sightroute`. Not your home
   folder itself, and not a hidden folder or anything under `~/Library`.
3. In the desktop app: **Settings → Claude Code → Remote Control**. Set Remote Control so it can
   start new sessions, and add the repository folder to the **Folders** list. Adding a folder
   marks it as trusted.
4. Leave the app open and the Mac awake and online.
5. In the Claude Code session that needs the Mac, Claude asks to use that folder. Approve the
   prompt in the Claude app. From then on, commands such as `xcrun simctl` run on your Mac.

To disconnect, use the session's connected-computer menu on claude.ai, or remove the folder in
the same settings page. Details: [Claude Code: Remote Control](https://code.claude.com/docs/en/remote-control).
