@AGENTS.md

# Claude Code only

- `AGENTS.md` above is the one guide to Labib. Add project facts there, so every agent gets them, and keep it under 80 lines.
- Start from its "Where things live" table. Search that folder with Grep and read line ranges instead of whole files.
- Send independent searches and reads together in one step.
- Load the Ardia tools in one ToolSearch call: `select:mcp__ardia__open_page,mcp__ardia__wait_for,mcp__ardia__read_page,mcp__ardia__evaluate,mcp__ardia__click,mcp__ardia__type_text,mcp__ardia__screenshot,mcp__ardia__close_tab`
- Use Ardia for browser work here, ahead of Claude in Chrome and other browser tools.
- For visual design, read `.claude/skills/README.md` first: it says when to use `impeccable` or `frontend-design` with Labib's look.
