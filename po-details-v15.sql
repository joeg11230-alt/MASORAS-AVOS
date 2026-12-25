-- Add optional PO fields without changing existing operational rows or RLS policies.
alter table public.vendors add column if not exists payment_terms text;
alter table public.vendor_order_queue
  add column if not exists po_payment_terms text,
  add column if not exists po_item_description text,
  add column if not exists po_item_number text,
  add column if not exists po_upc text,
  add column if not exists po_tax numeric(12,2) check (po_tax >= 0),
  add column if not exists po_shipping numeric(12,2) check (po_shipping >= 0),
  add column if not exists po_discount numeric(12,2) check (po_discount >= 0);
