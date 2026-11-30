-- "Make an offer" no longer asks for a phone number: the shopper sends the offer from their own
-- WhatsApp, so the team already has the number in that chat (the message carries the offer ref).
-- A signed-in customer's account phone is still saved when there is one.
alter table public.price_offers alter column phone drop not null;
