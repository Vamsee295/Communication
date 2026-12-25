-- Encrypted messages, stage 1. Only adds: no existing row or column changes. Safe to run again.
-- Keep in step with src/lib/infra/postgres/schema.sql.

-- Public keys of people's devices. The private ones never leave the device.
-- device_id deliberately has no foreign key: old messages are checked against these after a device is gone.
CREATE TABLE IF NOT EXISTS public.device_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id UUID NOT NULL,
  signing_key TEXT NOT NULL UNIQUE,
  agreement_key TEXT NOT NULL,
  signature TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_keys_user_idx ON public.device_keys(user_id, created_at DESC);

-- An encrypted message, instead of text in body. Empty until stage 2.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS e2ee_envelope JSONB;
