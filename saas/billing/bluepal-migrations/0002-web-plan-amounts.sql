-- Existing immutable Stars plan versions retain their original price and limits.
-- A standalone web plan has no Stars equivalent; never invent a conversion.
ALTER TABLE billing_plan_versions ALTER COLUMN amount DROP NOT NULL;
ALTER TABLE billing_plan_versions ALTER COLUMN currency DROP NOT NULL;
ALTER TABLE billing_plan_versions ADD COLUMN stars_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE billing_plan_versions ADD CONSTRAINT billing_plan_versions_stars_pair CHECK (
 (stars_enabled AND amount IS NOT NULL AND amount > 0 AND currency IS NOT NULL AND currency='XTR')
 OR (NOT stars_enabled AND amount IS NULL AND currency IS NULL)
);
