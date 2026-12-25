"""Public entry point; the local main:app entry point is unchanged."""
from pathlib import Path

from fastapi.staticfiles import StaticFiles
from main import app

DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if not (DIST / "index.html").is_file():
    raise RuntimeError("The frontend must be built before starting deploy:app")

# The existing API also serves JSON at '/'. On the public deployment,
# use '/' for the dashboard while retaining '/api/readings' and all other APIs.
app.router.routes[:] = [
    route for route in app.router.routes if getattr(route, "path", None) != "/"
]
app.mount("/", StaticFiles(directory=DIST, html=True), name="dashboard")
