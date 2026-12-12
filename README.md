# KALDR — real-time 3D outerwear store

An interactive, music-driven clothing store where every jacket is **generated procedurally in WebGL**: no model files. You can drag the rail, brush past the jackets, try on every colourway, and check out.

## Features
- **48 products across 11 silhouettes**: puffers, hooded, cropped and longline down, parkas, hardshells, anoraks, vests, bombers, high-pile fleece and diamond-quilted liners, plus colour-block variants. Each one is built from a small spec (baffles, loft, length, collar, hem, pockets, zip…).
- **Infinite 3D clothing rail** with pendulum physics: hangers swing when you brush past or drag the rail, and jackets drop onto the rail with a clink on entry.
- **Scroll story**: hero rail → *The Drop* (jacket lifts off the rail, live recolouring) → *Tech* (dark studio, snow, 3D-anchored hotspots) → *Colourways* (scroll morphs the jacket through 8 colours) → shop.
- **Generative soundtrack and sound design**: a deep-house track plus 15 UI sounds (zip, fabric swish, hanger clink, add-to-bag chime…), all synthesised live with Web Audio. The music muffles when drawers open and breaks down in the tech chapter.
- **Real shop backend** (Flask + SQLite): filters, search, sort, fits, likes, reviews, stock per colour and size, orders with stock checks, newsletter, live social-proof feed and stats.
- Product drawer with its own 3D viewer (drag to rotate, scroll to zoom), a bag with a free-shipping meter, fly-to-bag animation, confetti, custom cursor, smooth scrolling, and a mobile layout.

## Run locally
```bash
pip install -r requirements.txt
python app.py        # http://127.0.0.1:5000
```
The SQLite database (`data/store.db`) is created and seeded automatically on first request.

## API
| Method | Path | |
|---|---|---|
| GET | `/api/products?category=&q=&sort=&fit=` | catalogue (sort: popular, liked, rating, new, price-asc, price-desc) |
| GET | `/api/products/<slug>` | product + reviews |
| POST | `/api/products/<slug>/like` | `{unlike?: true}` |
| POST | `/api/products/<slug>/reviews` | `{name, rating, title, body}` |
| POST | `/api/orders` | `{name, email, city, items:[{slug,color,size,qty}]}` |
| POST | `/api/subscribe` | `{email}` |
| GET | `/api/activity`, `/api/stats` | social proof |

## Deploy to PythonAnywhere
```bash
PA_TOKEN=... PA_USERNAME=yourname python deploy/deploy_pythonanywhere.py
```
The script uploads the project, writes the WSGI file, maps `/static/`, reloads and health-checks. The first time it takes over an existing web app, it backs up the old config to `~/deploy-backup/`. You can also run it from GitHub: **Actions → Deploy to PythonAnywhere → Run workflow** (needs the `PA_TOKEN` repository secret).
