-- One payment reference (UTR) can back only one payment in a shop. A reused UTR is the
-- common sign of a copied or edited screenshot. A rejected claim frees its UTR again.
create unique index if not exists payments_utr_key on payments (shop_id, utr) where utr <> '' and state <> 'rejected';
