ALTER TABLE "members"
  ADD COLUMN IF NOT EXISTS "has_fingerprint_enrolled" boolean DEFAULT false NOT NULL;