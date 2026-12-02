# Questions for Capy

Written 2 December 2026 for the addendum at `docs/LAUNCH-PLAN-ADDENDUM.md`. Each question is one
decision only the owner can make, with a recommendation. Nothing here blocks a chunk that is already
running; each names the step that waits for the answer.

---

## 1. Does inline edit take ⌘K?

**The decision.** Inline edit in the editor wants ⌘K. ⌘K opens Kepler's command palette today, and
every existing user has learned that binding.

- **Option A (recommended): move the palette to ⌘⇧P**, as Cursor does, and give ⌘K to inline edit.
  This matches the product a Cursor user is coming from, and the palette is still one keystroke away.
- **Option B: keep ⌘K for the palette** and give inline edit ⌘I. Nothing is relearned, and inline
  edit is one keystroke further from the muscle memory a Cursor user brings.

**Blocks.** `K24.9` and `K24.10`. K24.9 (inline edit itself) can be built on either binding; K24.10
(the move) is conditional.

**Recommendation.** Option A. A Cursor user's hand already goes to ⌘K for an edit, and the palette
loses nothing by moving.

---

## 2. Which comes first if K23 has to be cut: MCP or Git?

`docs/GAP-AUDIT.md` recommends Git first, then MCP; the Gemini research recommends MCP first, because
one MCP client reaches the ROS, MuJoCo and Hugging Face servers for free. The addendum follows the
research and puts **MCP first** (`K23.1`–`K23.9`), then Git (`K23.10`–`K23.17`).

**Blocks.** Nothing yet — both are in the beta cut and in that order. If the owner prefers Git first,
the order changes and no step changes content.

**Recommendation.** Keep MCP first: a working MCP client is the thing a robotics engineer cannot get
from a plain IDE, and it is also the fastest way to look like a system rather than a viewer.

---

## 3. Is eleven and a half nights acceptable, or is the beta cut six?

The addendum totals **146 steps and about 11.5 nights**; the beta cut in §15 is about **8 nights**.
If the owner wants six, the cut is all of K23 and K24 — the product would look like Cursor and behave
like a viewer.

**Blocks.** Nothing: the plan is written so the cut can be taken at any chunk boundary.

**Recommendation.** Take the 8-night beta cut, and carry the rest as `later`.
