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


CHANNELS = {
    "whatsapp": ("واتساب", "WhatsApp", "#178452"),
    "facebook": ("فيسبوك", "Facebook", "#1877f2"),
    "instagram": ("إنستغرام", "Instagram", "#c73581"),
    "youtube": ("يوتيوب", "YouTube", "#e33535"),
    "tiktok": ("تيك توك", "TikTok", "#676687"),
    "phone": ("اتصال هاتفي", "Phone", "#16898b"),
    "email": ("البريد", "Email", "#c87d20"),
    "products": ("استكشف البرامج", "Explore products", "#3879af"),
}
LABELS = {names[0]: key for key, names in CHANNELS.items()}
LABELS["واتساب: طلب تجربة"] = "whatsapp"


class AlSaleemTracker(Tracker):
    def stats(self, query, lang="en"):
        data = super().stats(query, lang)
        rows, _, _ = self.chosen(query)
        visits = {r["id"]: r["visitor"] for r in rows}
        totals = dict.fromkeys(CHANNELS, 0)
        contacted = set()
        ids = list(visits)
        with self.store.db() as db:
            for start in range(0, len(ids), 500):
                batch = ids[start:start+500]
                marks = ",".join("?" for _ in batch)
                for visit_id, label, count in db.execute(
                    f"SELECT visit_id,label,COUNT(*) FROM events WHERE visit_id IN ({marks}) "
                    "GROUP BY visit_id,label", batch
                ):
                    channel = LABELS.get(label)
                    if channel:
                        totals[channel] += count
                        if channel != "products":
                            contacted.add(visits[visit_id])
        unique = len(set(visits.values()))
        data["channels"] = totals
        data["contact_visitors"] = len(contacted)
        data["contact_rate"] = round(100 * len(contacted) / unique, 1) if unique else 0
        return data

    def handle(self, req):
        reply = super().handle(req)
        if (reply and req.path.rstrip("/") == PREFIX and isinstance(reply.body, str)
                and 'id="k-visits"' in reply.body):
            ar = self.lang_of(req) == "ar"
            title = "نقرات التواصل والبرامج" if ar else "Contact and product clicks"
            note = ("نسبة الزوار الذين ضغطوا على وسيلة تواصل واحدة على الأقل، باستثناء استكشاف البرامج."
                    if ar else "Visitors who clicked a contact channel at least once, excluding product browsing.")
            rate = "نسبة التواصل" if ar else "Contact rate"
            cards = "".join(
                f'<div class="kpi" style="border-top:3px solid {color}">'
                f'<b id="as-{key}">–</b><span>{name if ar else english}</span></div>'
                for key, (name, english, color) in CHANNELS.items()
            )
            panel = f"""
<section id="as-summary" style="margin:14px 0">
  <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
    <strong>{title}</strong>
    <div title="{note}">{rate} <b id="as-rate">–</b> <span id="as-unique" dir="ltr"></span></div>
  </div>
  <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(min(120px,45%),1fr))">{cards}</div>
  <div style="font-size:12px;color:var(--ink-2);margin-top:6px">{note}</div>
</section>"""
            marker = '<section class="kpis" data-t-label="numbers">'
            hook = '$("k-visits").textContent = fmt(s.kpi.visits);'
            update = """
  for (const [key, count] of Object.entries(s.channels)) $("as-"+key).textContent = fmt(count);
  $("as-rate").textContent = pct(s.contact_rate);
  $("as-unique").textContent = "(" + fmt(s.contact_visitors) + " / " + fmt(s.kpi.visitors) + ")";
"""
            reply.body = reply.body.replace(marker, panel + marker, 1).replace(hook, hook + update, 1)
        return reply


def init_alsaleem_analytics(app, existing_visits, db_path, password):
    # Separate database and cookie signatures, even if the owner uses the same password.
    tracker = AlSaleemTracker(password=password, db_path=Path(db_path), prefix=PREFIX,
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
        local_path = re.sub(r"^/(en|ckb)/", "/", raw)
        if local_path not in PAGES and not re.fullmatch(r"/(?:guides|tools)/(?:[a-z0-9][a-z0-9-]{0,79}/)?", local_path):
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
