# All chat models plan
- Write red tests for cross-provider catalogue, non-chat/maintenance exclusion, fair rotation, cooldown, free fallback, Sorani validation and attribution.
- Add D1 model statistics and nullable model_id attribution; never infer historical models.
- Replace fixed GPT/Claude eligibility with validated live catalogue; bounded reasoning timeout, one fallback, persist measured attempts and validity.
- Provide private Kurdish model catalogue/status button and authenticated metadata endpoint. No inference during catalogue health probe.
- Run existing tests, CI, merge, additive migration and exact worker deployment; verify authenticated actual live catalogue, not paid test calls.
