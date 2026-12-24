# Progress

Current module: 4

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | IN PROGRESS |
| 5 | MCP server | TODO |
| 6 | Genie agent | TODO |
| 7 | Web UI | TODO |
| 8 | Evals | TODO |
| 9 | Memory and tracking | TODO |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

- Module 1 DONE (`4972e82`), Module 2 DONE (`5a84899`), Module 3 DONE (`361659a`, pushed).
- Module 4 IN PROGRESS: `0002_confirmation_budget.sql`, fail-closed diet/allergen/dislikes/budget guardrails in `@twiggy/core`, additive `exclude_allergens` persistence across search/menu/add_to_cart (reset only on order placement), stored preview budget re-checked at `placeOrder`, serial DB test config, and trap tests from `data/intents.json` and injected restaurants.
