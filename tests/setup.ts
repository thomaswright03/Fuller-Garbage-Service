/**
 * Every test run uses its own throwaway database and made-up keys. The tests refuse to start against
 * anything that isn't on this machine, so they can never touch the live data.
 */
const url = process.env.TEST_DATABASE_URL || "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("Set TEST_DATABASE_URL to a throwaway local Postgres database (for example postgres://postgres:postgres@localhost:5432/crm_test).");
process.env.DATABASE_URL = url;
for (const k of ["POSTGRES_URL", "STORAGE_DATABASE_URL", "STORAGE_POSTGRES_URL", "STORAGE_URL"]) delete process.env[k];
process.env.AUTH_SECRET = "test-secret-not-real";
process.env.APP_TIMEZONE = "America/Phoenix";
process.env.STRIPE_SECRET_KEY = "sk_test_not_real";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_not_real";
process.env.RESEND_API_KEY = "re_not_real";
process.env.TWILIO_ACCOUNT_SID = "ACnotreal";
process.env.TWILIO_AUTH_TOKEN = "not-real";
process.env.TWILIO_FROM_NUMBER = "+15005550006";
process.env.PIN = "4321";
