-- =============================================================================
-- KontaFlow · 0049 — Growth and Scale monthly pricing
-- =============================================================================
-- XAF has no minor unit, so 300 and 700 are the full monthly prices in FCFA.
-- Existing subscription rows keep the price they were sold at; the catalogue
-- and every new checkout use the new prices.
-- =============================================================================

update public.subscription_plans
   set price_minor = 300,
       updated_at = now()
 where code = 'growth';

update public.subscription_plans
   set price_minor = 700,
       updated_at = now()
 where code = 'scale';
