---
name: web_search
description: Searches the web for one idea. args query. Optional region. Only the researcher runs the search. The main agent delegates it.
version: 1.0.0
---

args query. Optional region is a country code such as us or se, or a language and country such as en-US. Leave region out to search this server's country. Write the query as in a normal search box. Returns a title, link, and snippet. Then read a result with fetch_url.

If the search is empty, try one other query. If the search provider rejected the request, end the run. Do not call another tool. Do not fetch pages, rewrite the query, or log research. Reply with that failure so the main agent hears it. If the results page could not be read, stop. Do not call web_search again this turn.

Only the researcher runs this. The main agent delegates the search and does not say it cannot look something up.
