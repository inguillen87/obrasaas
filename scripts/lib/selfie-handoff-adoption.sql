-- Transient encrypted camera transfers. Application timeouts never extend the five-minute lifetime.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
CREATE TABLE public."SelfieHandoff" (
  id uuid PRIMARY KEY,
  owner_user text NOT NULL,
  owner_org text NOT NULL,
  project_id text NOT NULL REFERENCES public."Project"(id) ON DELETE CASCADE,
  worker_id text NOT NULL REFERENCES public."Worker"(id) ON DELETE CASCADE,
  scope char(64) NOT NULL,
  desktop_hash bytea NOT NULL CHECK (octet_length(desktop_hash) = 32),
  mobile_hash bytea NOT NULL CHECK (octet_length(mobile_hash) = 32),
  desktop_session bytea NOT NULL CHECK (octet_length(desktop_session) = 32),
  mobile_session bytea CHECK (octet_length(mobile_session) = 32),
  iv bytea CHECK (octet_length(iv) = 12),
  ciphertext bytea CHECK (octet_length(ciphertext) BETWEEN 17 AND 1048592),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT statement_timestamp() + interval '5 minutes',
  UNIQUE (owner_org, owner_user),
  CHECK (desktop_hash <> mobile_hash),
  CHECK ((iv IS NULL) = (ciphertext IS NULL)),
  CHECK (ciphertext IS NULL OR mobile_session IS NOT NULL),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes')
);
CREATE INDEX selfie_handoff_expiry ON public."SelfieHandoff"(expires_at);
REVOKE ALL ON public."SelfieHandoff" FROM PUBLIC;
