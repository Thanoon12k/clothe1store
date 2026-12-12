"""Demo catalogue for KALDR — 48 products across 8 silhouettes. Seeded into SQLite on first run."""
import random

C = {
    "glacier": ("Glacier Blue", "#2c6fd1"), "ember": ("Ember Orange", "#e8642c"), "fjord": ("Fjord Green", "#3c7d55"),
    "chalk": ("Chalk White", "#e9e8e2"), "midnight": ("Midnight Navy", "#1f2a44"), "basalt": ("Basalt Black", "#1d1d20"),
    "dune": ("Dune Sand", "#cbb994"), "crimson": ("Crimson Ridge", "#c8302f"), "lagoon": ("Lagoon Teal", "#1f8a8a"),
    "lilac": ("Lilac Haze", "#b9a3d9"), "sun": ("Solar Yellow", "#f2c230"), "moss": ("Moss Olive", "#6b7a3a"),
    "slate": ("Slate Grey", "#5b6470"), "blush": ("Alpine Blush", "#e7a6a1"), "camel": ("Desert Camel", "#b8875a"),
    "forest": ("Deep Forest", "#24412f"), "cobalt": ("Cobalt Signal", "#1f4fd8"), "rust": ("Rust Canyon", "#a4462a"),
    "cream": ("Oat Cream", "#efe7d6"), "charcoal": ("Charcoal", "#2f3136"), "sky": ("Sky Wash", "#8cc4ee"),
    "mint": ("Glacier Mint", "#9fd8bf"), "plum": ("Night Plum", "#5b2a4e"), "tangerine": ("Tangerine", "#ff8a1f"),
    "chocolate": ("Bitter Cocoa", "#5a3b22"), "pine": ("Pine Lake", "#1e5b4f"), "sage": ("Sage", "#9aab8c"),
    "steel": ("Steel Blue", "#7c8b9a"), "berry": ("Wild Berry", "#a0234f"), "ice": ("Ice Fog", "#d9e7f0"),
    "neon": ("Volt Lime", "#c9f03a"), "pink": ("Hot Pink", "#ff7eb6"), "silver": ("Moon Silver", "#b9bcc2"),
}


def colors(*keys):
    return [{"key": k, "name": C[k][0], "hex": C[k][1]} for k in keys]


# Silhouette → category, spec template and description template
STYLES = {
    "puffer": ("Puffer", "Down puffer"), "hoodie": ("Puffer", "Hooded puffer"), "cropped": ("Puffer", "Cropped puffer"),
    "longline": ("Parka", "Longline down coat"), "parka": ("Parka", "Expedition parka"), "shell": ("Shell", "Hardshell"),
    "anorak": ("Shell", "Pullover anorak"), "vest": ("Vest", "Down vest"), "bomber": ("Bomber", "Flight bomber"),
    "fleece": ("Fleece", "High-pile fleece"), "quilted": ("Quilted", "Quilted liner"),
}

SPEC_TEMPLATES = {
    "puffer": lambda r: {"Fill": f"{r.choice([650, 700, 750, 800, 850])} FP down", "Shell": r.choice(["20D recycled ripstop", "30D nylon", "15D ripstop", "Pertex® Quantum"]), "Weight": f"{r.randint(300, 520)} g", "Warmth": f"-{r.randint(8, 22)} °C", "Packs into": "Own pocket"},
    "hoodie": lambda r: {"Fill": f"{r.choice([700, 750, 800])} FP down", "Shell": r.choice(["20D ripstop", "20D matte nylon"]), "Weight": f"{r.randint(380, 480)} g", "Warmth": f"-{r.randint(15, 24)} °C", "Hood": "Insulated, 2-way adjust"},
    "cropped": lambda r: {"Fill": f"{r.choice([650, 700, 750])} FP down", "Shell": r.choice(["High-shine nylon", "Matte ripstop", "Liquid-gloss taffeta"]), "Weight": f"{r.randint(420, 560)} g", "Warmth": f"-{r.randint(10, 18)} °C", "Fit": "Boxy, cropped"},
    "longline": lambda r: {"Fill": f"{r.choice([700, 750, 800])} FP down", "Shell": "2L waterproof", "Weight": f"{r.randint(820, 1100)} g", "Warmth": f"-{r.randint(25, 38)} °C", "Length": r.choice(["Knee", "Mid-calf"])},
    "parka": lambda r: {"Fill": f"{r.choice([700, 750, 800])} FP down", "Shell": r.choice(["2L waterproof", "3L waterproof"]), "Weight": f"{r.randint(800, 990)} g", "Warmth": f"-{r.randint(28, 40)} °C", "Length": "Mid-thigh"},
    "shell": lambda r: {"Waterproof": f"{r.choice([10, 15, 20, 28])},000 mm", "Breathability": f"{r.choice([15, 18, 20, 25])},000 g/m²", "Weight": f"{r.randint(260, 380)} g", "Seams": "Fully taped", "Hood": "Helmet compatible"},
    "anorak": lambda r: {"Waterproof": f"{r.choice([5, 10, 15])},000 mm", "Fabric": r.choice(["Cotton-nylon blend", "Recycled ripstop", "Waxed cotton"]), "Weight": f"{r.randint(300, 420)} g", "Pocket": "Zipped kangaroo", "Zip": "Half-length, 2-way"},
    "vest": lambda r: {"Fill": r.choice(["700 FP down", "Synthetic PrimaLoft®", "800 FP down"]), "Shell": r.choice(["20D ripstop", "15D nylon"]), "Weight": f"{r.randint(170, 260)} g", "Warmth": "Layering", "Pockets": "2 hand, 1 chest"},
    "bomber": lambda r: {"Shell": r.choice(["Satin flight nylon", "Recycled twill", "Matte nylon"]), "Insulation": f"{r.choice([60, 80, 100])} g synthetic", "Weight": f"{r.randint(560, 780)} g", "Trims": "Ribbed collar, cuffs, hem", "Lining": "Contrast orange"},
    "fleece": lambda r: {"Fabric": r.choice(["High-pile sherpa", "Recycled Polartec®", "Teddy pile"]), "Weight": f"{r.randint(420, 610)} g", "Warmth": "Mid-layer", "Pockets": "2 zipped hand", "Recycled": f"{r.choice([60, 80, 100])}%"},
    "quilted": lambda r: {"Fill": r.choice(["80 g synthetic", "100 g synthetic", "60 g wool blend"]), "Shell": r.choice(["Diamond-quilt nylon", "Waxed cotton", "Peached nylon"]), "Weight": f"{r.randint(380, 520)} g", "Collar": "Corduroy", "Pockets": "Flap welt"},
}

DESC_TEMPLATES = {
    "puffer": "A clean-lined down puffer with box-wall baffles that keep heat exactly where you lose it fastest. {extra}",
    "hoodie": "Our signature hooded puffer. An insulated hood, stretch cuffs and a DWR-treated shell that shrugs off sleet. {extra}",
    "cropped": "A boxy, cropped puffer with oversized baffles and a tall stand collar — maximum loft, street-ready proportions. {extra}",
    "longline": "Knee-length down coverage with a waterproof two-layer shell and a storm hood. The coat you live in from December to March. {extra}",
    "parka": "An expedition-grade parka with a waterproof shell and a storm hood that seals out spindrift. {extra}",
    "shell": "A fully taped hardshell with pit zips, laminated pockets and a hood that turns with your head. Built for sideways rain. {extra}",
    "anorak": "A pullover anorak with a half-length zip and a zipped kangaroo pocket that swallows maps, gloves and snacks. {extra}",
    "vest": "Everything you love about our puffers, minus the sleeves. Core heat, free arms. {extra}",
    "bomber": "A flight-inspired bomber with ribbed collar, cuffs and hem, a light synthetic fill and a contrast lining. {extra}",
    "fleece": "A deep, cloud-soft high-pile fleece that traps warm air like a down jacket — and still breathes on the climb. {extra}",
    "quilted": "A diamond-quilted liner with a corduroy collar. Wear it alone on cool days or under a shell when it gets serious. {extra}",
}

# name, type, price, compare_at, badge, colour keys, lining, extras(dict), tagline, fit, rail
P = [
    ("Aurora Down Hoodie", "hoodie", 289, 340, "Bestseller", ("glacier", "ember", "fjord", "midnight"), "#ff7a2f", {"featured": 1}, "800-fill goose down. Zero compromise.", "Unisex", 1),
    ("Ember Expedition Puffer", "puffer", 319, None, "New", ("ember", "basalt", "chalk"), "#1d1d20", {}, "Built for the last 500 metres.", "Unisex", 1),
    ("Fjell Insulated Jacket", "puffer", 279, None, None, ("fjord", "slate", "dune"), "#f2c230", {}, "The everyday cold-weather uniform.", "Men", 1),
    ("Glacier Light Down", "puffer", 249, 299, "-17%", ("chalk", "lilac", "blush"), "#c9c3b5", {"baffles": 11, "bulge": 0.024}, "Feather-light. Fiercely warm.", "Women", 0),
    ("Crimson Ridge Down", "hoodie", 299, None, "Trending", ("crimson", "basalt", "chalk"), "#1d1d20", {}, "Be seen above the treeline.", "Unisex", 1),
    ("Lagoon Packable", "puffer", 199, 239, "-17%", ("lagoon", "sun", "glacier"), "#f2c230", {"baffles": 12, "bulge": 0.022}, "Throw it in the bag. Forget it's there.", "Unisex", 0),
    ("Lilac Haze Puffer", "hoodie", 269, None, None, ("lilac", "blush", "chalk"), "#2c6fd1", {}, "Soft colour. Serious loft.", "Women", 0),
    ("Halgurd Summit Hoodie", "hoodie", 339, None, "Limited", ("cobalt", "tangerine", "basalt"), "#c9f03a", {}, "Named for Iraq's highest peak — 3,607 m.", "Unisex", 1),
    ("Zagros Cropped Puffer", "cropped", 259, None, "New", ("chalk", "basalt", "camel"), "#e8642c", {}, "Big loft. Short cut. Zero chill.", "Women", 1),
    ("Nimbus Cropped Puffer", "cropped", 239, 279, "-14%", ("sky", "mint", "pink"), "#efe7d6", {}, "Pastel clouds you can wear.", "Women", 0),
    ("Cloudbreak Gloss Crop", "cropped", 279, None, "Viral", ("silver", "basalt", "berry"), "#1d1d20", {"gloss": 1.0}, "Liquid shine, maximum puff.", "Women", 1),
    ("Korek Colour-Block Puffer", "puffer", 289, None, "New", ("lilac", "chalk", "sun"), "#1d1d20", {"sleeveColor": "#1d1d20"}, "Two tones. One statement.", "Unisex", 1),
    ("Signal Block Hoodie", "hoodie", 309, None, None, ("tangerine", "cobalt", "neon"), "#1d1d20", {"sleeveColor": "#1f2a44"}, "Engineered to be spotted.", "Men", 0),
    ("Safeen Recycled Puffer", "puffer", 229, None, "Eco", ("sage", "cream", "pine"), "#cbb994", {"baffles": 10}, "100% recycled down and shell.", "Unisex", 0),
    ("Volt Neon Puffer", "puffer", 269, None, "Trending", ("neon", "pink", "tangerine"), "#1d1d20", {}, "For people who refuse to blend in.", "Unisex", 1),
    ("Peak 8848 Hoodie", "hoodie", 379, None, "Pro", ("tangerine", "crimson", "sun"), "#1d1d20", {"bulge": 0.04}, "Our warmest hooded down. Period.", "Men", 0),
    ("Duna Cropped Puffer", "cropped", 219, None, None, ("dune", "rust", "chocolate"), "#efe7d6", {}, "Desert tones for city winters.", "Women", 0),
    ("Midnight Summit Parka", "parka", 389, None, "Limited", ("midnight", "basalt", "moss"), "#c8302f", {}, "City-length warmth for polar nights.", "Men", 1),
    ("Polar Night Parka", "parka", 429, 499, "-14%", ("slate", "chalk", "midnight"), "#e8642c", {}, "When the thermometer gives up.", "Unisex", 0),
    ("Svalbard Longline Down", "longline", 459, None, "Bestseller", ("basalt", "camel", "forest"), "#e8642c", {}, "Knee-length. Storm-proof. Iconic.", "Women", 1),
    ("Tromsø Down Coat", "longline", 489, None, None, ("cream", "charcoal", "plum"), "#b8875a", {}, "Northern-lights ready.", "Women", 0),
    ("Kiruna Expedition Parka", "parka", 449, None, "Pro", ("rust", "forest", "basalt"), "#f2c230", {}, "Tested at -40 °C in Swedish Lapland.", "Men", 0),
    ("Lumi Longline Puffer", "longline", 419, 469, "-11%", ("ice", "chalk", "lilac"), "#2c6fd1", {}, "A snow-white cocoon.", "Women", 0),
    ("Basalt Storm Shell", "shell", 259, None, "Waterproof", ("basalt", "crimson", "glacier"), "#5b6470", {}, "20,000 mm of attitude.", "Unisex", 1),
    ("Tundra Ripstop Shell", "shell", 229, None, None, ("dune", "moss", "slate"), "#3c7d55", {}, "Wind-cheating, trail-ready.", "Men", 0),
    ("Solar Flare Shell", "shell", 239, None, "Bestseller", ("sun", "ember", "lagoon"), "#1d1d20", {}, "Bright when the weather isn't.", "Unisex", 1),
    ("Gara Trail Shell", "shell", 209, None, None, ("pine", "steel", "rust"), "#efe7d6", {}, "Light enough to forget, tough enough to trust.", "Men", 0),
    ("Monsoon 3L Shell", "shell", 349, None, "Pro", ("cobalt", "basalt", "tangerine"), "#c9f03a", {"gloss": 0.4}, "Three layers. Zero leaks.", "Unisex", 0),
    ("Lofoten Anorak", "anorak", 189, None, "New", ("moss", "dune", "rust"), "#e8642c", {}, "Throw it on. Head out.", "Unisex", 1),
    ("Sinjar Smock Anorak", "anorak", 199, None, None, ("camel", "charcoal", "sage"), "#1d1d20", {}, "Waxed cotton, built to patina.", "Men", 0),
    ("Hekla Wind Anorak", "anorak", 169, 199, "-15%", ("tangerine", "sky", "berry"), "#1d1d20", {"gloss": 0.35}, "Featherweight wind protection.", "Women", 0),
    ("Solstice Puffer Vest", "vest", 169, None, None, ("ember", "glacier", "basalt"), "#1d1d20", {}, "Core heat. Free arms.", "Unisex", 1),
    ("Moss Trail Vest", "vest", 149, None, "New", ("moss", "dune", "fjord"), "#f2c230", {"baffles": 10, "bulge": 0.026}, "Your fastest layer.", "Men", 0),
    ("Ridge Line Gilet", "vest", 159, None, None, ("charcoal", "cream", "cobalt"), "#e8642c", {}, "Commute warmth without the bulk.", "Women", 0),
    ("Summit Down Gilet", "vest", 189, 219, "-14%", ("crimson", "sky", "chocolate"), "#1d1d20", {"bulge": 0.04}, "Big baffles, bold colour.", "Unisex", 0),
    ("Nightflight Bomber", "bomber", 219, None, "Bestseller", ("midnight", "basalt", "forest"), "#ff7a2f", {}, "The flight jacket, re-engineered.", "Men", 1),
    ("Aviator Satin Bomber", "bomber", 239, None, "New", ("moss", "plum", "silver"), "#ff7a2f", {"gloss": 1.0}, "A satin sheen you can see from orbit.", "Unisex", 0),
    ("Orbit MA-1 Bomber", "bomber", 199, 229, "-13%", ("sage", "charcoal", "rust"), "#e8642c", {}, "Reversible-inspired, contrast-lined.", "Men", 0),
    ("Hangar Bomber", "bomber", 189, None, None, ("camel", "cream", "steel"), "#1f2a44", {"trim": "#1f2a44"}, "Clean lines for clean getaways.", "Women", 0),
    ("Varsity Block Bomber", "bomber", 249, None, "Viral", ("berry", "forest", "cobalt"), "#efe7d6", {"sleeveColor": "#efe7d6"}, "Campus classic, mountain-grade.", "Unisex", 1),
    ("Sherpa Pile Fleece", "fleece", 159, None, "Bestseller", ("cream", "camel", "charcoal"), "#3c7d55", {"trim": "#3c7d55"}, "Like wearing a cloud.", "Unisex", 1),
    ("Cloud Fleece Jacket", "fleece", 139, None, None, ("ice", "blush", "sage"), "#5b6470", {"trim": "#5b6470"}, "Weightless warmth for slow mornings.", "Women", 0),
    ("Basecamp High-Pile", "fleece", 169, 199, "-15%", ("chocolate", "forest", "dune"), "#e8642c", {"trim": "#1d1d20"}, "The campfire layer.", "Men", 0),
    ("Lowland Teddy Fleece", "fleece", 129, None, "New", ("pink", "lilac", "mint"), "#1d1d20", {"trim": "#1d1d20"}, "Teddy texture, serious warmth.", "Women", 0),
    ("Atelier Quilted Liner", "quilted", 179, None, "New", ("chocolate", "moss", "midnight"), "#cbb994", {"trim": "#3b2a1e"}, "Diamond quilt. Corduroy collar.", "Unisex", 1),
    ("Field Quilted Jacket", "quilted", 199, None, None, ("forest", "basalt", "camel"), "#a4462a", {"trim": "#2f2418"}, "Countryside heritage, city fit.", "Men", 0),
    ("Heritage Diamond Quilt", "quilted", 219, 259, "-15%", ("camel", "charcoal", "pine"), "#1f2a44", {"trim": "#5a3b22"}, "Crafted to be handed down.", "Unisex", 0),
    ("Commuter Quilted Shacket", "quilted", 159, None, None, ("sage", "cream", "steel"), "#1d1d20", {"trim": "#1d1d20"}, "Half shirt, half jacket, all useful.", "Women", 0),
]

EXTRAS = [
    "Glove-friendly zip pulls and a two-way front zip.",
    "Finished with a PFC-free DWR that beads water on contact.",
    "Backed by our lifetime repair promise.",
    "Internal media pocket and a soft-touch chin guard.",
    "Cut with articulated elbows so it moves the way you do.",
    "Made in a Fair Trade Certified™ factory.",
]


def slugify(name):
    s = "".join(ch.lower() if ch.isalnum() else "-" for ch in name.replace("ø", "o"))
    while "--" in s:
        s = s.replace("--", "-")
    return s.strip("-")


def build_products():
    out = []
    for i, (name, typ, price, cmp_at, badge, ckeys, lining, extra, tagline, fit, rail) in enumerate(P):
        r = random.Random(name)
        cat, style = STYLES[typ]
        prod = {
            "slug": slugify(name), "name": name, "type": typ, "category": cat, "style": style,
            "price": price, "compare_at": cmp_at, "badge": badge, "tagline": tagline, "fit": fit, "rail": rail,
            "colors": colors(*ckeys), "lining": lining,
            "specs": SPEC_TEMPLATES[typ](r),
            "description": DESC_TEMPLATES[typ].format(extra=r.choice(EXTRAS)),
            "featured": extra.get("featured", 0),
        }
        for k in ("baffles", "bulge", "length", "gloss", "sleeveColor", "trim"):
            if k in extra:
                prod[k] = extra[k]
        out.append(prod)
    return out


PRODUCTS = build_products()

FIRST_NAMES = ["Sara", "Omar", "Lina", "Yusuf", "Nora", "Ali", "Maya", "Karim", "Hana", "Zaid", "Leila", "Adam", "Ines",
               "Rami", "Mila", "Jonas", "Freya", "Liam", "Aya", "Noah", "Dana", "Hussein", "Rana", "Elias", "Tara", "Mustafa"]
CITIES = ["Baghdad", "Erbil", "Mosul", "Basra", "Sulaymaniyah", "Dubai", "Istanbul", "Oslo", "London", "Berlin", "Amman",
          "Riyadh", "Stockholm", "Toronto", "Paris", "Doha", "Reykjavík", "Tokyo", "Seoul", "New York"]

REVIEW_SNIPPETS = [
    ("Warmest thing I own", "Wore it at -18 °C on a windy ridge and was honestly too warm. Unreal."),
    ("Looks even better in person", "The colour is so rich and it holds its shape. Constant compliments."),
    ("Packs tiny", "Squashes into the pocket and lofts back up in seconds. My new travel staple."),
    ("Great fit", "True to size with room for a fleece underneath. Sleeves are the perfect length."),
    ("Worth every dinar", "Quality is on par with brands twice the price. Zips feel bombproof."),
    ("Rain? What rain?", "Got caught in a downpour and stayed bone dry. The hood actually stays put."),
    ("Obsessed with the colour", "Bought one, came back for a second colour a week later. No regrets."),
    ("Super light", "You forget you're wearing it until you step back into the cold."),
    ("Saw it on TikTok, had to buy", "The 3D site sold me and the real thing is even better. Shipping took 4 days."),
    ("Perfect for Erbil winters", "Cold mornings in the mountains, warm afternoons in the city — handles both."),
    ("Runs slightly big", "Size down if you like a fitted look. Otherwise it's perfect."),
    ("My partner stole it", "Bought it for me, now it lives in their wardrobe. Ordering another."),
    ("Insanely soft", "The texture is ridiculous. I wear it around the house all day."),
    ("Details are next level", "Pocket zips, the logo patch, the lining colour — everything feels considered."),
    ("Survived a ski trip", "Five days in the Alps, crashed twice, not a single tear. Washes well too."),
]
