# ESV text for pericopal.app

A small Cloudflare Worker. It holds Crossway's API key and returns the ESV text for Pericopal's own readings, and for one text at a time that someone types into First impressions.

- Cloudflare builds it from this repository whenever it changes. Its settings are in `wrangler.jsonc` at the top of the repository, where Cloudflare looks by default.
- The key is the secret `ESV_API_KEY`, set in the Worker's settings in Cloudflare. Never put it in this repository.
- Typed texts are limited to 10 a minute for one person and 30 for everyone, and to two chapters. The limits are in `wrangler.jsonc`. Without them, typed texts are turned off.
- Open the Worker's address in a browser to check that the key works and how full the shelf is. That page shows no Bible text.
- Crossway doesn't allow AI systems to read the ESV text. When an AI tool works on the site, use `pericopal.app/?sample`, which shows sample lines instead.

## The shelf

`src/shelf.js` keeps one shared copy of the readings people are using, so Crossway is asked once for each text and not once for every visitor. Crossway lets a site keep 500 verses at most, and no more than half of any one book, so the shelf holds:

- **Upcoming:** the readings from today through the coming Sunday and the two weeks after it, soonest first, up to 300 verses. The first visit each day loads them.
- **Recent:** whatever else people open. When room runs out, the text unopened the longest goes first.

A text more than a day old is still sent while a fresh copy is fetched, and is thrown out after a week without one. If the shelf fails, the Worker asks Crossway directly, as it did before. The limits are the constants at the top of the file. The shelf is a Cloudflare Durable Object, set up in `wrangler.jsonc`. It records when a text was last opened, not by whom. Typed texts and the pages below aren't kept.

To empty it, add a second migration to `wrangler.jsonc` that deletes the class. Going back to a version without the shelf needs that too.

## Parallel passages

`/parallels/<slug>/` pages ask this Worker at `/p/<slug>` for the reading, and with `?v=` or `?b=`
for the passages linked to one verse or book. Only passages listed in that page's `data.json`
are served, within 500 verses and half of any book. AI tools testing a page must add `?sample`.
The pages are built by `tools/build_parallels.py`; `parallels/index.json` maps each reading to its page.

The Book of Concord pages (`/concord/<slug>/`, built by `tools/build_concord.py`) ask for the same
reading at `/p/<slug>`, so every reading with one also needs its parallel-passages page.
