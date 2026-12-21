-- Missing-livestock notices a herder sends to subscribers near the search
-- zone. `details` holds what the neighbours see (owner's phone, animals,
-- sighting, zone) and is wiped when the animals are found, the notice is
-- replaced, or after 7 days when the row is deleted.

CREATE TABLE livestock_notices (
  id          TEXT    PRIMARY KEY CHECK (length(id) = 32),   -- random, in the link neighbours open
  token_hash  TEXT    NOT NULL,                              -- sha256 of the owner's secret
  phone_hash  TEXT    NOT NULL,                              -- HMAC of the phone, for the daily limit
  exclude_id  TEXT    NOT NULL DEFAULT '',                   -- the owner's own subscription
  details     TEXT    NOT NULL CHECK (json_valid(details)),
  created_at  INTEGER NOT NULL,                              -- epoch ms
  expires_at  INTEGER NOT NULL,
  closed_at   INTEGER,
  outcome     TEXT    CHECK (outcome IN ('found', 'replaced')),
  done_at     INTEGER                                        -- everyone near was tried; no retry waiting
);
CREATE INDEX livestock_notices_created ON livestock_notices (created_at);
CREATE INDEX livestock_notices_expires ON livestock_notices (expires_at);

-- Who was notified: one push per notice and subscription, a daily limit per
-- subscription, and the list for the "found" message.
CREATE TABLE livestock_notice_sent (
  notice_id       TEXT    NOT NULL REFERENCES livestock_notices (id) ON DELETE CASCADE,
  subscription_id TEXT    NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  sent_at         INTEGER NOT NULL,
  PRIMARY KEY (notice_id, subscription_id)
) WITHOUT ROWID;
CREATE INDEX livestock_notice_sent_subscription ON livestock_notice_sent (subscription_id, sent_at);

CREATE INDEX push_points_area ON push_points (latitude, longitude);
