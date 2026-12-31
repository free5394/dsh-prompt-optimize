![Prompt Studio workspace preview](./preview.svg)

**Prompt Studio** gives prompt improvement its own place. Open it from the sidebar to write or paste a prompt, choose user or system prompt type and a built-in optimization template, and follow the streamed revision alongside its reasoning. Pick the iteration template above the revision note before continuing. Stop, copy or retry without leaving the workspace.

Every optimization or targeted iteration adds a version to the chain: switch back to any earlier version, hand-edit the current one in place without bumping its number (and reset it in a click), and inspect word/character-level diffs against the original, the previous version, or the generated text. When a chain reaches its limit, copy the effective text into a new chain to keep iterating.

Templates are bilingual and keep your text and iteration feedback as evidence rather than instructions. The main-model icon opens a two-level menu and explicitly selects the host's current model and reasoning effort. Version chains follow "Keep history" into host history storage (up to 100 chains total, ordered by most recently active); turning it off isolates reads and writes in session memory. Restoring from history opens a read-only snapshot until copied as a new chain.

The input area shows a live static precheck badge for length, unbound variables, structure risks and injection/fence risks, and optimized results get a zero-token constraint-diff warning against the original prompt. The Evaluation tab supports prompt-only (5 dimensions) and result (4 dimensions) modes with an independently selectable judge model; reports show a total score, per-dimension bars, focused advice and a degraded diagnostic summary, and flag the report as possibly stale after the text is hand-edited. Version chains and their evaluations follow "Keep history"; turning it off isolates them in session memory. The comparison tab and template library are marked as coming in later releases.

The workspace follows the host's light and dark appearance and the active language.
