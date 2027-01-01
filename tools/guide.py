"""The page around each guide Pericopal makes for a reading. Used by build_parallels.py and build_concord.py."""
import html, os, re

SHARED = 1  # the version of guide.css and guide.js; raise it when either changes
ICON = '<button type="button" class="icon" id="{id}" aria-label="{label}" title="{label}"{more}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="{d}"/></svg></button>'
IMAGE = ICON.format(id="image", label="Save as an image", more=" hidden", d="M4 5h16v14H4zM4 16.5l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9h.01")
SHARE = ICON.format(id="share", label="Share", more="", d="M12 15V3.5M8 7.5l4-4 4 4M8.5 10.5h-3v10h13v-10h-3")

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self' https://pericopal-esv.joelwerner10.workers.dev; base-uri 'none'; form-action 'none'">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:site_name" content="Pericopal">
<meta property="og:url" content="https://pericopal.app/{kind}/{slug}/">
<meta property="og:image" content="https://pericopal.app/avatar.png">
<meta name="theme-color" content="">
<script src="/theme.js?v=1"></script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/design.css?v=4">
<link rel="stylesheet" href="/guide.css?v={shared}">
<link rel="stylesheet" href="/{kind}/{kind}.css?v={version}">
<script src="/guide.js?v={shared}" defer></script>
<script src="/{kind}/{kind}.js?v={version}" defer></script>
</head>
<body>
<div id="app">
<header>
<div class="tools"><a class="back" id="back" href="/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg><span id="backTo">Back</span></a>{tools}</div>
<div class="name"><a class="mark" href="/" aria-label="Pericopal"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M0 50 C0 .7 .7 0 50 0 S100 .7 100 50 99.3 100 50 100 0 99.3 0 50 Z" fill="#f3efe6" stroke="#ddd6c8" stroke-width="1.2"/><path d="M40 23.5 H55 A13.5 13.5 0 0 1 55 50.5 H40" fill="none" stroke="#2f4a8a" stroke-width="11"/><polygon points="34.25,19.25 43.75,19.25 43.75,82 39,76.5 34.25,82" fill="#c9a23a" stroke="#2f4a8a" stroke-width="2.5"/></svg></a><h1><span id="head">{ref}</span><span id="sub">{sub}</span></h1></div>
</header>
{main}
</div>
<dialog id="sheet"></dialog>
<noscript><p>This page needs JavaScript.</p></noscript>
</body>
</html>
"""

def slug(ref):
    return re.sub(r"[^a-z0-9]+", "-", ref.replace("–", "-").lower()).strip("-")

def write(folder, kind, version, ref, title, desc, sub, main, tools=SHARE):
    safe = {k: html.escape(v) for k, v in dict(title=title, desc=desc, ref=ref, sub=sub).items()}
    with open(os.path.join(folder, "index.html"), "w", encoding="utf8") as f:
        f.write(PAGE.format(kind=kind, version=version, shared=SHARED, slug=slug(ref), main=main, tools=tools, **safe))
