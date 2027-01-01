# ESV text for pericopal.app

A small Cloudflare Worker. It holds Crossway's API key and returns the ESV text for Pericopal's own readings, and for one text at a time that someone types into First impressions.

- Cloudflare builds it from this repository whenever it changes. Its settings are in `wrangler.jsonc` at the top of the repository, where Cloudflare looks by default.
- The key is the secret `ESV_API_KEY`, set in the Worker's settings in Cloudflare. Never put it in this repository.
- Typed texts are limited to 10 a minute for one person, and to two chapters. The limit is in `wrangler.jsonc`. Without it, typed texts are turned off.
- Open the Worker's address in a browser to check that the key works, how full the shelf is and how much has been asked of Crossway. That page shows no Bible text.
- Crossway doesn't allow AI systems to read the ESV text. When an AI tool works on the site, use `pericopal.app/?sample`, which shows sample lines instead.

## The shelf

`src/shelf.js` keeps one shared copy of the readings people are using, so Crossway is asked once for each text and not once for every visitor. Crossway lets a site keep 500 verses at most, and no more than half of any one book, so the shelf holds:

- **Upcoming:** the readings from today through the coming Sunday and the two weeks after it, soonest first, up to 300 verses. The first visit each day loads them.
- **Recent:** whatever else people open. When room runs out, the text unopened the longest goes first.
- **One page:** the linked passages of the parallel-passages page opened last, if they fit without moving anything opened in the past day. They're the first to go, and never last past the next day.

A text more than a day old is still sent while a fresh copy is fetched, and is thrown out after a week without one. The limits are the constants at the top of the file. The shelf is a Cloudflare Durable Object, set up in `wrangler.jsonc`. It records when a text was last opened, not by whom. Typed texts aren't kept.

To empty it, add a second migration to `wrangler.jsonc` that deletes the class. Going back to a version without the shelf needs that too.

## Everything asked of Crossway

Crossway allows the whole site 60 requests a minute, 1,000 an hour and 5,000 a day. So every request goes through the shelf (`crossway` in `src/shelf.js`), which counts them in one place and stays a little under those limits (`LIMITS`). It remembers the past day's count even when Cloudflare puts it to sleep.

- **The main page's readings come first:** 10 requests a minute, 80 an hour and 400 a day are kept for them.
- **In a rush:** a request waits up to 8 seconds for its turn. If that isn't enough, it isn't sent, and the page shows links to ESV.org in place of the words. The same happens whenever the words can't be had.
- **If Crossway says to wait,** nothing is sent until the time it gives.
- **If the shelf is down,** nothing is counting, so only the main page's readings get through, 10 a minute (`SPARE` in `wrangler.jsonc`).
- **Requests are sent from `Crossway` in `src/crossway.js`, not from the shelf itself.** A Durable Object can have only six requests waiting at a time, for everyone together. Measured on Cloudflare Jan 1, 2027: of 12 sent at once from the shelf, the last six waited for the first six. Sent this way, none did.

The Worker's own address shows `askedOfCrossway`: the past minute, hour and day, and `heldBack`, how many requests from pages weren't sent today. If that's often above 0, the site is outgrowing the limits.

## The shared lists

`src/lists.js` keeps one ready-made copy of each service's resources, saves and recommendations, so a visit takes a handful of requests and not a hundred or more. It's a copy of public records. People's own accounts stay the truth, and if the copy can't be had the page reads them directly.

- **Listening:** it reads Jetstream, the network's feed of changes, for a moment every 20 seconds while people are on the site and every minute otherwise, from a bookmark, so nothing is missed in between. If it's been away longer than Jetstream's 36 hours, it checks everything again.
- **A heads-up:** when someone saves or removes something on Pericopal, their page says which record changed (`POST /changed`). The Worker reads that record from their account and never trusts what the page says about it.
- **Checking:** after 3 am in Detroit it compares the lists with the accounts and the public index: services near today every night, the archive a seventh at a time.
- **Taking a link off:** if Pericopal's account removes someone else's link on Semble, it leaves the list. The hide list in `community.json` still works as before, on the page.

The Worker's own address shows how many services are ready, when it last heard anything, and how much the last nightly check had to put right (`putRight`), which should be 0 or close to it. If it's deaf for 30 minutes it stops answering, and pages go back to reading the accounts. Another Durable Object, `Lists`, set up by the second migration in `wrangler.jsonc`.

## Parallel passages

`/parallels/<slug>/` pages ask this Worker at `/p/<slug>` for the reading, and with `?v=` or `?b=`
for the passages linked to one verse or book. Only passages listed in that page's `data.json`
are served, within 500 verses and half of any book. AI tools testing a page must add `?sample`.
The reading itself comes from the shelf when it's there, and then it isn't counted against the limit
for one person.

The first verse or book someone picks loads the whole page's passages in one request, so later taps
are instant. That fits Crossway's limits on 277 of the 312 pages. On the others it loads what was picked
and the verses nearest it, and asks again for the rest. People asking for the same page at once share
one request. When nobody has asked Crossway for a page in a while, it takes 7 to 18 seconds (half a second to
one and a half after that), so if someone presses Read before it's here, the page also asks for just those passages (`&only`),
which takes one or two. Crossway refuses addresses somewhere between 4,000 and 4,300 characters, so the
questions use the ESV's abbreviations and stop at 3,700.

`/check/<slug>` says whether the reading is on the shelf, and `/check/<slug>?v=3` how that verse's
passages come, with counts and the time it took. Neither shows any Bible text.
The pages are built by `tools/build_parallels.py`; `parallels/index.json` maps each reading to its page.

The Book of Concord pages (`/concord/<slug>/`, built by `tools/build_concord.py`) ask for the same
reading at `/p/<slug>`, so every reading with one also needs its parallel-passages page.
