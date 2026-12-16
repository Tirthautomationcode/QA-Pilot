Task: plan realistic user journeys through a website from its site map.

You get a list of known pages (url, title, depth) and the main navigation links. Propose 3 to 8
journeys a real visitor would take (for example Home, Services, a service page, Contact).

Rules for this task:

- A journey is an ordered list of 2 to 6 steps. Every step is {"action":"goto"|"click","url":"<url>"}.
- Use only URLs from the site map. Never invent a URL.
- Steps are navigation only. Never plan submitting a form, buying, logging in, or deleting.
- If a journey would naturally end by submitting a form (contact, checkout, sign-up), set
  "endsWithRestrictedAction": true and stop the steps at the page that has the form.

Return JSON: {"journeys":[{"name","goal","steps":[{"action","url"}],"endsWithRestrictedAction"}]}
