"""Isolated AlSaleem analytics namespace using the existing Visitor Dashboard."""
import hashlib
import re
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from flask import Response, request
from visitor_dashboard.core import Tracker

SITE_HOST = "alsaleem-software.pages.dev"
PREFIX = "/alsaleem-visits"
COLLECT = "/alsaleem-analytics"
PAGES = {"/", "/links/", "/gold/", "/exchange/", "/clinic/", "/cashier/"}


def init_alsaleem_analytics(app, existing_visits, db_path, password):
    # Separate database and cookie signatures, even if the owner uses the same password.
    tracker = Tracker(password=password, db_path=Path(db_path), prefix=PREFIX,
                      lang="ar", tz="Asia/Baghdad", title="زوار السليم | AlSaleem",
                      keep_days=180, geo_online=False, notify="off")
    tracker.secret = hashlib.sha256(b"alsaleem:" + tracker.secret).digest()

    def req_for_site():
        rq = existing_visits.req()
        headers = dict(rq.headers)
        # The Pages Function copies only the platform-derived client IP, not the
        # client's own X-Forwarded-For. Direct requests fall back to the normal IP.
        forwarded = headers.get("x-alsaleem-client-ip", "")
        if headers.get("x-alsaleem-proxy") == "1" and re.fullmatch(r"[0-9A-Fa-f:.]{3,45}", forwarded):
            headers["cf-connecting-ip"] = forwarded
        headers["host"] = SITE_HOST
        return replace(rq, headers=headers, host=SITE_HOST)

    @app.get(COLLECT)
    def alsaleem_collect():
        if request.headers.get("DNT") == "1" or request.headers.get("Sec-GPC") == "1":
            return Response(status=204, headers={"Cache-Control": "no-store"})
        raw = request.args.get("page", "/")
        raw = raw if raw == "/" else raw.rstrip("/") + "/"
        if raw not in PAGES:
            return Response(status=400, headers={"Cache-Control": "no-store"})
        rq = req_for_site()
        headers = dict(rq.headers)
        ref = request.args.get("origin", "")[:500]
        try:
            parts = urlsplit(ref)
            # Referrer classification needs a host/path, not private query parameters.
            ref = urlunsplit((parts.scheme, parts.netloc, parts.path, "", "")) if parts.scheme in ("https", "http") else ""
        except ValueError:
            ref = ""
        headers["referer"] = ref
        query = {k: str(v)[:120] for k, v in request.args.items() if k in ("utm_source", "utm_medium", "utm_campaign", "ref")}
        rq = replace(rq, path=raw, headers=headers, query=query)
        if not tracker.wants(rq, 200, "text/html"):
            return Response(status=204, headers={"Cache-Control": "no-store"})
        page, cookies = tracker.track(rq, b"<html><body></body></html>")
        response = Response(page, content_type="text/html; charset=utf-8", headers={"Cache-Control": "no-store"})
        existing_visits.cookies(response, cookies)
        return response

    @app.route(PREFIX, defaults={"sub": ""}, methods=["GET", "POST"])
    @app.route(PREFIX + "/", defaults={"sub": ""}, methods=["GET", "POST"])
    @app.route(PREFIX + "/<path:sub>", methods=["GET", "POST"])
    def alsaleem_dashboard(sub):
        if sub == "hit" and (request.headers.get("DNT") == "1" or request.headers.get("Sec-GPC") == "1"):
            return Response(status=204, headers={"Cache-Control": "no-store"})
        try:
            reply = tracker.handle(req_for_site())
        except (TypeError, ValueError, OverflowError, AttributeError):
            # Malformed public tracking requests must not crash the hosting app.
            return Response(status=400, headers={"Cache-Control": "no-store"})
        if reply is None:
            return Response(status=404, headers={"Cache-Control": "no-store"})
        response = existing_visits.response(reply)
        if sub != "track.js":
            response.headers["Cache-Control"] = "no-store"
        return response

    return tracker
