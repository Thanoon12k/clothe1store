import re
import json

from flask import Flask
from visitor_dashboard.flask import VisitorDashboard
from alsaleem_analytics import init_alsaleem_analytics


def test_distinct_sites_and_signed_contact_clicks(tmp_path):
    app = Flask(__name__)
    original = VisitorDashboard(app, password="local-test", db_path=tmp_path / "old.db", geo_online=False,
                                ignore=("/alsaleem-analytics", "/alsaleem-visits"))
    al = init_alsaleem_analytics(app, original, tmp_path / "al.db", "local-test")
    @app.get("/")
    def root():
        return "<html><body>old site</body></html>"

    c = app.test_client()
    user_agent = {"User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"}
    assert c.get("/").status_code == 200
    v = c.get("/alsaleem-analytics?page=/links/&origin=https://www.facebook.com/", headers=user_agent)
    assert v.status_code == 200
    visit, key = re.search(rb'data-v="(\d+)" data-k="([a-f0-9]+)"', v.data).groups()
    visit, key = int(visit), key.decode()
    names = ["واتساب", "فيسبوك", "إنستغرام", "تيك توك", "يوتيوب", "البريد", "استكشف البرامج"]
    payload = {"v": visit, "k": key, "e": [{"k": "contact", "l": label, "h": ""} for label in names]}
    assert c.post("/alsaleem-visits/hit", data=json.dumps({**payload, "k": "wrong"})).status_code == 403
    assert c.post("/alsaleem-visits/hit", data=json.dumps(payload)).status_code == 204
    assert c.get("/alsaleem-visits/api/stats").status_code == 401
    assert c.get("/alsaleem-analytics?page=/private").status_code == 400
    assert c.get("/alsaleem-analytics?page=/links/", headers={"DNT": "1"}).status_code == 204
    assert c.get("/alsaleem-analytics?page=/links/", headers={"Sec-GPC": "1"}).status_code == 204
    assert c.post("/alsaleem-visits/login", data={"password": "local-test"}).status_code == 303
    stats = c.get("/alsaleem-visits/api/stats?range=all").get_json()
    assert stats["kpi"]["visits"] == 1
    assert all(label in json.dumps(stats, ensure_ascii=False) for label in names)
    assert original.tracker.stats({"range": "all", "bots": "1"})["kpi"]["visits"] == 1
    assert c.get("/visits/api/stats").status_code == 401
    assert al.store.visit(visit)["path"] == "/links/"
