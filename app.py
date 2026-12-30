"""KALDR — technical outerwear store (Flask + SQLite).

Run locally:  python app.py   ->  http://127.0.0.1:5000
"""
import json
import os
import random
import re
import sqlite3
import string
import threading
import time

from flask import Flask, abort, g, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("KALDR_DB", os.path.join(BASE_DIR, "data", "store.db"))
ASSET_VERSION = str(int(os.path.getmtime(os.path.join(BASE_DIR, "static", "js", "app.js")))) if os.path.exists(
    os.path.join(BASE_DIR, "static", "js", "app.js")) else "1"

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["JSON_SORT_KEYS"] = False
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024

# Self-hosted visitor-dashboard, with a password-protected owner dashboard.
from visitor_dashboard.flask import VisitorDashboard
from dataclasses import replace
from flask import Response

def visits_password():
    value = os.environ.get("VISITS_PASSWORD", "").strip()
    if value:
        return value
    try:
        with open(os.path.join(BASE_DIR, "data", ".visits_password"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""

visits = VisitorDashboard(app, password=visits_password(),
    db_path=os.path.join(os.path.dirname(DB_PATH), "visits.db"),
    lang="ar", tz="Asia/Baghdad", title="KALDR / Portfolio",
    keep_days=180, geo_online=False, ignore=("/api", "/portfolio-analytics", "/privacy", "/alsaleem-analytics", "/alsaleem-visits"))
_original_wants = visits.tracker.wants
def _wants(req, status, content_type):
    return req.headers.get("dnt") != "1" and req.headers.get("sec-gpc") != "1" and _original_wants(req, status, content_type)
visits.tracker.wants = _wants

# AlSaleem is isolated from the KALDR and portfolio analytics database.
from alsaleem_analytics import init_alsaleem_analytics
def alsaleem_visits_password():
    value = os.environ.get("ALSALEEM_VISITS_PASSWORD", "").strip()
    if value:
        return value
    try:
        with open(os.path.join(BASE_DIR, "data", ".alsaleem_visits_password"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""

alsaleem_visits = init_alsaleem_analytics(app, visits,
    os.path.join(os.path.dirname(DB_PATH), "alsaleem-visits.db"),
    alsaleem_visits_password())

@app.get("/portfolio-analytics")
def portfolio_analytics():
    raw = request.args.get("page", "/")
    if raw not in ("/", "/3d/index.html", "/index.html", "/cv.html") and not re.fullmatch(r"/app/[a-z0-9-]+", raw):
        return "", 400
    rq = visits.req()
    headers = dict(rq.headers)
    headers["host"] = "thanoon-pro.netlify.app"
    ref = request.args.get("origin", "")[:500]
    if ref.startswith(("https://", "http://")):
        headers["referer"] = ref
    rq = replace(rq, path="/portfolio" + raw, headers=headers, host="thanoon-pro.netlify.app")
    if not visits.tracker.wants(rq, 200, "text/html"):
        return "", 204
    page, cookies = visits.tracker.track(rq, b"<html><body></body></html>")
    response = Response(page.replace(b"/visits/track.js", b"/portfolio-visits/track.js").replace(b"/visits/hit", b"/portfolio-visits/hit"), content_type="text/html; charset=utf-8")
    response.headers["Cache-Control"] = "no-store"
    visits.cookies(response, cookies)
    return response

@app.get("/privacy")
def privacy():
    return """<!doctype html><html lang="en"><meta charset="utf-8"><title>Privacy / الخصوصية</title>
    <main style="max-width:720px;margin:40px auto;font:18px/1.7 system-ui;padding:20px">
    <h1>Privacy / الخصوصية</h1><p>We use self-hosted visitor analytics to measure visits, IP addresses, device information, referral sources and interactions. Logs are retained for up to 180 days. Do Not Track and Global Privacy Control are respected. A visitor cookie identifies returning visits.</p>
    <p dir="rtl">نستخدم أداة مستضافة لدينا لتسجيل الزيارات وعناوين IP ومعلومات الجهاز ومصدر الزيارة والتفاعلات. نحتفظ بالسجلات لمدة تصل إلى 180 يوماً ونحترم إشارات عدم التتبع. نستخدم ملف تعريف ارتباط للتعرف على الزيارات المتكررة.</p></main></html>"""



from data.locale_ar import localize_product, AR_TERMS

AR_COUNTRIES = set("IQ SA AE KW QA BH OM YE JO PS LB SY EG SD LY TN DZ MA MR SO DJ KM".split())
def language():
    explicit = request.args.get("lang")
    if explicit in ("ar", "en"):
        return explicit
    saved = request.cookies.get("kaldr_lang")
    if saved in ("ar", "en"):
        return saved
    country = (request.headers.get("CF-IPCountry") or request.headers.get("X-Country-Code") or "").upper()
    if re.fullmatch(r"[A-Z]{2}", country) and country != "XX":
        return "ar" if country in AR_COUNTRIES else "en"
    return request.accept_languages.best_match(["en", "ar"]) or "en"

@app.context_processor
def locale_context():
    country = (request.headers.get("CF-IPCountry") or request.headers.get("X-Country-Code") or "").upper()
    return dict(lang=language(), auto_language=not (request.args.get("lang") in ("ar", "en") or request.cookies.get("kaldr_lang") in ("ar", "en") or (re.fullmatch(r"[A-Z]{2}", country) and country != "XX")),
                whatsapp_number=re.sub(r"[^0-9]", "", os.environ.get("KALDR_WHATSAPP", "9647702790915")))

@app.after_request
def language_preference(response):
    if request.args.get("lang") in ("ar", "en") and not request.path.startswith("/api/"):
        response.set_cookie("kaldr_lang", request.args["lang"], max_age=31536000, samesite="Lax", secure=request.is_secure)
    if not request.path.startswith("/static/"):
        response.vary.add("Cookie")
        response.vary.add("Accept-Language")
        response.vary.add("CF-IPCountry")
        response.vary.add("X-Country-Code")
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
    if language() == "ar" and response.is_json and response.status_code >= 400:
        payload = response.get_json()
        if isinstance(payload, dict) and "error" in payload:
            payload["error"] = AR_TERMS.get(payload["error"], "تعذر إتمام العملية. تحقق من البيانات وحاول مجدداً.")
            response.set_data(json.dumps(payload, ensure_ascii=False))
    return response


EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")
SIZES = ["XS", "S", "M", "L", "XL", "XXL"]
FREE_SHIPPING = 250
SHIPPING_FEE = 12

_init_lock = threading.Lock()
_initialised = False


# --------------------------------------------------------------------------- db
def connect():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def get_db():
    if "db" not in g:
        g.db = connect()
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


SCHEMA_VERSION = 3
SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  type TEXT NOT NULL,
  style TEXT,
  fit TEXT,
  rail INTEGER DEFAULT 0,
  price REAL NOT NULL,
  compare_at REAL,
  badge TEXT,
  featured INTEGER DEFAULT 0,
  tagline TEXT,
  description TEXT,
  colors TEXT NOT NULL,
  model TEXT NOT NULL,
  specs TEXT NOT NULL,
  stock TEXT NOT NULL,
  likes INTEGER DEFAULT 0,
  sold INTEGER DEFAULT 0,
  position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT,
  rating INTEGER NOT NULL,
  title TEXT,
  body TEXT,
  created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT,
  items TEXT NOT NULL,
  subtotal REAL NOT NULL,
  shipping REAL NOT NULL,
  total REAL NOT NULL,
  created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  created REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
"""


def seed(con):
    from data.catalog import FIRST_NAMES, CITIES, PRODUCTS, REVIEW_SNIPPETS

    rng = random.Random(42)
    now = time.time()
    for pos, p in enumerate(PRODUCTS):
        stock = {c["key"]: {s: rng.choice([0, 2, 3, 5, 8, 12, 18, 25]) if s in ("XS", "XXL") else rng.randint(4, 30)
                            for s in SIZES} for c in p["colors"]}
        model = {"type": p["type"], "lining": p.get("lining", "#ff7a2f")}
        for k in ("baffles", "bulge", "length", "gloss", "sleeveColor", "trim"):
            if k in p:
                model[k] = p[k]
        cur = con.execute(
            """INSERT INTO products (slug,name,category,type,style,fit,rail,price,compare_at,badge,featured,tagline,description,
               colors,model,specs,stock,likes,sold,position) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (p["slug"], p["name"], p["category"], p["type"], p["style"], p["fit"], p["rail"], p["price"],
             p.get("compare_at"), p.get("badge"),
             p.get("featured", 0), p["tagline"], p["description"], json.dumps(p["colors"]), json.dumps(model),
             json.dumps(p["specs"]), json.dumps(stock), rng.randint(180, 2400), rng.randint(40, 900), pos),
        )
        pid = cur.lastrowid
        for _ in range(rng.randint(4, 9)):
            title, body = rng.choice(REVIEW_SNIPPETS)
            con.execute(
                "INSERT INTO reviews (product_id,name,city,rating,title,body,created) VALUES (?,?,?,?,?,?,?)",
                (pid, rng.choice(FIRST_NAMES) + " " + rng.choice(string.ascii_uppercase) + ".", rng.choice(CITIES),
                 rng.choice([5, 5, 5, 5, 4, 4, 3]), title, body, now - rng.randint(3600, 86400 * 90)),
            )
    con.commit()


def init_db():
    global _initialised
    if _initialised:
        return
    with _init_lock:
        if _initialised:
            return
        con = connect()
        try:
            if con.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION:
                # demo catalogue changed shape: rebuild it (orders/subscribers are kept)
                con.executescript("DROP TABLE IF EXISTS reviews; DROP TABLE IF EXISTS products;")
                con.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
                con.commit()
            con.executescript(SCHEMA)
            if con.execute("SELECT COUNT(*) FROM products").fetchone()[0] == 0:
                seed(con)
        finally:
            con.close()
        _initialised = True


@app.before_request
def _ensure_db():
    init_db()


# ---------------------------------------------------------------------- helpers
def product_row_to_dict(row, full=False):
    db = get_db()
    stats = db.execute("SELECT COUNT(*) AS n, COALESCE(AVG(rating),0) AS r FROM reviews WHERE product_id=?",
                       (row["id"],)).fetchone()
    stock = json.loads(row["stock"])
    total_stock = sum(sum(v.values()) for v in stock.values())
    d = {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "category": row["category"],
        "type": row["type"],
        "style": row["style"],
        "fit": row["fit"],
        "rail": bool(row["rail"]),
        "price": row["price"],
        "compare_at": row["compare_at"],
        "badge": row["badge"],
        "featured": bool(row["featured"]),
        "tagline": row["tagline"],
        "colors": json.loads(row["colors"]),
        "model": json.loads(row["model"]),
        "likes": row["likes"],
        "sold": row["sold"],
        "rating": round(stats["r"], 2),
        "reviews_count": stats["n"],
        "stock_total": total_stock,
        "stock": stock,
        "description": row["description"],
        "specs": json.loads(row["specs"]),
    }
    if full:
        d["reviews"] = [dict(r) for r in db.execute(
            "SELECT name,city,rating,title,body,created FROM reviews WHERE product_id=? ORDER BY created DESC LIMIT 20",
            (row["id"],))]
    return localize_product(d) if language() == 'ar' else d


def all_products(category=None, q=None, sort=None, fit=None):
    db = get_db()
    sql, args = "SELECT * FROM products WHERE 1=1", []
    if category and category.lower() != "all":
        sql += " AND lower(category)=lower(?)"
        args.append(category)
    if fit and fit.lower() != "all":
        sql += " AND (lower(fit)=lower(?) OR fit='Unisex')"
        args.append(fit)
    arabic_search = bool(q and language() == 'ar')
    if q and not arabic_search:
        sql += (" AND (lower(name) LIKE ? OR lower(tagline) LIKE ? OR lower(category) LIKE ? OR lower(colors) LIKE ?"
                " OR lower(style) LIKE ?)")
        like = f"%{q.lower()}%"
        args += [like] * 5
    order = {
        "price-asc": "price ASC",
        "price-desc": "price DESC",
        "popular": "sold DESC",
        "liked": "likes DESC",
        "rating": "id ASC",
        "new": "position DESC",
    }.get(sort, "position ASC")
    rows = db.execute(f"{sql} ORDER BY {order}", args).fetchall()
    products = [product_row_to_dict(r) for r in rows]
    if arabic_search:
        products = [p for p in products if q.casefold() in json.dumps([p["name"], p["tagline"], p["style"], p["category"], p["colors"], p["slug"], p.get("name_en", "")], ensure_ascii=False).casefold()]
    return products


def clean(s, n=120):
    return re.sub(r"\s+", " ", str(s or "")).strip()[:n]


# ------------------------------------------------------------------------ pages
@app.route("/")
def index():
    products = all_products()
    featured = next((p for p in products if p["featured"]), products[0] if products else None)
    return render_template("index_ar.html" if language() == "ar" else "index.html", products=products, featured=featured, v=ASSET_VERSION,
                           free_shipping=FREE_SHIPPING)


@app.route("/product/<slug>")
def product_page(slug):
    # deep links open the same experience with the product drawer pre-opened
    db = get_db()
    row = db.execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
    if not row:
        abort(404)
    products = all_products()
    featured = next((p for p in products if p["featured"]), products[0])
    return render_template("index_ar.html" if language() == "ar" else "index.html", products=products, featured=featured, v=ASSET_VERSION,
                           free_shipping=FREE_SHIPPING, open_slug=slug, page_title=product_row_to_dict(row)["name"])


# -------------------------------------------------------------------------- api
@app.get("/api/health")
def health():
    return jsonify(ok=True, time=time.time())


@app.get("/api/products")
def api_products():
    products = all_products(request.args.get("category"), clean(request.args.get("q"), 60),
                            request.args.get("sort"), request.args.get("fit"))
    if request.args.get("sort") == "rating":
        products.sort(key=lambda p: (-p["rating"], -p["reviews_count"]))
    return jsonify(products=products, total=len(products))


@app.get("/api/products/<slug>")
def api_product(slug):
    row = get_db().execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
    if not row:
        return jsonify(error="Product not found"), 404
    return jsonify(product=product_row_to_dict(row, full=True))


@app.post("/api/products/<slug>/like")
def api_like(slug):
    db = get_db()
    delta = -1 if (request.get_json(silent=True) or {}).get("unlike") else 1
    cur = db.execute("UPDATE products SET likes = MAX(0, likes + ?) WHERE slug=?", (delta, slug))
    if cur.rowcount == 0:
        return jsonify(error="Product not found"), 404
    db.commit()
    likes = db.execute("SELECT likes FROM products WHERE slug=?", (slug,)).fetchone()["likes"]
    return jsonify(likes=likes)


@app.post("/api/products/<slug>/reviews")
def api_review(slug):
    db = get_db()
    row = db.execute("SELECT id FROM products WHERE slug=?", (slug,)).fetchone()
    if not row:
        return jsonify(error="Product not found"), 404
    data = request.get_json(silent=True) or {}
    name, title, body = clean(data.get("name"), 40), clean(data.get("title"), 80), clean(data.get("body"), 600)
    try:
        rating = int(data.get("rating", 0))
    except (TypeError, ValueError):
        rating = 0
    if not name or not body or not 1 <= rating <= 5:
        return jsonify(error="Please add your name, a rating and a few words."), 400
    db.execute("INSERT INTO reviews (product_id,name,city,rating,title,body,created) VALUES (?,?,?,?,?,?,?)",
               (row["id"], name, clean(data.get("city"), 40) or None, rating, title, body, time.time()))
    db.commit()
    prod = db.execute("SELECT * FROM products WHERE id=?", (row["id"],)).fetchone()
    return jsonify(product=product_row_to_dict(prod, full=True)), 201


@app.post("/api/orders")
def api_order():
    db = get_db()
    data = request.get_json(silent=True) or {}
    name, email, city = clean(data.get("name"), 60), clean(data.get("email"), 120), clean(data.get("city"), 60)
    items = data.get("items") or []
    if not name:
        return jsonify(error="Please tell us your name."), 400
    if not EMAIL_RE.match(email):
        return jsonify(error="That email doesn't look right."), 400
    if not isinstance(items, list) or not items or len(items) > 30:
        return jsonify(error="Your bag is empty."), 400

    lines, subtotal = [], 0.0
    touched = {}
    for it in items:
        if not isinstance(it, dict):
            return jsonify(error="Invalid item."), 400
        slug, size, color = clean(it.get("slug"), 80), clean(it.get("size"), 4), clean(it.get("color"), 20)
        try:
            qty = int(it.get("qty", 1))
        except (TypeError, ValueError):
            qty = 0
        if qty < 1 or qty > 10 or size not in SIZES:
            return jsonify(error="Invalid quantity or size."), 400
        row = touched.get(slug) or db.execute("SELECT * FROM products WHERE slug=?", (slug,)).fetchone()
        if not row:
            return jsonify(error=f"Unknown product {slug}."), 400
        touched[slug] = row
        stock = json.loads(row["stock"]) if not isinstance(row, dict) else row["stock"]
        if color not in stock:
            return jsonify(error="Unknown colour."), 400
        if stock[color][size] < qty:
            return jsonify(error=f"Only {stock[color][size]} left of {row['name']} in {size}."), 409
        stock[color][size] -= qty
        touched[slug] = {**dict(row), "stock": stock}
        cname = next((c["name"] for c in json.loads(row["colors"]) if c["key"] == color), color)
        lines.append({"slug": slug, "name": row["name"], "size": size, "color": color, "color_name": cname,
                      "qty": qty, "price": row["price"]})
        subtotal += row["price"] * qty

    shipping = 0 if subtotal >= FREE_SHIPPING else SHIPPING_FEE
    total = round(subtotal + shipping, 2)
    code = "KLD-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    for slug, row in touched.items():
        sold = sum(l["qty"] for l in lines if l["slug"] == slug)
        db.execute("UPDATE products SET stock=?, sold=sold+? WHERE slug=?", (json.dumps(row["stock"]), sold, slug))
    db.execute("INSERT INTO orders (code,name,email,city,items,subtotal,shipping,total,created) VALUES (?,?,?,?,?,?,?,?,?)",
               (code, name, email, city or None, json.dumps(lines), subtotal, shipping, total, time.time()))
    db.commit()
    return jsonify(order={"code": code, "items": lines, "subtotal": subtotal, "shipping": shipping, "total": total,
                          "name": name.split(" ")[0]}), 201


@app.post("/api/subscribe")
def api_subscribe():
    db = get_db()
    email = clean((request.get_json(silent=True) or {}).get("email"), 120).lower()
    if not EMAIL_RE.match(email):
        return jsonify(error="That email doesn't look right."), 400
    try:
        db.execute("INSERT INTO subscribers (email, created) VALUES (?,?)", (email, time.time()))
        db.commit()
        new = True
    except sqlite3.IntegrityError:
        new = False
    n = db.execute("SELECT COUNT(*) FROM subscribers").fetchone()[0]
    return jsonify(ok=True, new=new, members=n + 12840)


@app.get("/api/activity")
def api_activity():
    """Social-proof feed: real recent orders first, padded with demo activity."""
    from data.catalog import CITIES, FIRST_NAMES

    db = get_db()
    events = []
    for o in db.execute("SELECT name, city, items, created FROM orders ORDER BY created DESC LIMIT 5"):
        items = json.loads(o["items"])
        if items:
            events.append({"name": o["name"].split(" ")[0], "city": o["city"] or "somewhere cold",
                           "product": items[0]["name"], "slug": items[0]["slug"], "color": items[0]["color"],
                           "ago": max(1, int((time.time() - o["created"]) // 60)), "real": True})
    prods = db.execute("SELECT slug, name, colors FROM products").fetchall()
    rng = random.Random(int(time.time() // 20))
    while len(events) < 8:
        p = rng.choice(prods)
        events.append({"name": rng.choice(FIRST_NAMES), "city": rng.choice(CITIES), "product": p["name"],
                       "slug": p["slug"], "color": rng.choice(json.loads(p["colors"]))["key"],
                       "ago": rng.randint(1, 38), "real": False})
    return jsonify(events=events, viewers=rng.randint(23, 96))


@app.get("/api/stats")
def api_stats():
    db = get_db()
    sold = db.execute("SELECT COALESCE(SUM(sold),0) FROM products").fetchone()[0]
    orders = db.execute("SELECT COUNT(*) FROM orders").fetchone()[0]
    subs = db.execute("SELECT COUNT(*) FROM subscribers").fetchone()[0]
    rating = db.execute("SELECT COALESCE(AVG(rating),0) FROM reviews").fetchone()[0]
    reviews = db.execute("SELECT r.name, r.city, r.rating, r.title, r.body, p.name AS product, p.slug "
                         "FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.rating>=4 "
                         "ORDER BY r.created DESC LIMIT 12").fetchall()
    return jsonify(sold=sold + orders + 48210, orders=orders, members=subs + 12840, rating=round(rating, 2),
                   countries=37, reviews=[dict(r) for r in reviews])


@app.errorhandler(404)
def not_found(_e):
    if request.path.startswith("/api/"):
        return jsonify(error="Not found"), 404
    return render_template("404_ar.html" if language() == "ar" else "404.html"), 404


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1", port=int(os.environ.get("PORT", 5000)))
