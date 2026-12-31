# What Labib needs from Jadawel (stage 4)

Checked on 2026-12-31 against a local copy of Jadawel (image jadawel-r/all:s26b) and the code in origin/main (c789d5cd).
Labib works without 1 to 6: each removes a step or a dead end for the person. 7 is a fault that closes finished apps.

2, 3, 4 (for apps made through Labib) and 7 are done on Jadawel's branch `feat/labib-one-account` (2026-12-31): one press
connects Labib to a workspace of its own, with building allowed, and the apps it makes open without an approval.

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

4. **Approve on the app's own page.** A person who opens an app for the first time sees "waiting for approval" and has to
   go to the table view, approve there and come back. Showing the same review panel (`PageAppApprovalPanel.vue`) above
   the page at `/page/<id>`, for someone who may approve, makes it one step. Until then Labib's opening on the page says
   what to press.

5. **Say what `--jd-brand-ink` is for in the kit's guide** (`kit_guide.py`, "Making it good"). A real agent read it as
   "text on the brand colour" and set it to white, so the chosen menu entry was white on pale green. One line is enough:
   "`--jd-brand-ink` is text on `--jd-brand-soft`; `--jd-on-brand` is text on `--jd-brand`." `--jd-on-brand` is not in the
   guide's list at all.

6. **Optional: Labib beside Jadawel's logo in the page's bar.** The bar of `/page/<id>` is Jadawel's own and a page can't
   write in it. For a page made through Labib's connection, "Made with Labib" there would be stronger than the line
   inside the page.

7. **Removing a connection must not close the apps it made.** Fixed on Jadawel's branch `feat/labib-one-account`
   (2026-12-31), not live yet. Seen on the live site on 2026-12-31:
   the "Labib" connection was removed in Jadawel's settings (MCP server, Disconnect), and three seconds later the app it
   had made answered 423, "temporarily unavailable until its protected artifact is approved". No field was protected. The
   tables and rows are untouched, but nobody can open the app, and there is nothing to approve.
   - Why: deleting the connection deletes its drafts and approvals and empties `HtmlPageArtifactState.endpoint`
     (SET_NULL). `_runtime_access` in `backend/src/arabase/mcp/protection/artifact_boundary.py` then finds no endpoint
     and blocks the page. By the code this is true for every AI app that makes pages, not only Labib.
   - A person can't repair it by editing the page: `human_page_update_as_artifact` returns early when there is no
     endpoint, so the state stays empty. By the code, an AI app that connects again and saves the page's HTML again
     does repair it (`submit_mcp_page_change` sets the endpoint). This was not tried.
   - Suggestion: remember on the state whether the page had protected output when its connection went. If it had none,
     keep it open. If it had some, keep it closed, and let someone who may edit the page review it and open it again.
   - Also: the question before Disconnect (`mcpConnections.disconnectQuestion`) says only that the app loses access.
     Until this is fixed it should say that the pages it made will stop opening.
   - Disconnect inside Labib does not cause this: Labib only forgets its own sign-in and leaves the connection in Jadawel.
