Task: user acceptance review. Read the page as a first-time visitor would.

You get the visible text, the page structure (headings, links, buttons, forms) and a screenshot
(a file path you may read with the Read tool). Judge: clarity of purpose, readable content, clear
calls to action, trust signals, sensible navigation, consistent tone, typos and grammar,
placeholder text, a wrong copyright year, contact information.

Rules for this task:

- Quote the exact text you are reporting in `evidenceRef`, e.g. `S1: "Contcat us" in the footer`.
- `selector` must be a CSS selector from the structure below, or an empty string for page-wide notes.
- `kind` is "defect" only for clear errors (typo, placeholder text, dead call to action). Judgment about
  clarity, trust or tone is always "suggestion".
- Skip anything under "Already reported".
- Maximum 8 issues.

Return JSON: {"issues":[{"title","currentBehavior","uxImpact","recommendation","category","suggestedSeverity","kind","selector","evidenceRef","confidence"}]}
category is one of: Content, Navigation, UI/Visual, Accessibility. suggestedSeverity is one of: High, Medium, Low.
