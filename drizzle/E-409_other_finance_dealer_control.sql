-- E-409 — Other/Self Finance: the Sales Head controls everything per dealer (16 Dec 2026, Kartik review items 4-6).
--
-- other_finance_dealer_configs (all NULL = the default):
--   required_checks   jsonb   — array of aadhaar | pan | bank | rc | credit_report; NULL = every check
--   recharge_amount   numeric — the one amount the dealer pays per wallet recharge; NULL = Settings default
--   wa_notifications  jsonb   — { <event>: true | false }, which WhatsApp messages the dealer gets
--   wa_templates      jsonb   — { <event or reminder kind>: 'dedicated' | 'general' }, which template is used
-- other_finance_plans:
--   required_checks   jsonb   — the checks frozen on the file at KYC Submit, so a later
--                               change to the dealer never alters a file already submitted
--
-- Strictly additive, idempotent.

DO $do$ BEGIN
  ALTER TABLE "other_finance_dealer_configs" ADD COLUMN IF NOT EXISTS "required_checks" jsonb;
  ALTER TABLE "other_finance_dealer_configs" ADD COLUMN IF NOT EXISTS "recharge_amount" numeric(14,2);
  ALTER TABLE "other_finance_dealer_configs" ADD COLUMN IF NOT EXISTS "wa_notifications" jsonb;
  ALTER TABLE "other_finance_dealer_configs" ADD COLUMN IF NOT EXISTS "wa_templates" jsonb;
EXCEPTION WHEN undefined_table THEN RAISE NOTICE 'skip: other_finance_dealer_configs absent';
END; $do$;

DO $do$ BEGIN
  ALTER TABLE "other_finance_plans" ADD COLUMN IF NOT EXISTS "required_checks" jsonb;
EXCEPTION WHEN undefined_table THEN RAISE NOTICE 'skip: other_finance_plans absent';
END; $do$;

-- Files already submitted were submitted with every check: stamp that, so a change
-- to the dealer cannot alter them. Evidence = a check ran, money was taken, or the
-- file got past the checks. Only NULL rows are touched, so a re-run changes nothing
-- that Submit has already frozen.
DO $do$ BEGIN
  UPDATE "other_finance_plans" p
     SET "required_checks" = '["aadhaar","pan","bank","rc","credit_report"]'::jsonb
   WHERE p."required_checks" IS NULL
     AND ( p."status" IN ('report_pending','needs_decision','document_requested','approved','rejected','active','closed')
        OR p."full_file_charge_ledger_id" IS NOT NULL
        OR p."processing_charge_ledger_id" IS NOT NULL
        OR COALESCE(p."verification_charges", '{}'::jsonb) <> '{}'::jsonb
        OR EXISTS (SELECT 1 FROM "kyc_verifications" k
                    WHERE k."lead_id" = p."lead_id" AND k."verification_type" IN ('aadhaar','pan','bank','rc')) );
EXCEPTION WHEN undefined_table OR undefined_column THEN RAISE NOTICE 'skip: submitted-file stamp (tables absent)';
END; $do$;
