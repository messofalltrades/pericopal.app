# ESV text for pericopal.app

A small Cloudflare Worker. It holds Crossway's API key and returns the ESV text for Pericopal's own readings, and for one text at a time that someone types into First impressions.

- Cloudflare builds it from this repository whenever it changes. Its settings are in `wrangler.jsonc` at the top of the repository, where Cloudflare looks by default.
- The key is the secret `ESV_API_KEY`, set in the Worker's settings in Cloudflare. Never put it in this repository.
- Typed texts are limited to 10 a minute for one person and 30 for everyone, and to two chapters. The limits are in `wrangler.jsonc`. Without them, typed texts are turned off.
- Open the Worker's address in a browser to check that the key works. That page shows no Bible text.
- Crossway doesn't allow AI systems to read the ESV text. When an AI tool works on the site, use `pericopal.app/?sample`, which shows sample lines instead.

## Parallel passages

`/parallels/<slug>/` pages ask this Worker at `/p/<slug>` for the reading, and with `?v=` or `?b=`
for the passages linked to one verse or book. Only passages listed in that page's `data.json`
are served, within 500 verses and half of any book. AI tools testing a page must add `?sample`.
The pages are built by `tools/build_parallels.py`; `parallels/index.json` maps each reading to its page.

The Book of Concord pages (`/concord/<slug>/`, built by `tools/build_concord.py`) ask for the same
reading at `/p/<slug>`, so every reading with one also needs its parallel-passages page.
