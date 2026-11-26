"""Integration tests run against a real PostGIS database named *_test.

    $env:TEST_DATABASE_URL = "postgresql+asyncpg://sahayata:sahayata@localhost:5432/sahayata_test"
    pytest

Without TEST_DATABASE_URL, tests marked `db` are skipped and the pure unit tests still run.
"""

import os
import tempfile

TEST_DB = os.environ.get("TEST_DATABASE_URL", "")
if TEST_DB:
    if not TEST_DB.rsplit("/", 1)[-1].endswith("_test"):
        raise RuntimeError("TEST_DATABASE_URL must point at a database whose name ends in _test")
    # Must happen before anything imports app.core.config / app.core.db.
    os.environ["DATABASE_URL"] = TEST_DB
    os.environ["MEDIA_DIR"] = tempfile.mkdtemp(prefix="sahayata-media-")
    os.environ["OLLAMA_MODEL"] = ""
    os.environ["GOOGLE_CLIENT_ID"] = ""
