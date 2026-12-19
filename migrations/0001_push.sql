-- Web Push alert subscriptions: the only user data the server keeps.
-- Per browser: its push endpoint and keys, up to 3 points rounded to ~5 km
-- with a short place name, and the alert types it chose. A record expires
-- 90 days after the browser last renewed it; unsubscribing deletes it and,
-- through ON DELETE CASCADE, everything else stored for it.

CREATE TABLE push_subscriptions (
  id          TEXT    PRIMARY KEY,               -- sha256(endpoint), 32 hex chars
  endpoint    TEXT    NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 1000),
  p256dh      TEXT    NOT NULL CHECK (length(p256dh) <= 200),
  auth        TEXT    NOT NULL CHECK (length(auth) <= 100),
  types       TEXT    NOT NULL CHECK (json_valid(types)),  -- JSON array of alert types
  created_at  INTEGER NOT NULL,                  -- epoch ms
  updated_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_expires ON push_subscriptions (expires_at);

CREATE TABLE push_points (
  subscription_id TEXT    NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  position        INTEGER NOT NULL CHECK (position BETWEEN 0 AND 2),
  latitude        REAL    NOT NULL CHECK (latitude BETWEEN 41 AND 52.5),
  longitude       REAL    NOT NULL CHECK (longitude BETWEEN 87 AND 120.5),
  label           TEXT    NOT NULL DEFAULT '' CHECK (length(label) <= 60),
  PRIMARY KEY (subscription_id, position)
) WITHOUT ROWID;

-- Each alert is sent once per subscription within 36 h ("claimed" rows).
CREATE TABLE push_sent (
  subscription_id TEXT    NOT NULL REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  dedupe_key      TEXT    NOT NULL,
  sent_at         INTEGER NOT NULL,
  PRIMARY KEY (subscription_id, dedupe_key)
) WITHOUT ROWID;
CREATE INDEX push_sent_time ON push_sent (sent_at);

-- At most 4 notifications per subscription in a rolling 24 h window.
CREATE TABLE push_rate (
  subscription_id TEXT    PRIMARY KEY REFERENCES push_subscriptions (id) ON DELETE CASCADE,
  window_start    INTEGER NOT NULL,
  count           INTEGER NOT NULL
) WITHOUT ROWID;
