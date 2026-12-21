-- Run once on the selected PostgreSQL database before enabling EPIC_LINK_MODE.
BEGIN;
CREATE TABLE epic_sms_links (
    id SERIAL NOT NULL,
    scope VARCHAR(64) NOT NULL,
    owner INTEGER NOT NULL,
    session_hash VARCHAR(64),
    token_hash VARCHAR(64),
    deadline INTEGER,
    order_hash VARCHAR(64),
    status VARCHAR(16) NOT NULL,
    guard VARCHAR(64),
    payment_key VARCHAR(50),
    provider_id TEXT,
    summary TEXT,
    created VARCHAR(40),
    PRIMARY KEY (id),
    UNIQUE (token_hash),
    UNIQUE (guard),
    UNIQUE (payment_key)
);
CREATE INDEX ix_epic_links_recent ON epic_sms_links (scope, status, created);
COMMIT;
