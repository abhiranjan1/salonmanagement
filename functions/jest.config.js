/**
 * Jest config for Cloud Functions unit tests (Task: "automated tests"). These
 * tests run against pure, extracted logic (slot math, refund math, role
 * checks) with no Firebase emulator or live project required, so `npm test`
 * works in CI and in this sandbox alike. Anything that genuinely needs a
 * running Firestore/Auth/Stripe is out of scope here — that's what
 * `firebase emulators:start` + manual click-testing is for (see README).
 */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  roots: ["<rootDir>/src"],
  testMatch: ["**/__tests__/**/*.test.ts"],
};
