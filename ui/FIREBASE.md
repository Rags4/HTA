# Firebase foundation for HTA Web

The root .firebaserc selects hta-assistant. The HTA Web registration is for
the Vercel React application. This step initializes only firebase/app.
It does not enable Hosting, Analytics, sign-in, database access or AI billing.

## Configuration

For local Firebase development add VITE_FIREBASE_WEB_API_KEY to ui/.env.local
using the HTA Web configuration in Firebase project settings. Leaving it
empty keeps the existing app operational without loading Firebase. Preview
has this setting in Vercel. Production is unchanged. Public client configuration
is visible in the generated JavaScript. Never place a server key there.

Use pnpm run test:firebase from ui in the full repository. The tests use a
synthetic identifier and initialize the SDK without contacting a live database.
Use pnpm run build to check TypeScript and the browser bundle.

## Active architecture

When both Firebase flags are enabled, Vercel verifies Firebase identities
and uses Firestore for admission and inference reservations. The legacy
access-code pilot retains its separate Redis path. Do not enable it for
Firebase customers. Keep hosted generation disabled until explicitly approved.

## P16.8B sign-in

Enable VITE_HTA_FIREBASE_AUTH=true and HTA_FIREBASE_AUTH_ENABLED=true together
on the same deployment. Supply VITE_FIREBASE_WEB_API_KEY from HTA Web. Keep
VITE_HTA_PRIVATE_API off. The browser flag takes precedence over hybrid pilot
mode. If disabled the original pilot continues to work. Use a full local
Vercel runtime for the same-origin API. Vite preview alone only serves UI.

Firebase console providers are Google and email/password. Add only the exact
trusted deployment host to Firebase Authentication authorized domains before
Google popup testing. Password recovery uses the Firebase-hosted action page.
The app keeps Firebase sessions in tab session storage and partitions locally
saved data by UID. Signing out ends this tab's session, without deleting saved
preferences. Local browser data is not protected against access by a person
with control of the browser profile.

The server verifies Firebase ID tokens using Google's public signing keys.
It checks expiry, issuer, audience, UID and provider. No service account key is
needed. This is offline JWT verification after key retrieval. It does not check
revocation or require verified email. A valid issued token can survive sign-out
until expiration. Hosted generation requires P16.8E settings. Do not turn on billable AI early.

Run npm run test:identity and npm run test:firebase. Test registration,
email login, reset delivery, Google popup, reload, logout and two-account
separation on an authorized preview before production activation.

## P16.8C Firestore

The default hta-assistant database uses Standard Native mode in Mumbai
(asia-south1). The repository policy is ../firestore.rules. The Firebase
console copy was published for this database. The first write creates each
collection. Do not create placeholder customer data.

All paths below are relative to users/{uid}. Only an authenticated owner
using Google or password can access these records through the client SDK.

| Document | Fields and permissions |
| --- | --- |
| Profile at users/{uid} | displayName and updatedAt (serverTimestamp). Owner get, create, update and delete. No user listing. |
| preferences/default | language, textScale and voiceReplies. Owner get and write. |
| savedPlaces/{siteId} | savedAt (serverTimestamp). Owner read, create and delete. |
| itineraries/{planId} | destination, startDate, days, preferences, siteIds, createdAt (immutable serverTimestamp) and travelParty. Owner read and write. |
| conversations/{chatId} | Owner read only. Server writes. |
| conversations/{chatId}/messages/{messageId} | Owner read only. Server writes. |

Use document IDs for plan and site IDs. Convert the UI ISO creation date to
a server timestamp on first write and convert back for the UI on read.
Validate list items and catalogue references in the integration layer.
Client rules bound array lengths but do not validate each element.
All unlisted paths including usage and admin records are denied to clients.
Privileged server SDKs must check identity and ownership independently.
Deleting a parent document does not remove subcollections. Account deletion
needs a separate trusted cleanup operation.

Run from the repository root with Firebase CLI, Java and UI dependencies installed

    firebase emulators:exec --only firestore --project demo-hta-assistant "npm --prefix ui run test:firestore"

The tests target only the local demo project on 127.0.0.1 port 8195.
They load the repository rules and clear the demo database. Test the policy
before publishing future changes. Authentication rollout and client writes
are separate steps. No Redis connection is needed for these tests.

## P16.8D customer profiles and preferences

With Firebase sign-in enabled, a server-verified session opens CustomerProfile.
A Firestore transaction creates only missing records. The display name starts
with the identity provider name or Traveller. Email stays in Firebase Auth.
A new preferences document uses the signed-in UID's local settings or browser
language and defaults. Existing cloud values win on subsequent sign-ins.

Two document listeners keep the profile and preferences current. Changes
write individual fields, with the last committed edit winning for the same
field. Display name edits update the HTA profile only. A conversation-specific
language override lasts until the Assistant page unmounts. Text size scales
the root font. Voice playback still depends on browser support.

The initial transaction requires connectivity. Cached and Saving are not
confirmation of a server write. Keep the tab open until Synced. A failed
sync offers Retry sync. This phase does not synchronize saved places, plans
or conversations. The existing rules are sufficient. Run test:firestore
against the emulator as described above before changing these paths.

## P16.8E usage controls

Enable both Firebase flags together. The server requires HTA_FIREBASE_CLIENT_EMAIL
and HTA_FIREBASE_PRIVATE_KEY for a dedicated hta-assistant service account.
Keep the PEM key in server-only secret storage. Literal backslash-n line
breaks are supported. The service account needs Firestore transactional
read, create and update access. It bypasses client rules. Avoid owner roles.
Never deploy emulator variables. Isolate test deployments from production
credentials and counters. Missing credentials return 503 even for retrieval.

| Server setting | Default | Scope |
| --- | ---: | --- |
| HTA_LOGIN_RPM | 10 | HTA access checks per Vercel source IP per minute, shared fallback elsewhere |
| HTA_CUSTOMER_RPM | 30 | Authenticated query and stream requests combined per UID per minute |
| HTA_CUSTOMER_DAILY_AI | 20 | AI attempts per UID per UTC day |
| HTA_HOSTED_DAILY_REQUESTS | 0 | All Firebase DeepSeek attempts per UTC day |
| HTA_HOSTED_RESERVE_MICRO_USD | 0 | Administrator estimate reserved per attempt |
| HTA_HOSTED_MONTHLY_MICRO_USD | 0 | Global monthly reservation ceiling in UTC |

HTA_HOSTED_ENABLED defaults to false. To enable, configure the server-only
HTA_LLM_API_KEY and all three positive hosted limits, then explicitly enable
the switch. Use whole numbers. One USD equals 1,000,000 micro-USD. A monthly
limit of 100000 and a reservation of 1000 would permit at most 100 attempts
if the other limits allow. This is an example, not an active budget.
Changing limits requires a new deployment. Protect older deployments.
Use a dedicated key and provider billing controls for actual expenditure.

A call with evidence reserves the customer day, global day and monthly
allowance in one transaction before sending. Provider failures, cancellations
after reservation and withheld replies do not refund reservations. A quota
denial does not partially increment the AI counters. Ordinary request limits
still apply. Costs are not reconciled against provider invoices. Limits apply
only to this Firebase path. The model output cap remains 128 tokens.

Counters use fixed usage/{document} IDs with hashed user or IP suffixes
and UTC windows. Old windows are overwritten on the next use. Do not delete
live counters to reset usage. Firestore clients cannot read or write them.
A busy global document can contend. Storage errors fail closed. Protect the
endpoints at the edge as rejected requests can still consume Firestore reads.
The access check is distinct from Firebase's own sign-in endpoints.

With the demo emulator running as described above, run npm run test:quota
from ui. Run separately from test:firestore since the isolation suite clears
the emulator database. Never pass real credentials to these tests.
