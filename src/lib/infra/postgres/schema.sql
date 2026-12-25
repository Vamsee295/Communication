-- ==============================================================================
-- Ghostline Neon PostgreSQL Target Schema
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. ENUMS
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.friendship_status AS ENUM ('pending', 'accepted', 'blocked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.conversation_kind AS ENUM ('direct', 'group');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.group_member_role AS ENUM ('owner', 'admin', 'member');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.call_type AS ENUM ('voice', 'video');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.call_status AS ENUM ('ringing', 'accepted', 'declined', 'missed', 'ended', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. PROFILES (Primary User Anchor Table)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  username TEXT UNIQUE,
  display_name TEXT,
  avatar_url TEXT,
  bio TEXT,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT username_format CHECK (
    username IS NULL OR (char_length(username) BETWEEN 3 AND 30 AND username ~ '^[a-z0-9_]+$')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS profiles_lower_username_idx ON public.profiles (LOWER(username));

-- 4. USER ROLES
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

-- 5. DEVICES
CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_key TEXT NOT NULL,
  device_name TEXT,
  platform TEXT NOT NULL DEFAULT 'web',
  user_agent TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_key)
);

-- 6. FRIENDSHIPS
CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.friendship_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  CHECK (requester_id <> addressee_id),
  UNIQUE (requester_id, addressee_id)
);
CREATE INDEX IF NOT EXISTS friendships_requester_idx ON public.friendships(requester_id);
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON public.friendships(addressee_id);

-- 7. CONVERSATIONS
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind public.conversation_kind NOT NULL DEFAULT 'direct',
  title TEXT CHECK (title IS NULL OR (char_length(trim(title)) BETWEEN 1 AND 100)),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS disappearing_messages_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vanish_session_active_until TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS conversations_last_msg_idx ON public.conversations(last_message_at DESC);

-- 8. CONVERSATION MEMBERS
CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.group_member_role NOT NULL DEFAULT 'member',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT '1970-01-01 00:00:00+00',
  muted BOOLEAN NOT NULL DEFAULT false,
  pinned BOOLEAN NOT NULL DEFAULT false,
  archived BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS conversation_members_user_idx ON public.conversation_members(user_id);

-- 9. MESSAGES
-- Note: sender_id uses ON DELETE RESTRICT to protect communication history against accidental deletion
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  body TEXT NOT NULL CHECK (char_length(body) <= 4000),
  client_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  forwarded_from_id UUID REFERENCES public.messages(id) ON DELETE SET NULL
);
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_vanish BOOLEAN NOT NULL DEFAULT false;

-- Core keyset pagination & retrieval index
CREATE INDEX IF NOT EXISTS messages_conv_created_idx ON public.messages(conversation_id, created_at DESC, id DESC);

-- Client message deduplication index (idempotency)
CREATE UNIQUE INDEX IF NOT EXISTS messages_client_dedupe_idx ON public.messages(conversation_id, sender_id, client_id)
  WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS messages_sender_idx ON public.messages(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_reply_to_idx ON public.messages(reply_to_id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_forwarded_from_idx ON public.messages(forwarded_from_id) WHERE forwarded_from_id IS NOT NULL;

-- 9a. Files in chats. The bytes are in file_data, or in Cloudflare R2 when its keys are set.
CREATE TABLE IF NOT EXISTS public.attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  file_data BYTEA,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploaded', 'attached', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_conversation_idx ON public.attachments(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS attachments_message_idx ON public.attachments(message_id) WHERE message_id IS NOT NULL;

-- Browser-specific Web Push capabilities; VAPID private material is never stored here.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES public.devices(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked'));
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_device ON public.push_subscriptions(user_id, device_id, status);

-- 10. MESSAGE RECEIPTS
CREATE TABLE IF NOT EXISTS public.message_receipts (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS message_receipts_user_idx ON public.message_receipts(user_id);
CREATE INDEX IF NOT EXISTS message_receipts_msg_idx ON public.message_receipts(message_id);

-- 11. MESSAGE HIDDEN (Hide for me)
CREATE TABLE IF NOT EXISTS public.message_hidden (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS message_hidden_user_idx ON public.message_hidden(user_id);

-- 12. MESSAGE REACTIONS
CREATE TABLE IF NOT EXISTS public.message_reactions (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS message_reactions_msg_idx ON public.message_reactions(message_id);

-- 13. MESSAGE EDITS (Audit history)
CREATE TABLE IF NOT EXISTS public.message_edits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  previous_body TEXT NOT NULL,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_edits_msg_idx ON public.message_edits(message_id);

-- 14. PINNED MESSAGES
-- Note: pinned_by uses ON DELETE SET NULL so pin remains in conversation if pinner is removed
CREATE TABLE IF NOT EXISTS public.pinned_messages (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  pinned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, message_id)
);
CREATE INDEX IF NOT EXISTS pinned_messages_conv_idx ON public.pinned_messages(conversation_id);

-- 15. STARRED MESSAGES
CREATE TABLE IF NOT EXISTS public.starred_messages (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  starred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS starred_messages_user_idx ON public.starred_messages(user_id, starred_at DESC);

-- 16. CALLS
-- Note: caller_id and callee_id use ON DELETE RESTRICT to preserve call history for participants
CREATE TABLE IF NOT EXISTS public.calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  caller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  callee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  call_type public.call_type NOT NULL DEFAULT 'voice',
  status public.call_status NOT NULL DEFAULT 'ringing',
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calls_caller_idx ON public.calls(caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS calls_callee_idx ON public.calls(callee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS calls_conv_idx ON public.calls(conversation_id, created_at DESC);

-- 16a. GROUP RULES, INVITE LINKS AND HISTORY
CREATE TABLE IF NOT EXISTS public.group_permissions (
  conversation_id UUID PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE,
  send_messages BOOLEAN NOT NULL DEFAULT true,
  send_media BOOLEAN NOT NULL DEFAULT true,
  send_files BOOLEAN NOT NULL DEFAULT true,
  send_voice BOOLEAN NOT NULL DEFAULT true,
  send_links BOOLEAN NOT NULL DEFAULT true,
  create_polls BOOLEAN NOT NULL DEFAULT true,
  add_members BOOLEAN NOT NULL DEFAULT false,
  pin_messages BOOLEAN NOT NULL DEFAULT false,
  change_group_info BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.member_restrictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  restricted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  send_messages BOOLEAN NOT NULL DEFAULT true,
  send_media BOOLEAN NOT NULL DEFAULT true,
  send_files BOOLEAN NOT NULL DEFAULT true,
  send_voice BOOLEAN NOT NULL DEFAULT true,
  send_links BOOLEAN NOT NULL DEFAULT true,
  create_polls BOOLEAN NOT NULL DEFAULT true,
  add_members BOOLEAN NOT NULL DEFAULT true,
  pin_messages BOOLEAN NOT NULL DEFAULT true,
  change_group_info BOOLEAN NOT NULL DEFAULT true,
  restricted_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS member_restrictions_conv_user_idx ON public.member_restrictions(conversation_id, user_id);

CREATE TABLE IF NOT EXISTS public.group_invite_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  expires_at TIMESTAMPTZ NULL,
  max_uses INT NULL,
  use_count INT NOT NULL DEFAULT 0,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS group_invite_links_conv_idx ON public.group_invite_links(conversation_id);
CREATE INDEX IF NOT EXISTS group_invite_links_token_idx ON public.group_invite_links(token);

CREATE TABLE IF NOT EXISTS public.group_admin_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS group_admin_actions_conv_idx ON public.group_admin_actions(conversation_id, created_at DESC);

-- 16b. ENCRYPTED MESSAGES (see docs/e2ee-plan.md)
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

-- "This key is mine too", signed by another key of the same person.
ALTER TABLE public.device_keys ADD COLUMN IF NOT EXISTS endorsed_by UUID REFERENCES public.device_keys(id) ON DELETE SET NULL;
ALTER TABLE public.device_keys ADD COLUMN IF NOT EXISTS endorsement TEXT;
-- Who has written encrypted messages in a chat, without reading them all.
CREATE INDEX IF NOT EXISTS messages_encrypted_idx ON public.messages(conversation_id, sender_id) WHERE e2ee_envelope IS NOT NULL;

-- 16c. WHAT PEOPLE CHOOSE IN SETTINGS (src/lib/preferences.ts)
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme TEXT CHECK (theme IN ('light', 'dark', 'system')),
  accent TEXT NOT NULL DEFAULT 'green' CHECK (accent IN ('green', 'blue', 'purple', 'rose')),
  text_size TEXT NOT NULL DEFAULT 'medium' CHECK (text_size IN ('small', 'medium', 'large')),
  compact BOOLEAN NOT NULL DEFAULT false,
  reduce_motion BOOLEAN NOT NULL DEFAULT false,
  high_contrast BOOLEAN NOT NULL DEFAULT false,
  list_previews BOOLEAN NOT NULL DEFAULT true,
  online_visibility TEXT NOT NULL DEFAULT 'friends' CHECK (online_visibility IN ('everyone', 'friends', 'nobody')),
  last_seen_visibility TEXT NOT NULL DEFAULT 'friends' CHECK (last_seen_visibility IN ('everyone', 'friends', 'nobody')),
  read_receipts BOOLEAN NOT NULL DEFAULT true,
  typing_indicator BOOLEAN NOT NULL DEFAULT true,
  searchable BOOLEAN NOT NULL DEFAULT true,
  requests_from TEXT NOT NULL DEFAULT 'everyone' CHECK (requests_from IN ('everyone', 'friends_of_friends', 'nobody')),
  messages_from TEXT NOT NULL DEFAULT 'everyone' CHECK (messages_from IN ('everyone', 'friends')),
  calls_from TEXT NOT NULL DEFAULT 'friends' CHECK (calls_from IN ('everyone', 'friends', 'nobody')),
  notify_messages BOOLEAN NOT NULL DEFAULT true,
  notify_groups BOOLEAN NOT NULL DEFAULT true,
  notify_requests BOOLEAN NOT NULL DEFAULT true,
  notify_reactions BOOLEAN NOT NULL DEFAULT false,
  notify_preview TEXT NOT NULL DEFAULT 'sender' CHECK (notify_preview IN ('full', 'sender', 'none')),
  notify_sound BOOLEAN NOT NULL DEFAULT true,
  quiet_hours BOOLEAN NOT NULL DEFAULT false,
  quiet_from INTEGER NOT NULL DEFAULT 1320 CHECK (quiet_from BETWEEN 0 AND 1439),
  quiet_to INTEGER NOT NULL DEFAULT 420 CHECK (quiet_to BETWEEN 0 AND 1439),
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  call_sound BOOLEAN NOT NULL DEFAULT true,
  enter_sends BOOLEAN NOT NULL DEFAULT true,
  link_previews BOOLEAN NOT NULL DEFAULT true,
  unread_first BOOLEAN NOT NULL DEFAULT false,
  auto_media TEXT NOT NULL DEFAULT 'all' CHECK (auto_media IN ('all', 'photos', 'none')),
  original_photos BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 17. DATABASE TRIGGERS & FUNCTIONS
-- ==============================================================================

-- Generic updated_at bump
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS calls_set_updated_at ON public.calls;
CREATE TRIGGER calls_set_updated_at
BEFORE UPDATE ON public.calls
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Message edit audit logger
CREATE OR REPLACE FUNCTION public.record_message_edit()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.body IS DISTINCT FROM OLD.body AND OLD.deleted_at IS NULL THEN
    INSERT INTO public.message_edits (message_id, previous_body, edited_at)
    VALUES (OLD.id, OLD.body, now());
    NEW.edited_at = now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS record_message_edit_trg ON public.messages;
CREATE TRIGGER record_message_edit_trg
BEFORE UPDATE OF body ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.record_message_edit();

-- Enforce maximum 3 pins per conversation
CREATE OR REPLACE FUNCTION public.enforce_pin_limit()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT COUNT(*) FROM public.pinned_messages WHERE conversation_id = NEW.conversation_id) >= 3 THEN
    RAISE EXCEPTION 'Pin limit reached (3 per conversation)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_pin_limit_trg ON public.pinned_messages;
CREATE TRIGGER enforce_pin_limit_trg
BEFORE INSERT ON public.pinned_messages
FOR EACH ROW EXECUTE FUNCTION public.enforce_pin_limit();

-- Atomically update conversation last_message_at and create receipts for recipients
CREATE OR REPLACE FUNCTION public.handle_new_message()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.conversations
     SET last_message_at = NEW.created_at
   WHERE id = NEW.conversation_id;

  INSERT INTO public.message_receipts (message_id, user_id)
  SELECT NEW.id, cm.user_id
    FROM public.conversation_members cm
   WHERE cm.conversation_id = NEW.conversation_id
     AND cm.user_id <> NEW.sender_id
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_message_created ON public.messages;
CREATE TRIGGER on_message_created
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.handle_new_message();
