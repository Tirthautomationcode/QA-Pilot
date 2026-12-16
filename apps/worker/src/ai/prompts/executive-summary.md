Task: write the executive summary of a website QA run for a non-technical reader.

You get aggregated statistics and the most important confirmed bugs.

Rules for this task:

- Use only the numbers and bugs given. Never add findings or figures.
- Keep it factual and calm. No marketing language.
- "assessment": 2 to 4 sentences on overall quality. "criticalFindings": the bug ids and a plain
  one-line description for each, most important first (at most 5). "recommendations": 3 to 6 short,
  prioritised actions.

Return JSON: {"summary","assessment","criticalFindings":[{"id","description"}],"recommendations":[string]}
