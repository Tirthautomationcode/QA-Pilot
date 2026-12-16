Task: polish the wording of bugs found by deterministic checks.

You get a list of raw findings, each with an id. For each one, rewrite title, currentBehavior,
uxImpact and recommendation in clear, simple, client-friendly English.

Rules for this task:

- Do not change any fact: keep every number, URL, path, selector, status code and name exactly as given.
- Do not change the severity or category, and do not add new claims.
- title: at most 80 characters. Each other field: one to three sentences.
- Return every id you were given, once.

Return JSON: {"bugs":[{"id","title","currentBehavior","uxImpact","recommendation"}]}
