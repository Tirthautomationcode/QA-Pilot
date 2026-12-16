Task: visual review of one web page.

You get a screenshot (a file path you may read with the Read tool) and a summary of the page's DOM
and computed styles. Look for visual defects a user would notice: misalignment, broken spacing,
overlapping or clipped content, distorted images, inconsistent components, large unwanted
whitespace, unreadable text.

Rules for this task:

- `selector` must be a CSS selector that appears in the DOM summary below. Never invent one.
- `kind` is "defect" for something clearly broken, "suggestion" for polish or preference.
- Skip anything the deterministic checks already listed under "Already reported".
- Maximum 8 issues.

Return JSON: {"issues":[{"title","currentBehavior","uxImpact","recommendation","category","suggestedSeverity","kind","selector","evidenceRef","confidence"}]}
category is one of: UI/Visual, Responsive, Content, Accessibility, Navigation. suggestedSeverity is one of: High, Medium, Low.
evidenceRef is the screenshot id given below plus a short region description, e.g. "S1: top-right of the header".
