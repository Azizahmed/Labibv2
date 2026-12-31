# What Labib needs from Jadawel (stage 4)

Checked on 2026-12-31 against a local copy of Jadawel (image jadawel-r/all:s26b) and the code in origin/main (c789d5cd).
Labib works without these. Each one removes a step or a dead end for the person.

1. **Let an AI app create a database.** `create_database` exists but has `enabled = False`
   (backend/src/jadawel/contrib/database/mcp/table/tools.py). In a workspace with no database, an agent can't make
   anything until the person adds one by hand. The comment beside its registration says it waits for people to be able
   to choose tools; the approval page now lets them. `create_fields` (fields/tools.py) is off for the same reason:
   without it an agent can't add a field to a table it already made.

2. **Offer "can build" on the approval page when the app asks for it.** A new connection starts with reading only
   (`startWith` in web-frontend/modules/arabase/pages/mcpAuthorize.vue). Someone who came from Labib to make an app and
   just presses Allow gets an agent that can't. Suggestion: a scope or a request hint such as `mcp:build`, for which the
   page shows "This app asks to make tables and pages" with those groups ready to turn on in one press. The person
   still decides, and nothing is on without their press.

3. **Say which workspace was chosen.** Add `workspace: {"id": …, "name": "…"}` to the answer of `/oauth/token/`, on the
   first exchange and on each refresh. Labib already reads `workspace.name` and shows "Workspace: …". Until then it can
   only say "Connected".
