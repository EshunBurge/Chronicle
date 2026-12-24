import logging
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .routers import auth, collections, discover, experiences, insights, media, profile, writing

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # request URLs can carry search terms and API keys

settings = get_settings()
app = FastAPI(title="Chronicle", docs_url=None if settings.production else "/api/docs",
              redoc_url=None, openapi_url=None if settings.production else "/api/openapi.json")

SAFE = {"GET", "HEAD", "OPTIONS"}
CSP = ("default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; "
       "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")


@app.middleware("http")
async def protect(request: Request, call_next):
    api = request.url.path.startswith("/api/")
    if api and request.method not in SAFE:
        # A custom header cannot be sent cross-site without a CORS preflight, which we refuse.
        origin = request.headers.get("origin")
        same = origin and origin.split("://", 1)[-1] == request.headers.get("host")
        if request.headers.get("x-chronicle") != "1" or (origin and not same and origin not in settings.origins):
            return JSONResponse({"detail": "Request blocked."}, status_code=403)
        length = request.headers.get("content-length", "0")
        if not length.isdigit() or int(length) > 4 * 1024 * 1024:
            return JSONResponse({"detail": "That is too large."}, status_code=413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    if api:
        response.headers.setdefault("Cache-Control", "no-store")
    if not request.url.path.startswith("/api/docs"):
        response.headers["Content-Security-Policy"] = CSP
    if settings.production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


app.add_middleware(CORSMiddleware, allow_origins=settings.origins, allow_credentials=True,
                   allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
                   allow_headers=["Content-Type", "X-Chronicle"])

for router in (auth.router, media.router, experiences.router, writing.reflections, writing.journal,
               collections.router, discover.router, insights.statistics, insights.calendar,
               insights.search, profile.router):
    app.include_router(router, prefix="/api")


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"ok": True}


@app.get("/api/config")
def public_config():
    """What the sign-in and privacy pages need to know before anyone signs in."""
    current = get_settings()
    return {"email_enabled": current.email_enabled or not current.production,
            "signup_code_required": bool(current.signup_code),
            "contact_email": current.contact_email}


@app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def frontend(path: str):
    """In production the built web app is served from the same origin as the API."""
    root = Path(settings.static_dir).resolve()
    if path.startswith("api/"):
        raise HTTPException(404, "Not found.")
    file = (root / path).resolve()
    if file.is_file() and file.is_relative_to(root):
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return FileResponse(file, headers={"Cache-Control": cache})
    index = root / "index.html"
    if not index.is_file():
        raise HTTPException(404, "The web app has not been built. Run npm run build in frontend/.")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
