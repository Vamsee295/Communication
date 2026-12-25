-- Encrypted messages, stages 3 to 6. Only adds: no existing row or column changes. Safe to run again.
-- Needs scripts/e2ee-stage-1.sql first. Keep in step with src/lib/infra/postgres/schema.sql.

-- "This key is mine too", signed by another key of the same person.
ALTER TABLE public.device_keys ADD COLUMN IF NOT EXISTS endorsed_by UUID REFERENCES public.device_keys(id) ON DELETE SET NULL;
ALTER TABLE public.device_keys ADD COLUMN IF NOT EXISTS endorsement TEXT;

-- Who has written encrypted messages in a chat, without reading them all.
CREATE INDEX IF NOT EXISTS messages_encrypted_idx ON public.messages(conversation_id, sender_id) WHERE e2ee_envelope IS NOT NULL;
