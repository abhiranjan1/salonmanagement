# Salon Management System

Multi-tenant salon/spa booking platform — iOS, Android, Web, one Firebase backend.

## Structure

```
functions/   Firebase Cloud Functions (TypeScript) — booking, payments, checkout, staff, notifications, loyalty, referrals, reviews, waitlist, super admin
firestore.rules, firestore.indexes.json, storage.rules   Multi-tenant data access rules
web/         React + Vite web app — customer booking site + salon admin dashboard + Super Admin console
mobile/      React Native app (iOS + Android) — customer booking + staff schedule
```

## Stack (per requirements doc)
- Firebase Authentication (email/password + Google on web; email/password scaffolded on mobile — see note below)
- Cloud Firestore (multi-tenant, `tenantId`-scoped Security Rules, enforced with custom-claim roles)
- Cloud Functions (booking/availability engine, checkout/POS, payment webhooks, staff invites, notification dispatch, loyalty + referrals, waitlist, recurring bookings, refunds, super admin)
- Firebase Cloud Messaging (push), Cloud Storage (photos), Firestore → BigQuery export (reporting, future)
- Payments: Stripe (tokenized, called only from Cloud Functions)
- SMS/WhatsApp: Twilio. Email: SendGrid. Both called from the `dispatchNotification` Cloud Function.

## Getting started

```bash
npm install -g firebase-tools
firebase login
firebase use --add            # link to your Firebase project

cd functions && npm install
cd ../web && npm install
cd ../mobile && npm install

# Set the payment/notification provider secrets (one-time, per Firebase project):
firebase functions:secrets:set STRIPE_SECRET_KEY
firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
firebase functions:secrets:set TWILIO_ACCOUNT_SID
firebase functions:secrets:set TWILIO_AUTH_TOKEN
firebase functions:secrets:set TWILIO_FROM_NUMBER
firebase functions:secrets:set TWILIO_WHATSAPP_FROM
firebase functions:secrets:set SENDGRID_API_KEY
firebase functions:secrets:set SENDGRID_FROM_EMAIL

firebase emulators:start      # run Firestore + Functions + Auth emulators locally
```

In another terminal:

```bash
cd web && npm run dev         # web app, talks to the emulator by default in dev
```

### Bootstrapping the first Super Admin

The platform-operator (`superAdmin`) custom claim is intentionally not self-serve — there's no sign-up flow for it in the app. Set the very first one directly with the Admin SDK, once, from a trusted machine with your service account credentials:

```js
// run once with `node`, GOOGLE_APPLICATION_CREDENTIALS pointing at your service account key
const admin = require("firebase-admin");
admin.initializeApp();
admin.auth().getUserByEmail("you@example.com").then((u) =>
  admin.auth().setCustomUserClaims(u.uid, { ...u.customClaims, superAdmin: true })
);
```

After that, the account can sign in and visit `/super-admin` in the web app, and can grant the claim to other accounts from there (`grantSuperAdmin`).

## What's implemented

**Core booking engine**
- Firestore Security Rules enforcing tenant isolation + role-based access via custom claims (§15/16).
- `createAppointment`: the single source of truth for booking, using a Firestore transaction to prevent double-booking (§8).
- `getAvailability`: computes open slots from staff hours, existing appointments, and buffer time.
- `cancelAppointment`: customer or staff cancellation (no refund processing — see Refunds below).
- `createRecurringAppointments`: books a weekly/biweekly/monthly series, occurrence by occurrence, tagged with a shared `seriesId`; a taken future date doesn't fail the whole series.
- Waitlist: `joinWaitlist` when a day is full; `onAppointmentCancelledNotifyWaitlist` pings the first few waiting customers (push) the moment a slot frees up.

**Accounts & roles**
- `createTenant`: self-serve SaaS onboarding — creates a tenant + default branch and grants the caller the `owner` claim (§18.C).
- `inviteStaff` / `removeStaff`: owner/manager invites a staff member by email, setting their per-tenant role claim (§7.6); both write an audit-log entry.
- Web: email/Google sign-up+sign-in, a tenant-signup wizard, a customer profile page. Mobile: email sign-up+sign-in screen.

**Payments & checkout**
- Stripe payment intent creation + webhook handler (card data never touches our servers).
- `checkoutTicket`: itemized ticket (services + retail products), discounts/promo codes, package-session redemption, gift-card payment, automatic active-membership discount, split payment across methods, stock decrement, loyalty points, and an emailed digital receipt — all in one transaction (§7.2/§9).
- `refundPayment`: full **or partial** refund, with a refund reason recorded. See "Partial refunds" below for the details of how a partial refund is handled for each of the two payment shapes.
- Apple Pay / Google Pay are wired into every mobile PaymentSheet (packages, gift cards, appointment pay-now) — Google Pay works immediately in Stripe test mode; Apple Pay needs a real merchant identifier (see the "Customer-facing" section below).

**Multi-branch support**
- Every tenant can have more than one physical location (`tenants/{id}/branches`). Services, staff, products, bookings and checkout are all branch-scoped; a `BranchManagement` admin page does branch CRUD, and branch pickers only appear in the UI once a tenant actually has more than one branch.

**Packages, memberships & gift cards**
- `purchasePackage` / `checkoutTicket`: customers prepay for a bundle of sessions (admin-defined in `PackageManagement`); checkout can redeem one session instead of charging, decremented transactionally.
- `createMembershipCheckout`: recurring membership plans via a Stripe Checkout subscription session; an active membership's discount is applied automatically at checkout. Requires a Stripe recurring Price created in the Stripe Dashboard first (see `MembershipManagement`).
- `purchaseGiftCard` / checkout gift-card payment method: customers buy a gift card (Stripe-paid), and staff can redeem a code as a full or partial payment at checkout, balance decremented transactionally. Admin view in `GiftCardManagement` is read-only — there's no "issue a free/comped card" function yet.

**Admin dashboard (web)**
- Service catalog, staff roster (with per-staff commission %), inventory (including supplier + audited manual stock adjustments — see "Inventory & reviews" below), promotions, packages, memberships, gift cards (read-only) CRUD; a real-time, branch-filterable, cancellable calendar; a revenue/staff-leaderboard/best-sellers/stock-valuation/low-stock reports page with custom date-range + branch filtering and CSV export; a payments list with a refund action; an audit-log viewer; a notification-channel settings page; an in-app notification center; an owner review-response/moderation page; a POS checkout screen supporting promo codes (with a per-customer usage cap), package redemption, gift-card payment, and automatic membership discounts.

**Customer-facing (web + mobile)**
- Service/stylist/slot picker read live from Firestore (no more placeholder text inputs) → booking (single or recurring) → confirmation, with a "join waitlist" option when a day is full and a cancel action on "My Bookings" — on both web and mobile (`mobile/src/screens/BookingScreen.tsx`'s repeat toggle + waitlist button, `MyBookingsScreen.tsx`).
- Loyalty points + a shareable referral code per customer; `redeemReferralCode` + an `onFirstCompletedAppointment` trigger that pays out both sides once the referred customer's first visit completes.
- `addReview`: post-visit rating + review tied to a completed appointment (mobile screen included).
- A "Book again" prompt on every completed visit in My Bookings (web and mobile), closing the loop Section 18 describes ("post-visit review + rebooking prompt") — defaults the stylist picker to whoever did that visit. More generally, `checkoutTicket` now remembers the stylist a customer actually used at each salon (`customers/{uid}.preferredStylistByTenant`), and the booking page/screen defaults to it on a fresh booking too, not just via "Book again".
- `exportMyData`/`requestAccountDeletion`: customer self-service data rights (Section 15) — a "Download my data" button on the profile page that pulls everything tied to that customer across appointments/payments/reviews/packages/memberships/gift cards into a JSON download, and a "Delete my account" button that anonymizes the profile's PII, disables the login, and audit-logs the request to a new platform-level `platformAuditLogs` collection (super-admin-readable only) — kept separate from the tenant-scoped audit log since a data-rights request isn't one salon's action.
- "Buy a package" / "Memberships" / "Gift cards" customer-facing purchase pages, on both web and mobile (`PackagesScreen.tsx`, `MembershipsScreen.tsx`, `GiftCardsScreen.tsx`), linked from the booking page/screen. Mobile packages/gift cards use Stripe's native PaymentSheet (`@stripe/stripe-react-native`) for the embedded PaymentIntent flow that web does with Stripe Elements; membership subscriptions open the same hosted Stripe Checkout Session URL in an in-app browser tab (`expo-web-browser`). **You still need to**: fill in the real Stripe publishable key in `mobile/src/lib/stripeConfig.ts` and set a real Apple Pay merchant identifier in `app.json` (replacing `merchant.com.yourcompany.salonbooking`) if you want the Apple Pay button to appear — it's already wired into every PaymentSheet, it just needs that id. Google Pay needs no setup beyond flipping `googlePay.testEnv` to `false` in each screen once you're on live Stripe keys (it's `true` right now, which is correct for Stripe test mode).
- Mobile now also has its own "My Bookings" (`MyBookingsScreen.tsx`): pay-now via PaymentSheet (`createPaymentIntent`), cancel, and a link into the existing review screen — mobile had no appointment-payment UI at all before this, not just packages/memberships/gift cards.
- Profile: phone number (for SMS/WhatsApp reminders) and marketing/photo-use consent toggles, written straight to the customer's own document.

**Staff mobile app**
- Today's schedule with Start/Finish actions on each appointment, a per-visit notes field, a clock-in/out control, and a same-day earnings estimate based on the staff member's commission rate.

**Notifications**
- Scheduled 24h/2h appointment reminders, sent via whichever channel the tenant has configured (push/SMS/WhatsApp/email — `NotificationSettings.tsx`, defaults to push).
- `dispatchNotification`: a single Firestore-triggered dispatcher that sends SMS/WhatsApp via Twilio and email via SendGrid for any `notifications` doc written by another function, for either a customer (`userId` → `customers/{uid}`) or a staff/owner recipient (`directEmail`/`directPhone`, no customer doc needed).
- `onAppointmentConfirmed`: fires a confirmation email the moment a booking's payment succeeds.
- An in-app notification center (`NotificationsPage.tsx` on web, `NotificationsScreen.tsx` on mobile) reading the same `notifications` collection, so every channel's history is also visible in-app, not just pushed out.
- `onProductStockLow`: emails the tenant owner automatically the moment a product's stock crosses its low-stock threshold, rather than relying on someone checking the Reports page.

**Inventory & reviews**
- `adjustStock`: owner/manager-only callable for manual stock corrections (damage, returns, stock-takes) — requires a reason, is audit-logged, and is what the Inventory page's "Adjust" button now calls instead of writing `stockLevel` directly.
- Products now carry an optional `supplier` field (editable from the Inventory page's add-product form, shown in the table).
- Promo codes support an optional per-customer usage cap (`perCustomerLimit` on the promotion doc), enforced in `checkoutTicket` by counting that customer's prior uses of the code.
- `respondToReview`/`flagReview`: owner/manager can post a public reply to a review or flag one for platform moderation (never silently deletes it) — both audit-logged, surfaced on the new `/admin/:tenantId/reviews` page.

**Super Admin console**
- A separate `superAdmin` custom claim (not tied to any tenant). `/super-admin` in the web app: lists every tenant, suspend/activate (`setTenantStatus`, enforced server-side in `createAppointment`/`checkoutTicket` — a suspended tenant can't take new bookings or money), a manual trial/paid plan flag (`setTenantPlan`) alongside the real, Stripe-driven `billingStatus` column described below, and granting the claim to other accounts. See "Bootstrapping the first Super Admin" above for how the very first one is set.

**Platform (SaaS) subscription billing**
- `/admin/:tenantId/billing` (`BillingPage.tsx`): the salon owner picks a plan (`functions/src/billing/platformPlans.ts`) and `createPlatformSubscriptionCheckout` creates a real Stripe Checkout subscription session, same mechanism as the customer-facing membership checkout but keyed by `metadata.purpose: "platform_subscription"` so the one shared `stripeWebhook` can route both. `functions/src/billing/webhookEvents.ts` updates the tenant's `plan`/`planKey`/`billingStatus`/`stripeSubscriptionId` from real Stripe events. By design this never auto-suspends a tenant on a billing lapse — `billingStatus: "past_due"`/`"canceled"` is surfaced to the Super Admin console for a human to act on, so a flaky webhook can't lock out a paying customer.
- **You still need to**: create real recurring Stripe Prices for each plan and paste their ids into `platformPlans.ts` (placeholders throw a clear `failed-precondition` error until you do).

**Google/Apple Sign-In on mobile**
- `LoginScreen.tsx` now has working Google Sign-In (`@react-native-google-signin/google-signin`) and Apple Sign-In (`@invertase/react-native-apple-authentication`, iOS-only button) alongside email/password, all funneling into the same Firestore customer-doc upsert. The JS/TS side compiles clean; what's left is native project setup only this sandbox can't do: dropping in your real `GoogleService-Info.plist`/`google-services.json`, your Firebase web OAuth client id in `LoginScreen.tsx`, and — for Apple — enabling "Sign in with Apple" in your paid Apple Developer account.

**Partial refunds**
- `refundPayment` now accepts an `amount` and supports true partial refunds (Stripe-backed and bookkeeping-only tickets both), tracked cumulatively on the ticket as `refundedAmount`, with loyalty points clawed back proportionally. Stock/package-session/gift-card-balance restoration still only happens on a full refund — there's no sane per-dollar rule for "which unit of stock un-sells" on a partial one (see the function's own comment).

**Marketing campaigns**
- `/admin/:tenantId/marketing` (`MarketingCampaigns.tsx`) + `sendMarketingCampaign`: pick a channel (push/SMS/WhatsApp/email) and an audience segment, send, and see a log of past campaigns. Hard-gated on each customer's `consent.marketingOptIn` flag — no override, by design.

**BigQuery export (reporting at scale)**
- Config for the official `firebase/firestore-bigquery-export` extension, one instance per collection (`extensions/firestore-bigquery-export-payments.env`, `-appointments.env`), plus `bigquery/sample_queries.sql` (monthly revenue by tenant, all-time staff leaderboard, no-show/cancellation rate, customer lifetime value). This is infrastructure you install and run yourself (`firebase ext:install firebase/firestore-bigquery-export ...` — see the comments in each `.env` file); it can't be provisioned inside this sandbox, and `ReportsDashboard.tsx` still queries Firestore directly today (fine through at least thousands of tickets) — pointing the dashboard at BigQuery instead is a follow-up, not something these files do by themselves.

## Automated tests + CI
- `functions/src/__tests__/*.test.ts` (Jest + ts-jest, `cd functions && npm test`): unit tests for the logic that's pure enough to test without a live Firebase project — booking slot math (`availability.ts`'s `computeOpenSlotMinutes`), refund math (`refundPayment.ts`'s `computeRefundPlan`, including the multi-partial-refund accumulation case and the loyalty-points clawback), role/permission checks (`lib/roles.ts`), and the platform-billing plan config. 23 tests, all passing. The refund and availability modules were each split into a pure "compute the plan/slots" function plus a thin Firestore/Stripe-calling wrapper specifically so this logic could be tested in isolation.
- `.github/workflows/ci.yml`: on every push/PR, typechecks + builds `functions` and `web` and runs the Jest suite, and typechecks `mobile`. It deliberately does **not** attempt to spin up the Firebase emulator or validate Firestore rules against a live project — see the note in the workflow file for why, and the point below about what's not verified here.

**Audit logging**
- Cloud-Function-mediated actions (staff invite/remove, refunds, marketing sends, etc.) call `writeAuditLog` directly. Direct client writes to `services`/`products`/`promotions` — editable straight from the admin dashboard per firestore.rules' `isOwnerOrManager` check, with no callable in the loop — are now also logged, via `functions/src/audit/auditDirectWrites.ts`'s `onDocumentWrittenWithAuthContext` triggers, which pick the acting uid straight off Firestore's own auth context rather than needing a client to report it.

## What's still a stub or not yet built
- Test coverage is unit-level only (pure logic, no emulator) — nothing here exercises Firestore Security Rules, Stripe webhooks, or a real callable end-to-end.
- Live runtime verification: this environment can't download the Firebase emulator binaries (sandboxed network), so everything above has been verified by `tsc --noEmit` (functions, web, and mobile) + `vite build` + the Jest suite passing cleanly, not by clicking through a running app. Run `firebase emulators:start` yourself to click-test end to end.
