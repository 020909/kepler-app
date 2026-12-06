# Launch polish plan (6 Dec 2026)

Owner's call: freeze features, make the launch screens flawless, then polish everything else; run the real Kaggle sweep; the marketing site (waitlist → full company site with privacy, terms, careers) comes after, once the app is ready; the first real user comes after that.

## Bar

Home (owner: 10/10) and Antigravity's live values: one 832 px reading column where a page is text; titles 18/28 weight 450; sections 16/24 with a 12/16 grey line; rows 14/20 with a 12/16 grey second line; 24 px card radius on #131317; pills 28–32 px; hover 120 ms on the house curve; one line on screen, the sentence on hover; no debug text; every state designed (loading, empty, error, partial).

## Order

1. **Measure** Antigravity again where the launch screens have no measured counterpart: list rows with hover and selection, a card with media, a chart-like panel, the segmented control's motion.
2. **Data, the bad-episode list** (moment 1): rows that read like Antigravity's list, the flag as the row's second line with its second ("Jerky at 2.6 s"), hover shows the jump, worst first by default, the quality summary as one sentence.
3. **Visualise at the second** (moment 1, landing): the episode, its task, the camera and the playhead arrive together; a short line saying why we are here ("Jerky at 2.6 s"), so the jump explains itself.
4. **Comparison wall** (moment 2): a designed panel, not a grid of tiles: the verdict above, two clear columns with counts, pairs that play together, readable labels, a quiet empty state.
5. **Result image** (moment 2/share): typography and spacing to Home's level; a clear verdict; frames with outcome marks.
6. **Loss chart** (moment 3): axes and step labels, success as a band, the two markers labelled on the chart, hover per checkpoint; fed by the real sweep when Kaggle finishes.
7. **First launch question**: the pills, the order, the found-on-disk hint.
8. **Everything else**, screen by screen against Home: Evaluate list and result, Train, Settings, Code, Project, Record, Replay, Agent pane, light theme, both sizes.

Each step: capture before, change, capture after, contact sheet, gate, commit, push.

## Log

(time · step · what changed · commit)
- 6 Dec · 2 Data list · opens on its verdict, worst first; a flagged row opens its moment; Visualise says why · bd6269cb0
- 6 Dec · 4 Comparison wall · a designed panel: legend, counted columns, frames instead of black, "N more" · e418ac103
- 6 Dec · 5 Result image · interval bars per model, square frames with pass/fail marks (up to three failures first), real minus signs · 62e58d11f
- 6 Dec · 6 Loss chart · axes, step labels (2k, 30k), 95% band, "keep" and "loss ↓ success ↓" on the chart, hover per checkpoint, section-size headline · 8e45a3fb6
- 6 Dec · 7 First launch · the stack question leads (24/32), pills say "found" for what the scan saw, found list as a section, unsigned note a footer line · 50db016e9
- 6 Dec · Kaggle sweep (diffusion_pusht fine-tune on lerobot/pusht, 2000 steps, checkpoint every 400) · accepted 00:18 UTC; Kaggle itself still reports "queued" (no free T4) after 2 h; left running
