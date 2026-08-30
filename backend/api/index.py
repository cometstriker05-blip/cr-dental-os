# Vercel Python runtime entrypoint. Vercel looks for a top-level `app`
# ASGI variable in api/index.py by default — this just re-exports the
# real FastAPI app so nothing has to be duplicated.
import sys
from pathlib import Path

# Ensure the backend root (parent of this api/ dir) is importable, so
# `from app.main import app` resolves regardless of Vercel's cwd.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app  # noqa: E402, F401
