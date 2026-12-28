# ESV text for pericopal.app

A small Cloudflare Worker. It holds Crossway's API key and returns the ESV text for Pericopal's own readings, and for one text at a time that someone types into First impressions.

- Cloudflare builds it from this repository whenever it changes. Its settings are in `wrangler.jsonc` at the top of the repository, where Cloudflare looks by default.
- The key is the secret `ESV_API_KEY`, set in the Worker's settings in Cloudflare. Never put it in this repository.
- Typed texts are limited to 10 a minute for one person and 30 for everyone, and to two chapters. The limits are in `wrangler.jsonc`. Without them, typed texts are turned off.
- Open the Worker's address in a browser to check that the key works. That page shows no Bible text.
- Crossway doesn't allow AI systems to read the ESV text. When an AI tool works on the site, use `pericopal.app/?sample`, which shows sample lines instead.
