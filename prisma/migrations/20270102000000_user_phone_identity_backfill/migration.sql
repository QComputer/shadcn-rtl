-- Backfill UserPhoneIdentity (mapped to the existing CustomerPhoneIdentity table)
-- from users who have a phone but no identity yet. Canonicalizes phones to
-- normalizeIranianMobile output (09XXXXXXXXX) and skips conflicts (duplicate
-- phones / users that already have an identity) so they can be reconciled
-- in the merge phase. Idempotent.
WITH normalized AS (
  SELECT u.id AS user_id, u."createdAt",
    CASE
      WHEN d ~ '^09[0-9]{9}$' THEN d
      WHEN d ~ '^9[0-9]{9}$' THEN '0' || d
      WHEN d ~ '^0098[0-9]{10}$' THEN '0' || substr(d, 5)
      WHEN d ~ '^98[0-9]{10}$' THEN '0' || substr(d, 3)
      ELSE NULL
    END AS phone
  FROM (
    SELECT id, "createdAt",
      regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') AS d
    FROM "User"
    WHERE phone IS NOT NULL
  ) u
),
candidates AS (
  SELECT n.user_id, n.phone, n."createdAt"
  FROM normalized n
  WHERE n.phone IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM "CustomerPhoneIdentity" i WHERE i."userId" = n.user_id)
    AND NOT EXISTS (SELECT 1 FROM "CustomerPhoneIdentity" i WHERE i."phone" = n.phone)
),
picked AS (
  SELECT DISTINCT ON (phone) user_id, phone, "createdAt"
  FROM candidates
  ORDER BY phone, "createdAt", user_id
)
INSERT INTO "CustomerPhoneIdentity" ("id", "phone", "userId", "verifiedAt", "createdAt")
SELECT gen_random_uuid()::text, phone, user_id, now(), now()
FROM picked
ON CONFLICT DO NOTHING;
