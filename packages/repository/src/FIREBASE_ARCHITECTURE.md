# Firebase Architecture

Design notes for the Firebase-backed repository implementation. This doc
describes the target architecture; work in progress towards it is tracked in
issues and PRs.

## Firestore for data

### Collection structure

```
surveys/{surveyId}
surveys/{surveyId}/locations/{locationId}
surveys/{surveyId}/surveyors/{surveyorId}
surveys/{surveyId}/observations/{observationId}
```

Subcollections rather than top-level collections. This scopes all queries to a single survey, keeps `getSurveyContext` efficient (one doc read + three subcollection queries in parallel), and allows security rules to gate access at the survey level.

### Offline persistence

Firestore's client SDK has built-in offline persistence. When the device is offline:
- Reads are served from a local disk cache (IndexedDB in the JS SDK; the native SDKs behind `@react-native-firebase` use LevelDB on iOS and SQLite on Android)
- Writes go to the local cache + a pending writes queue (also persisted on disk)
- `onSnapshot` listeners fire from the local cache
- When connectivity returns, pending writes flush to the server automatically

**The cache survives app kills, reboots, and app updates.** It is persisted to disk, not held in memory.

**Reading back our own writes**: repositories queue writes without awaiting them (the promise only resolves on server ack) and return the doc from the cache via `readOwnWrite`. RNFB sends each call to the native SDK separately, and on Android they run on a thread pool, so an immediate `getDocFromCache` can overtake the write it follows. `readOwnWrite` polls the cache until the doc carries the write's `updatedAt` stamp.

**Surveyor order**: Firestore returns subcollection docs in document-ID order, and IDs are random. Every surveyor read (`findBySurveyId`, `subscribeBySurveyId`, `getSurveyContext`, `subscribeSurveyContext`) therefore sorts with the domain's `compareSurveyors`: lead first, then by `createdAt`, then by ID. Screens can rely on the list order.

**Recommended SDK**: use `@react-native-firebase/firestore` (native SDK) rather than the Firebase JS SDK. The native SDK has offline persistence enabled by default and uses SQLite, which is more robust for the offline-heavy field survey use case.

**Typical surveyor experience:**
1. Morning at home (online): enter code, survey data fetched and cached to disk
2. Kill the app, drive to site (no signal)
3. Reopen app (offline): pick the survey from the recent-surveys list (or re-enter the code), and it loads from the disk cache instantly
4. Record observations all evening — writes queue locally
5. Drive home (signal returns): pending writes sync automatically, remote changes arrive via `onSnapshot`

**Cache size**: the native SDKs default to 100MB (configurable, or unlimited); BAPP doesn't change it. A survey with 50 observations is well under 1MB. Not a concern.

### Real-time subscriptions

The `subscribe*` methods map directly to Firestore's `onSnapshot`:
- `subscribeById` → `onSnapshot(doc(db, 'surveys', id), callback)`
- `subscribeBySurveyId` → `onSnapshot(collection(db, 'surveys', surveyId, 'locations'), callback)`

Firestore pushes changes via a persistent WebSocket connection. No polling. Cost is one read per document in the initial snapshot, then one read per document that changes — no charge for keeping the connection open or for "no change" heartbeats.

### Date handling

Firestore stores dates as `Timestamp` objects. The repository implementation must convert between `Date` (used in the domain) and `Timestamp` (used in Firestore) on read and write.

### The `data` bag

`Record<string, unknown>` maps directly to a Firestore map field. No special handling needed — Firestore stores nested objects natively.

## Firebase Storage for media

Images are stored in Firebase Storage (backed by Google Cloud Storage) at paths like:
```
surveys/{surveyId}/boundary/{sanitizedFileName}
surveys/{surveyId}/locations/{locationId}/frontView/{fileName}
surveys/{surveyId}/locations/{locationId}/equipment/{fileName}
```

### Resumable uploads

Use `uploadBytesResumable()` for all image uploads. If the connection drops mid-upload, the SDK resumes from where it left off rather than restarting. `MediaRepository.upload()` reports progress through `UploadOptions.onProgress`.

Every path sits under `surveys/{surveyId}/`, so Storage rules can check survey membership and a survey's media can be found, cached and deleted by prefix (see [Security rules](#security-rules)). The adapter owns file-name sanitization.

### Media assets: source vs. render, and the async status model

Every image is modelled in the domain as a `MediaAsset { sourceRef, renderRef,
status }` field on its parent document (`Survey.boundary`,
`Location.frontViewImage`, `Location.equipmentImage`), not a bare reference.
This exists because a source may need normalization the client can't display
directly — a boundary **PDF** must be rasterized, an iOS **HEIC** photo
transcoded — and under Firebase that normalization is **asynchronous**.

**Two substrates carry two different concerns:**

| Concern | Lives on | Scope | Written by |
|---|---|---|---|
| `uploading` + progress | the `UploadTask` (in memory) | this device, ephemeral | `uploadBytesResumable` |
| `processing`/`ready`/`failed` + `renderRef` | a **field on the parent doc** | all devices, durable | the rasterizer writeback |

Because the durable status is a document field, flipping it to `ready`
propagates to every device for free via the existing `onSnapshot` subscription
— no extra channel. The write path must be **eventually consistent**:
`setBoundaryImage` (and future photo setters) resolve when the *source* is
stored and its state recorded, **not** when the render is ready. For a PDF the
adapter returns `{ sourceRef, renderRef: null, status: 'processing' }`. The
design is for a rasterizer (on-device, or server-side as an extension — see
below) to render page 0 to a PNG and write `renderRef` +
`status: 'ready'` back onto the parent doc, for the subscription to deliver.

**Rasterize location is deferrable — but constrained by offline PDF drawing.**
Whether rasterization runs in a Cloud Function (server) or on-device (client)
only changes *who writes `renderRef`*. The composed read flow for **other
devices** (which receive `renderRef` via subscription and download it) is
identical either way:

```
subscribe(surveyId) → MediaAsset → (status === 'ready')
                                 → mediaRepo.getDownloadUrl(renderRef)  // cache-or-download
                                 → local file:// URI → render → overlay flight paths
```

The constraint on the choice: the **originating device must be able to draw
immediately and offline** (offline-first). A raster source is fine either way.
But a **PDF** can only be drawn as its rendered raster — so **server-side-only**
rasterization means a freshly-picked PDF is *not drawable offline* until it
round-trips to the Cloud Function and back. Preserving offline PDF use therefore
requires **client-side (or hybrid)** rasterization: the origin device produces a
local raster to draw on immediately, with the server render as the canonical
copy other devices download. This guarantee — not incidental convenience —
should decide the rasterization location.

**`status` is a global / other-devices signal.** `processing` means "the shared
render isn't ready for devices that don't already hold the bytes." The
originating device must never spinner on its own boundary: it draws on the local
bytes it just picked (in-session) or a local cache hit (later), and treats the
doc `status` as informing *other* devices, not itself.

**Replace lifecycle & garbage collection.** A media asset is ≥2 Storage objects
(e.g. a boundary PDF source + its PNG render). Deletion is holistic (the whole
group) and is **garbage collection decoupled from the write path**, governed by
the invariant *"the live, fully-rendered asset is never deleted until its
replacement reaches `ready`."* So a slow/failed re-upload leaves the previous
image live rather than blanking it; GC of the superseded group happens
out-of-band (or in a survey-completion sweep, which also covers the GDPR
Storage-cleanup gap noted below).

### Offline image caching

Firestore's offline cache does **not** cover Firebase Storage files. Images must be explicitly downloaded and cached to the device filesystem for guaranteed offline access. Receiving a `renderRef` via subscription is therefore **not** the same as having a displayable image — the device must still resolve it through `getDownloadUrl` (local-cache-or-download) to obtain a `file://` URI.

**Caching strategy:**
- `getDownloadUrl(reference)` checks the local filesystem first. If the file exists, return the local path. Otherwise, download from Firebase Storage to a local cache directory and return the local path.
- The cache mirrors the storage reference path under `cacheDirectory/bapp-media/` (guarded by `assertSafeReference`). If the admin re-uploads an image, the reference on the entity changes, so the old cache entry becomes stale and the new one is downloaded.
- Use `expo-file-system` for `downloadAsync`, `getInfoAsync`, and `deleteAsync`.

**Pre-fetching:** when a survey opens, `ActiveSurveyProvider` calls `SurveyService.prefetchMedia`, which resolves every image reference in the context (boundary image, front-view photos, equipment photos) through `getDownloadUrl` in parallel while the device still has signal.

**Cleanup:**
- `clearCache(surveyId?)` on the media repository deletes a survey's cached files. The app calls it when a survey expires, is deleted, or is removed from the device (see [Data retention](#data-retention-gdpr)).
- For device storage pressure, an LRU eviction strategy could be added, but at ~2MB per image and ~20 images per survey (~40MB total), this is unlikely to be needed.

### Cost

- Uploads are free
- Storage: pay per GB stored
- Downloads: pay per GB downloaded
- For bat surveys with ~20 photos per survey, costs are negligible
- Firebase Storage has a 5GB free tier

## Data protection position (UK GDPR)

GDPR applies to every BAPP survey, public or not. "Public" means
*code-gated*, not unregulated, and GDPR has no concept of BAPP "owning" the data —
it asks who decides why and how personal data is processed.

### Whose personal data a survey holds

| Data subject | Identifying data |
|---|---|
| Homeowner / occupier | Postcode, exact site position (`sitePin`, optional), location coordinates, front-view photos, boundary plan — and that protected bats roost at their property |
| Surveyors | Names as entered; which observations they made, and when |
| Admin / ecologist | Their anonymous Firebase UID (a pseudonymous online identifier) |
| Every app user | App Check, Crashlytics and support-request data |

### Roles

- **The survey admin (ecologist / consultancy) is the controller** for survey
  contents: they decide the purpose and what is recorded. The household exemption
  does not apply — this is professional work.
- **BAPP (operated by Kerry Tooley) is a processor** for survey contents, storing
  and syncing them only on the admin's instructions. Processor duties: Article 28
  terms with the controller, appropriate security (Article 32), deletion/return on
  instruction, helping the controller answer data-subject requests, and notifying
  breaches.
- **BAPP is the controller** for its own operational data: anonymous UIDs, App
  Check, Crashlytics, support requests.
- If BAPP ever uses survey data for its own purposes (aggregate statistics,
  research), it becomes a controller for that use and needs its own lawful basis.
- Accounts (see [Vision: accounts](#vision-accounts-aspirational)) would not change
  these roles. They make the controller *identifiable*; they are not needed to be
  compliant.

### Consequences for the system

| Obligation | How BAPP meets it |
|---|---|
| Security of processing | Membership-based rules and server-checked codes — see [Survey membership](#survey-membership). |
| Processor terms | Terms of service with Article 28 clauses, accepted by the admin when creating a survey (version + timestamp recorded). |
| Storage limitation | Fixed retention via Firestore TTL + Storage cleanup — see [Data retention](#data-retention-gdpr). |
| Erasure | Admin can delete a survey and remove surveyors in-app. Data-subject requests are routed to the admin where possible; where the admin can't be identified (anonymous), the operator deletes a survey only on proof of control, which means the requester supplies the survey's admin code. |
| Breach notification | Breach runbook. Anonymous admins can't be emailed, so an in-app banner driven by `config/flags` is the channel for notifying them (release B). |
| Transparency | A privacy notice that matches this section, plus short in-app notices when creating/joining a survey and the deletion date shown on each survey. |
| Records | A record of processing (Article 30), a DPIA (home locations combined with protected-species data), and an ICO data protection fee self-assessment (BAPP is exempt while it is free and not trading; re-check if that changes). |

### Where the privacy notice lives

A policy change has to be made in every one of these places:

| # | Location | Role | How it's updated |
|---|---|---|---|
| 1 | Repo `kerrytooley/BAPP-Privacy-Policy`, `index.html`, published by GitHub Pages at `https://kerrytooley.github.io/BAPP-Privacy-Policy/` | **Master copy**, and the URL the App Store and Play listings link to | Edit there; GitHub Pages redeploys |
| 2 | App Store Connect → App Privacy (the privacy "nutrition label") and Play Console → Data safety | Store declarations, which must agree with the policy | Edit in each console; they aren't in the repo |
| 3 | In the app: the camera/photo permission prompts (`apps/mobile/app.json`), the notices when creating/joining a survey, and links to the policy and terms | Just-in-time notices | Ship with the app |

The policy text, and every declaration, follows this section. Specifically:
- BAPP is the processor for survey contents, and the controller for its own
  operational data.
- The retention periods are stated, including how long backups keep deleted data.
- Every sub-processor is listed: Google Firebase (Firestore, Storage, Auth,
  Crashlytics) and any future email provider.
- The store declarations cover everything the app collects, including the crash
  data Crashlytics records against the anonymous UID.
- "Last updated" changes with every edit.

## Authentication and access

### Anonymous identities and App Check

**Firebase Anonymous Auth** gives each app install a unique UID without requiring credentials. Every Firestore and Storage request carries a token signed by Firebase, so the server knows `request.auth.uid` and a client can't forge it. A UID identifies an **install, not a person**: it survives app updates and restarts, but a new device, a reinstall or clearing app data usually produces a new one.

**What Anonymous Auth does NOT protect against:**
- Anyone can call `signInAnonymously()` and get a valid token
- Firebase config is embedded in the client bundle and is always public
- `request.auth != null` only means "someone used the Firebase SDK," not "someone with a valid survey code"

**Firebase App Check** verifies that requests come from the genuine app binary using device attestation (Apple App Attest / DeviceCheck, Google Play Integrity). It is enforced on Firestore and Storage. It blocks scripts and modified clients without requiring user accounts, but it "prevents some, but not all, abuse vectors": a token from a genuine install is reusable for its lifetime (1 hour by default).

**App Check is anti-abuse attestation, NOT authorization** — it limits *what client* can reach the backend, not *what data an app user can reach*. Every anonymous user of the genuine app passes both `request.auth != null` and App Check, so App Check can't separate one survey's members from another's. That separation comes from survey membership, below.

### Survey membership

The security rules, not the app, decide who can see a survey. There is no server
code: every flow below is a client write (usually an atomic batch) that the rules
accept or reject, so all of it works offline-first — queued writes are judged
against the server's state and clock when they sync.

**Data model**

| Path | Contents | Who can read |
|---|---|---|
| `surveys/{sid}` | Survey fields, plus `memberUids`, `adminUids`, `createdBy`, `sidNonce`, `expiresAt` | Members (and a member can list surveys whose `memberUids` contain their own UID) |
| `surveys/{sid}/private/codes` | `{ adminCode, surveyorCode, expiresAt }` | Admins only |
| `joinCodes/{code}` | `{ surveyId, role: 'admin' \| 'surveyor', expiresAt }` | Any signed-in user, by exact code only — never listed or queried |
| `surveys/{sid}/joins/{uid}` | `{ code, expiresAt }` — this install's proof that it knew a code | Its own UID only |
| `surveys/{sid}/{locations,surveyors,observations}/{id}` | Survey content, each with `expiresAt` | Members |

**Survey ids are bound to their creator:** `sid = sha256(uid + '/' + sidNonce)`,
truncated to 32 hex characters, with a random `sidNonce` stored on the survey.
Only the creating install can create a survey at that id, so a former member who
knows a deleted survey's id can't re-create it and inherit any children or media
still awaiting deletion.

**Visits share a `projectId`, not membership.** Surveys of one site carry the
same random `projectId`. It groups them on screen and grants nothing: each visit
has its own codes, members and children, so joining one gives no access to
another, and no query lists a project's surveys. The app groups the visits it has
opened (`recentSurveys.ts`). A visit's boundary is copied to its own storage path,
so deleting one visit never affects another, and it takes the earlier visit's
`expiresAt` so visits don't extend how long the site's details are kept. Surveys
made before this have no `projectId`; adding a visit sets it. Known gap: two
admins who each add the first visit to the same older survey while offline can
set different ids, which leaves those visits in separate groups.

**Flows**

1. **Create (offline-capable).** The creating device generates both codes and
   writes one batch: the survey doc (`adminUids == memberUids == [uid]`),
   `private/codes`, and both `joinCodes` entries. The rules check each part
   against the others' post-batch state (`getAfter`), so the survey, its codes and
   their lookup entries always match. A `joinCodes` create fails if that code
   already exists, so a collision (about 1 in 2.2 billion per code) rejects the
   batch when it syncs; the app surfaces that like any rejected write and offers
   to retry with new codes.
2. **Join.** The device looks up `joinCodes/{code}` (a single-document read, so it
   needs a connection the first time) to learn the survey id and role. It then
   writes one batch: `surveys/{sid}/joins/{myUid}` = `{ code }`, and an
   `arrayUnion` adding its own UID to `memberUids` (and to `adminUids` for an
   admin code). The rules check that the code maps to this survey with that role,
   that the update adds exactly the caller's UID and changes nothing else, and
   that membership stays at or below 100. The lookup gives up after 8 seconds
   (`lookupTimeoutMs`), so with no signal the app says so promptly instead of
   waiting on Firestore's own retries.
3. **Edit.** Admins edit any survey field except identity and membership;
   surveyors may change only the weather fields. Members write survey content;
   only admins create or delete locations.
4. **Remove a member.** In one batch the admin removes the UID, deletes the
   member's `joins` doc and **issues new codes**: the old `joinCodes` entries are
   deleted, new ones created, and `private/codes` updated. The rules refuse a
   removal without new codes, so a removed install can't rejoin with a code it
   already knows. The last admin can't be removed. Existing members are unaffected.
5. **Issue new codes** without removing anyone: the same code swap on its own.
   Existing members keep access; the old codes stop working.

**Device-side behaviour**

- **Codes are only needed to join.** After joining, access comes from membership,
  so returning offline works from the cache.
- **Join links.** The share message for the surveyor code carries
  `https://join.bapp-app.com/j#<code>`. Tapping it opens BAPP (Universal Links /
  App Links, verified by `firebase/hosting/.well-known/`) and joins as if the
  code had been typed; without the app, the hosted fallback page shows the code
  and store links. The code is in the fragment, which browsers never send, so it
  stays out of hosting logs and link previews. `bapp://j#<code>` is the same
  link through the app's scheme. Admin codes are never shared as links.
- **Several admins.** Anyone who joins with the admin code becomes an admin, and
  all admins are equal. Admins who join with the code accept the processor terms
  on first admin join, as the creator does.
- **Re-entering a code offline.** The device keeps its own map of code →
  `{ surveyId, role }` in secure storage, written on create and on each successful
  join, and resolves codes locally. A rejoin from this map needs no reads, so it
  can be queued offline and is judged against the codes current at sync.
- **Recovery after a UID change.** A new install rejoins with the code: the admin
  code restores admin access, the surveyor code restores membership. Losing both
  the device and the admin code can only be recovered through the operator, on
  proof of control (see [Data protection position](#data-protection-position-uk-gdpr)).
- **Lost access is surfaced.** `subscribeSurveyContext` takes an `onLost`
  callback, called at most once when the server says the survey is gone, a
  listener is refused (`permission-denied`), this device's uid leaves
  `memberUids` (the only sign under the adoption rules), or one of the survey's
  queued writes is refused (`config/write-failures.ts`, fed by `queueWrite`).
  The device that deleted the survey isn't told. The app explains, lets an
  admin export what is on the device, then forgets the survey locally. A code
  collision on an offline create is retried with new codes instead
  (`FirebaseSurveyRepository.create`). Known gaps: a refused write while nothing
  is watching that survey is only logged (the next open shows the notice), and
  a removed device keeps its Firestore cache of the survey until the app's
  data is cleared.
- **Removed surveyors.** Removing a surveyor who has recorded observations
  anonymises them (`name: null`, `data.removedAt`) so the observations and
  their location stay. `SurveyService` lists them in
  `SurveyContext.removedSurveyors`, not `surveyors`, and the report shows them
  as "Removed surveyor".
- **Deleted surveys can't be resurrected by stale writes.** Survey edits use
  `updateDoc`, which fails on a missing doc; child writes fail the membership
  check once the survey doc is gone; and the survey id can only be re-created by
  its creator.
- **Lookups carry `surveyId`.** Every repository lookup is survey-scoped; the rules
  allow no collection-group queries.
- **Minimum supported version.** `config/flags` (`minVersionIos`,
  `minVersionAndroid`, `storeUrlIos`, `storeUrlAndroid`) holds the minimum app
  version, and older versions show an "update required" screen. The check uses
  the last fetched value and never blocks offline use when a fetch fails.
- **App settings live in Firestore, not Remote Config.** `config/flags` is
  readable by any signed-in device and written only with the Admin SDK
  (`firebase/admin`, `legacy-flag`). `@react-native-firebase/remote-config`
  pulls in `@react-native-firebase/analytics`, which would autolink Google
  Analytics into the app; the privacy notice doesn't cover that.

**Guessing codes.** Codes are six lowercase alphanumeric characters
(36⁶ ≈ 2.2 billion). A targeted attack on one survey is infeasible. Rules can't
keep a global count of failed attempts or rate-limit by IP, so an untargeted
attack is limited only by App Check and by the number of live codes (two per
survey, removed when the survey expires). Optionally, the rules can limit each
install to one code lookup every 10 seconds. A hard cap on failures needs server
code (see [If we used Cloud Functions](#if-we-used-cloud-functions)).

### Vision: accounts (aspirational)

Accounts are **not** required to meet BAPP's security and privacy obligations —
the membership model above does that. They are a product enhancement building on
the same `memberUids` / `adminUids` model.

What accounts would add:
- **Optional sign-in** (Firebase Auth: Sign in with Apple, Google, email link or
  password), persisted across sessions. Guests carry on as before.
- **Upgrade in place.** `linkWithCredential` upgrades the device's anonymous user
  to the account and keeps the UID, so existing memberships carry over.
- **Private surveys:** owned by the creator's account, joined by invite only (no
  public code). Prefer single-use or expiring invite links over email invites, so
  BAPP never needs to look up users by email.
- **A cross-device survey list** with search (client-side filtering of the user's
  own `array-contains` query; Firestore has no full-text search).
- **Self-service data rights:** delete owned surveys, decline invites, unlink from
  surveys, export your data.
- **Identifiable controllers,** making data-subject requests and processor terms
  easier to handle.

Requirements that come with accounts:
- **In-app account deletion** (App Store guideline 5.1.1(v)) that deletes or
  transfers owned surveys, unlinks memberships and deletes the Auth user.
- **Sign in with Apple** is required on iOS if Google sign-in is offered
  (guideline 4.8).
- **Ownership transfer** (or co-admins), so a survey isn't orphaned when its admin
  leaves.
- **Clear local data on sign-out** (Firestore cache, media cache, recent list),
  warning first if there are unsynced writes.
- **Firebase Auth becomes a sub-processor** holding emails and provider IDs, stored
  outside the Firestore region. BAPP itself still only receives the UID.

The SDK handles tokens end to end: the ID token (~1 hour) is attached to every
Firestore/Storage request automatically, and refreshed with a long-lived refresh
token kept in the iOS Keychain / Android Keystore.

**Further extension: limiting BAPP operators' access.** Firebase already encrypts
in transit (TLS) and at rest (AES-256). Anyone with Owner/Editor on the project can
still read Firestore; customer-managed keys don't change that. The realistic option
is least privilege plus audit:
- no standing broad IAM roles;
- just-in-time access through Google Cloud Privileged Access Manager, with a
  recorded justification;
- Firestore Data Access audit logs enabled.

End-to-end encryption is the only technical guarantee, but it breaks server-side
rasterization and export, makes invites a key exchange, and needs key recovery.

## Security rules

Firestore Security Rules are a Firebase-specific configuration language deployed separately (`firebase deploy --only firestore:rules`). They run server-side and are evaluated on every read/write request. They are not TypeScript and do not live in the app. The deployed rules are the files in `firebase/`, written test-first against the emulator (see [Testing](#testing)); this section lists the invariants they enforce, each of which has a test.

**Reads**
- Survey docs and their content: members only. Listing surveys: only a query
  constrained to the caller's own UID in `memberUids`.
- `private/codes`: admins only. `joins/{uid}`: that UID only.
- `joinCodes`: a single-document read by exact code; never listed or queried.
- No collection-group reads.

**Survey create**
- `adminUids == memberUids == [caller]`, `createdBy == caller`, and the id equals
  the hash of the caller's UID and `sidNonce`.
- `expiresAt` is in the future and at most 181 days after the request time.
- `private/codes` exists after the batch, and each `joinCodes` entry matches it
  both ways (same code, same role, this survey) — so each survey has exactly two
  live codes, and no one can point a code at a survey they don't administer.
- `joinCodes` entries can't be overwritten or updated; codes match
  `^[a-z0-9]{6}$`; documents accept only their known fields.

**Survey update**
- Join: only `memberUids`/`adminUids`/`updatedAt` change; the caller adds exactly
  their own UID; `adminUids` only with an admin code; the caller's `joins` doc
  (written in the same batch) names a code that maps to this survey; at most 100
  members.
- Admin edit: `createdBy`, `sidNonce` unchanged; `expiresAt` may be lowered,
  never raised; a membership change only removes members, keeps at least one
  admin, keeps admins a subset of members, and swaps **both** codes in the same
  batch, deleting the old `joinCodes` entries.
- Surveyor edit: only `startWeather`, `endWeather`, `updatedAt`.

**Content and expiry**
- Every child doc carries `expiresAt` no later than its survey's, and it can never
  be raised — nothing outlives its survey's original deadline.
- Locations: admins create and delete; members update. Surveyors and
  observations: members create and update; admins delete surveyors; members delete
  observations.
- Once a survey doc is gone, anyone signed in may delete its leftover children,
  `private`, `joins` and `joinCodes` docs (clean-up).

**Storage** (`storage.rules`)
- Everything lives under `surveys/{sid}/`. Members read and upload (images or PDF,
  under 25 MB); admins delete. Membership is checked with a cross-service
  `firestore.get()` on the survey doc (the `(default)` database only; each check
  is a billed Firestore read; deploying it grants Storage an IAM permission).

**Limits to respect:** at most 10 `get`/`exists`/`getAfter` calls per operation
and 20 per batch (repeated reads of the same doc may be cached). The heaviest
flow — remove a member and issue new codes — is close to the batch limit, so
keep it to the documented writes.

**Known trade-offs:** any member can delete any observation and lower any child's
`expiresAt` (an integrity risk, not a confidentiality one). Restricting writes to
each writer's own records would need a `createdByUid` field, plus a check that no
flow has one device writing for another surveyor. Revisit this with accounts.

## Data retention (GDPR)

Retention needs no server code. Every Firestore document carries `expiresAt`, and
a TTL policy on each collection group deletes it; a Cloud Storage lifecycle rule
deletes media by age. The retention periods are stated in the privacy notice.

### Firestore: TTL on every document

- **One deadline per survey.** The creating device sets the survey's `expiresAt`
  to about 180 days after creation. The rules cap it at 181 days after the
  server's request time, and the 1-day margin stops a fast device clock getting an
  offline-created survey rejected at sync.
- **Children inherit it.** Every child doc (`locations`, `surveyors`,
  `observations`, `private`, `joins`, plus the `joinCodes` entries) carries an
  `expiresAt` no later than the survey's, so nothing outlives the survey.
- **Completion can bring it forward.** An admin may lower the survey's
  `expiresAt` (for example to 30 days after completion); it can never be raised.
  Children keep their original deadlines, but are unreadable once the survey doc
  is gone.
- **TTL policies** exist on the `expiresAt` field of every collection group:
  `surveys`, `locations`, `surveyors`, `observations`, `private`, `joins`,
  `joinCodes`. TTL deletes typically happen within 24 hours of expiry, in no
  particular order, and don't cascade to subcollections — which is why every
  document carries its own date. TTL deletes need billing enabled and are charged
  as deletes.
- **On devices,** `expiresAt` arrives with the survey, so the deletion date can be
  shown offline. Show it wherever a survey appears, and remind admins that BAPP is
  not an archive: "Download your report to keep a permanent copy."

### Storage: lifecycle by age

- A lifecycle rule on the bucket deletes objects older than the retention period.
  Age counts from upload, so a photo added late in a survey lives that much past
  the survey's deadline. The privacy notice states the resulting maximum (survey
  lifetime plus the lifecycle age). Lifecycle changes take up to 24 hours to apply,
  and deleted objects can be kept for the bucket's soft-delete window.

### Deleting a survey early

An admin deletes a survey from the app while online: media first (Storage rules
need the survey doc to confirm the admin), then the child docs, the codes and
`joinCodes` entries, and finally the survey doc. If any step fails, TTL and the
lifecycle rule remove the rest by their deadlines.

### Other copies

- **Devices:** the recent-surveys list, the media cache, the local code map and
  the Firestore cache are cleared when a survey expires or is deleted.
- **Backups:** point-in-time recovery and exports keep deleted data for their
  retention window. The privacy notice states that window.
- **Logs and crash reports:** survey IDs only — never names, postcodes, coordinates
  or codes.

## If we used Cloud Functions

BAPP deliberately runs without server code: the backend is the security rules,
TTL policies and a Storage lifecycle rule, all deployed with the Firebase CLI. The
first function would bring a one-time cost — a `functions/` workspace, the
Functions emulator in e2e, a CI job, a deploy step, and budgets — which every
later function reuses. Blaze is required either way (TTL deletes and Cloud Storage
need it), so the plan doesn't change.

The data model above is the one a function would use, and server code using the
Admin SDK isn't subject to the rules, so each extension is an addition rather than
a migration:

| Extension | What it adds | Change |
|---|---|---|
| **Server-side PDF/HEIC rasterization** | A Storage upload trigger renders the canonical raster and writes `renderRef` + `ready` back to the parent doc. The device still renders locally to draw offline. | Additive; `MediaAsset` was designed for this write-back |
| **`joinSurvey` callable** | A hard cap on failed code guesses, per-IP limits, single-use App Check tokens, attempt logging, and no public code lookup. | The app swaps its `MembershipGateway` adapter; once old versions are below the minimum, the rules stop clients writing `joins` and membership |
| **Code collision handling** | A create trigger reassigns a clashing code, so an offline-created survey is never rejected for it. | Additive |
| **Completion-based retention and cascade** | A completion trigger shortens deadlines for the whole survey; a delete trigger removes children, media and codes at once. TTL and lifecycle stay as the backstop. | Additive |
| **Server-side survey deletion** | A callable does the recursive delete, so a half-finished client delete can't happen. | The app swaps its survey-deletion adapter |
| **Server-side export** | The export package (`@bapp/export`) runs in a function, e.g. to email a report. | Additive |
| **Budget lockdown** | A function on a budget alert deploys restrictive rules. | Additive |

Functions would be deployed in `europe-west2`, and every callable sets
`enforceAppCheck`.

## Testing

How the Firebase side is tested (the full suite list is in the root `README.md`):

- **Security rules:** `@firebase/rules-unit-testing` with `firebase emulators:exec`,
  in CI, covering every invariant in [Security rules](#security-rules) for every
  role — admin, surveyor, removed member, stranger, unauthenticated — and the
  attacker cases: joining with no code, a wrong code or another survey's code;
  adding another UID; escalating with a surveyor code; rejoining after removal
  (including with a leftover `joins` doc); hijacking, overwriting or squatting
  `joinCodes`; re-creating a deleted survey; raising any `expiresAt`. Rules that
  guard against an attack are also checked by mutation (removing the guard must
  fail a test).
- **Rules limits:** the heaviest batches (create; remove a member and issue new
  codes) are checked in the emulator and once in the dev project, because
  production only promises that repeated reads "may be cached".
- **Repositories:** unit tests with the SDK mocked, plus integration tests against
  the emulator under the real rules with an authenticated user.
- **TTL and lifecycle:** the emulator doesn't implement either. Test the
  `expiresAt` rules in the emulator, and check TTL deletion and the lifecycle rule
  in the dev project with short periods.
- **e2e** (Auth, Firestore and Storage emulators behind Toxiproxy): the user
  journeys, plus offline-first scenarios:
  - create a survey offline, then sync (the survey, its codes and its queued
    child writes are all accepted);
  - re-enter a code offline after a first online join;
  - writes queued for a survey that is deleted before they sync are surfaced.
- **Compatibility:** any change to the rules or the data model is tested with the
  previous store release's binary against the new backend, as well as the new
  binary against it.
- **Data migrations:** scripts are idempotent, dry-run by default, and tested
  against fixtures shaped like the old data, then run in the dev project first.
- **Safety:** the e2e runner and the test helpers refuse anything but emulator
  hosts; test data is synthetic only; production changes go through the dev
  project first.

## Error visibility

**Firebase Crashlytics** (free): automatic crash reporting for React Native. Shows stack traces, device info, affected users. Drop-in SDK, minimal code. Tracks both fatal crashes and non-fatal errors. The Crashlytics user ID is the anonymous Firebase UID (`identifyUser`).

**Rule:** crash reports, custom keys and logs carry survey IDs only — never names, postcodes, coordinates or codes (see [Data retention](#data-retention-gdpr)). Codes act as credentials, so they must never appear in any log.

**Firestore console**: shows read/write/delete counts, active connections, and security rule evaluation failures. Good for spotting cost anomalies and access issues.

**Firebase Analytics** (free; **not integrated**): tracks daily/monthly active users, sessions per device, and custom events. No custom code needed for basic metrics — just initialise the SDK. For deeper observability, log custom events like `survey_sync_failed` with the survey ID.

**Google Cloud budget alerts**: set spending thresholds and get notified when costs exceed them. Configure in the Google Cloud console.

## Cost model

| Resource | Pricing | Bat survey estimate |
|---|---|---|
| Firestore reads | $0.06 per 100K | ~500 reads per survey session = negligible |
| Firestore writes | $0.18 per 100K | ~100 writes per survey = negligible |
| Firestore storage | $0.18 per GB/month | <1MB per survey = negligible |
| Firebase Storage | $0.026 per GB/month | ~40MB per survey in images |
| Storage downloads | $0.12 per GB | ~40MB per survey download |
| `onSnapshot` | 1 read per changed doc | Slow update rate (minutes between observations) |

**Free tier covers**: 50K reads, 20K writes, 20K deletes per day + 5GB storage. Development and light production use (dozens of surveys/month) would likely stay within the free tier.

**Cost optimisation:**
- Subcollections scope queries to a single survey — no wasted reads
- Offline persistence serves from cache — reduces server reads
- `onSnapshot` only charges for changed documents — no polling overhead
- Firestore TTL auto-deletes old data — storage doesn't grow unbounded

## Infrastructure as code

### What needs to be set up

1. **Firebase project** — a Google Cloud project with Firebase enabled (container for everything)
2. **Firestore database** — choose a region (e.g. `europe-west2` for London), Native mode
3. **Firebase Auth** — anonymous sign-in (account providers only if the [accounts vision](#vision-accounts-aspirational) is pursued)
4. **Firebase Storage** — a Cloud Storage bucket for images
5. **Security rules** — for both Firestore and Storage
6. **Firestore indexes** — for queries that filter/sort on multiple fields
7. **App Check** — device attestation providers, enforced on Firestore and Storage
8. **TTL policies** — on `expiresAt` for every collection group (see [Data retention](#data-retention-gdpr))
9. **Storage lifecycle rule** — deletes media by age
10. **`config/flags` document** — minimum supported app version, store links and the legacy-codes flag (written with `firebase/admin`)
11. **Join-link hosting** — Firebase Hosting on `join.bapp-app.com` serving `firebase/hosting` (association files with the Apple Team ID and Play signing SHA-256 filled in)
12. **Backups** — Firestore point-in-time recovery, with a retention window that matches the privacy notice

### Firebase CLI + config files (recommended for now)

The simplest IaC approach. Config files are version-controlled in the repo:

```
BAPP/
├── firebase/
│   ├── firebase.json            # project config, emulator settings
│   ├── firestore.rules          # Firestore security rules
│   ├── firestore.indexes.json   # composite indexes
│   ├── storage.rules            # Storage security rules
│   └── .firebaserc              # local only (gitignored), see firebase/README.md
```

Two Firebase projects: a dev project, and production (`bapp-ca44b`). Give each
an alias in a local `.firebaserc` and always deploy with an explicit project,
dev first:
```bash
firebase deploy --only firestore:rules,firestore:indexes,storage --project <dev-project-id>
```

**What the Firebase CLI covers:**
- Security rules (Firestore + Storage) ✅
- Indexes ✅
- Cloud Functions deployment ✅
- Hosting config ✅

**What it does NOT cover:**
- Firebase Auth configuration (sign-in providers, password policies, email templates)
- App Check configuration
- TTL policies
- Storage lifecycle rules

These are configured manually in the Firebase console. Document the manual steps in a runbook for reproducibility.

### Terraform (future option)

For full declarative IaC including Auth config, use the `google` Terraform provider. It manages Firebase projects, Firestore databases, Auth config (`google_identity_platform_config`), Storage buckets, security rules, and Cloud Functions. Move to Terraform if manual steps become a maintenance burden or if more environments are added.

### Local development

Firebase provides a local emulator suite. BAPP's `firebase.json` configures Auth, Firestore and Storage:

```bash
cd firebase
firebase emulators:start
```

This needs a local `firebase/.firebaserc` first; see `firebase/README.md`. No cloud project needed for development. No costs incurred. The Node test suites use the in-memory repositories; the `e2e/` suite runs the app's Firebase repository implementations against these emulators.

## Cost protection

### Budget alerts

Set monthly budgets in the Google Cloud console with notifications at 50%, 90%, 100% thresholds. Alerts are sent via email/SMS. A Cloud Function could act on each threshold (see [If we used Cloud Functions](#if-we-used-cloud-functions)).

### Hard limits

Google Cloud does **not** offer a hard "stop all services at $X" spending cap on the Blaze (pay-as-you-go) plan. Budget alerts are advisory — they notify but don't stop spending.

**The Firebase Spark (free) plan does have hard limits** — requests fail once the free tier is exceeded. Cloud Storage and TTL deletes need Blaze, though, so BAPP runs on Blaze, with budget alerts and quotas as the safety net.

### Quotas

Firestore and Storage have configurable daily quotas in App Engine settings. You can cap daily reads/writes/deletes. Once hit, requests fail until the next day. This acts as a safety net against runaway usage.

### Abuse prevention

**App Check** is the primary defence against rogue usage. It verifies requests come from the genuine app binary using device attestation (Apple DeviceCheck / Google Play Integrity). This blocks scripts, modified clients, and API scraping — the most likely source of unexpected costs.

### Recommended cost protection strategy

1. **App Check** — prevent abuse from outside the app (biggest risk vector)
2. **Budget alerts at $10, $25, $50** — early warning with time to react
3. **Daily quotas** on Firestore reads/writes as a safety net
4. **Blaze with budgets** — Storage and TTL require it; keep a dev project's usage small
5. **Automated lockdown (optional)** — needs a Cloud Function (see [If we used Cloud Functions](#if-we-used-cloud-functions))

For a bat survey app with a small user base, the realistic cost risk is low. Legitimate usage from ecologists doing surveys won't generate meaningful costs. The dangerous scenario is an exposed API being scraped — App Check prevents that.

## Implementation notes

The Firebase repositories (`packages/repository/src/{surveys,locations,surveyors,observations,media}/firebase-*.ts`):
1. No-arg constructors; each call gets the Firestore instance through `getDb()` (`config/firebase-app.ts`).
2. Creates use `setDoc` with IDs generated on the device (so they work offline), and updates use `updateDoc`. Writes are queued without awaiting, and the doc is read back from the cache with `readOwnWrite`.
3. Reads go cache-first (`getDocsCacheFirst`). Every lookup takes the `surveyId`, so there are no collection-group queries.
4. `subscribe*` methods map to `onSnapshot`; `subscribeSurveyContext` merges the survey doc and its three subcollections.
5. `Date` ↔ Firestore `Timestamp` conversion on read/write (`config/firestore-mapping.ts`); `data` bags are stored as native maps.

`FirebaseMediaRepository` implements the `MediaRepository` port:
1. `upload(path, data, options?)` → `uploadBytesResumable`, reporting progress via `options.onProgress` and setting `contentType`. Returns `UploadResult { sourceRef, renderRef, status }`; PDF/HEIC return `renderRef: null`, `status: 'processing'` until the rasterizer writes the render back. The adapter lays out paths under `surveys/{surveyId}/` and sanitizes file names. Pending uploads resume on app start (`resumePendingUploads`).
2. `getDownloadUrl(reference)` → local cache check, then `getDownloadURL` + download to the filesystem cache; returns a locally-available `file://` URI (never a bare remote `https://`).
3. `delete(reference)` → holistic + idempotent: `deleteObject` for the reference and its paired source/render, plus local cache cleanup.
4. `clearCache(surveyId?)` → deletes cached files under the survey's cache dir (or the whole cache when no `surveyId`); does not touch remote storage.
