# Network hold, phase 3: report

Branch `Azizahmed/nh-level2` from `79999ce`, 2026-12-04. What phase 3 built and how it differs from the design is in
`network-hold.md` §11. This file has the test results and what only the owner can do. Nothing here is live on any
computer.

## What a person gets

On a cloud computer with the network hold on, an agent's write to GitHub, Gmail, Outlook, Slack, Discord, Telegram,
Stripe or X over HTTPS now waits for the countdown like a tool call does: "GitHub · create issue (acme/site)",
"GitHub · push commits (acme/site)", "Gmail · send email". Reads pass with no card. Undo gives the program a `403`
it understands, with the reason in the person's words. Before phase 3, HTTPS to these services passed unheld.

## Results

| Command | Result |
|---|---|
| `(cd labib/vmd && cargo test --locked --no-fail-fast)` | labib-egress 24 passed, labib-netrules 26 passed, every other crate passes; one failure, `labib-vmd` `protocol::screens_give_shots_frames_and_take_input_until_the_person_drives`, which fails the same at `79999ce` (checked in a throwaway worktree; phase 2's report has it too) |
| `cargo clippy --locked -p labib-netrules -p labib-egress --all-targets -- -D warnings` | clean |
| `labib/vmd/crates/labib-egress/it/run.sh` | 122/122 PASS, twice (66 of phase 2 with level 2 off, 56 new); egress 6.2 MB idle, 13.5 MB at 200 connections |
| `cargo fuzz run -O <t>` (RUSTC_BOOTSTRAP=1) | new: `graphql_body` 10,404,874 runs in 60 s, `request_rules` 749,045 runs in 60 s; phase 2's again: `client_hello` 1,318,137, `http_head` 1,586,193, `dns_message` 6,172,503 runs in 20 s each. No crash |
| `pnpm -C labib/packages/outward exec vitest run` | 244 passed |
| `pnpm -C apps/headless exec vitest run` | 103 passed, 1 skipped (in the turbo run; `test/netHold.test.ts` 33 passed alone) |
| `pnpm typecheck` | 33/33 |
| `pnpm exec turbo run test --continue` | only the known failures: desktop `gateway.lan.test.ts`, ui `accounts.test.tsx` ×2; every other package passes, headless e2e included |
| Docker end-to-end (§7 step 4) | not run: needs root to register gVisor's runtime, and this machine's container engine has no DNS for builds; the commands are below |

The integration test (`it/run.sh`, no root: a user, network, mount and PID namespace) runs phase 2's checks with
level 2 off, then turns it on against a fake GitHub and Gmail over HTTPS (`it/upstream.mjs`: HTTP/2 and HTTP/1.1, real
`git http-backend`) whose certificate comes from the test's own authority, never Labib's. It checks:

- the CA files: name constraints listing the hosts, every IP address excluded, path length 0, a week at most, 0644,
  no key; the bundle is the system's plus one;
- HTTP/2 and HTTP/1.1 reads and a GraphQL query pass with no card; an issue, a GraphQL mutation and a Gmail send each
  wait, and Undo answers `403` with `labib-outward: undone` and the words, with nothing reaching the service; after go,
  each reaches it once, as sent;
- curl, Node's `fetch` and Python's `urllib` trust Labib through the session's environment alone;
- `git clone` and `git ls-remote git@github.com:…` pass (the rewrite to HTTPS); `git push` and a push to a `git@`
  address wait, Undo leaves the repository as it was, go pushes the commit;
- `421` for a request naming another host on the connection;
- a program trusting only its own roots refuses the certificate; that session and host then wait whole as level 1, and
  after go reach the service as sent; another session still has level 2;
- SSH to `github.com:22`, after a DNS lookup, waits whole as "Git over SSH · send request (github.com)";
- the person's own HTTPS reaches the service with the service's certificate, unheld;
- the canary (a token in `Authorization` and in bodies, over SMTP, plain HTTP and level 2, and a pushed commit's
  message) is in no egress log, core log, card, core output, session environment or certificate file, while the
  service did receive it;
- the image's start script makes `/run/labib-net` with the certificate, says "level 2 for the listed services", and
  `stop` removes the files.

## Strings

No new words for people in the windows or the phone. The cards reuse the `ACTION_VERBS` and `ACTION_OBJECTS` words in
English and Arabic (checked for "Git over SSH · إرسال طلب (github.com)"); the `403` text is `notRunText`, as in phase 2.
The egress's log and the start script's line are for operators, in English, as before.

## What needs the owner

1. **The privacy paragraph**: `docs/legal/drafts/network-hold-privacy.md` (Arabic and English), marked draft. It goes
   into `privacy.md` only when level 2 ships, after the lawyer's review.
2. **§9.5 narrowed**: git@ remotes are rewritten to HTTPS for GitHub only. GitLab's and Bitbucket's HTTPS has no level 2
   rules, so a rewrite there would let pushes through unheld; their SSH stays and waits whole. Adding their push rules
   would allow the rewrite for them too.
3. **A refusal now includes "finished the handshake, then hung up within 5 s without a request"**, because curl and git
   check the certificate only after the handshake. A program that opens a connection and drops it unused within 5 s
   (rare for API clients) costs one fallback: that session and host wait whole for an hour. It never lets anything
   through unheld.
4. **The Docker end-to-end** below, on a scratch VM, before any computer gets this.
5. **Shipping**: the image and the core change, then a rebuild of a computer, each a separate yes.

## The owner's commands (scratch Linux VM with dockerd, as root; never host1 until the yes)

gVisor as in `network-hold-phase2.md`, then, from a checkout of `Azizahmed/nh-level2`:

```sh
docker build -f labib/images/computer/Dockerfile --build-arg WITH_VOXL=0 -t labib-computer:nh-level2 .
CAPS="--cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add KILL"
# a volume at /data, as on every real computer (gVisor has no POSIX ACLs on one; network-hold-phase2.md, host1 2026-12-05)
docker volume create nh-l2-data
# hostd's kind of network and resolvers under gVisor (network-hold-phase2.md, host1 2026-12-05, second move)
docker network create -o com.docker.network.bridge.enable_icc=false nh-l2-net
NET="--network nh-l2-net --dns 1.1.1.1 --dns 9.9.9.9 -e LABIB_DNS='1.1.1.1 9.9.9.9'"
eval docker run -d --name nh-l2 --runtime=runsc-net $CAPS --cap-add NET_ADMIN --cap-add NET_RAW -v nh-l2-data:/data $NET \
  --security-opt no-new-privileges:true --init -e LABIB_CLOUD_CONTROL_TOKEN=fake-control-token-e2e-0000 labib-computer:nh-level2
sleep 30; docker logs nh-l2 2>&1 | grep 'network hold'   # ... egress self-test passed; level 2 for the listed services)
docker logs nh-l2 2>&1 | grep '^data:'                   # data: no ACLs on /data (a gVisor volume): ... by group labib ...
# names resolve for the person and for an agent session (through the egress); the start log says which resolvers
docker logs nh-l2 2>&1 | grep '^dns:'   # dns: 1.1.1.1 9.9.9.9 (LABIB_DNS, from labib-hostd)
docker exec nh-l2 setpriv --reuid=labib --regid=labib --groups=labib getent hosts api.github.com      # an address
docker exec nh-l2 setpriv --reuid=labib --regid=labib-n03 --groups=labib getent hosts api.github.com  # an address
# every agents' folder is setgid, and a file the core makes after the start is the agents' to write (the access table)
docker exec nh-l2 find /data/home /data/workspace -xdev -type d ! -perm -2000 ! -path /data/home/.gnupg/private-keys-v1.d   # nothing (gpg-agent resets its own folder's mode)
docker exec nh-l2 labib-computer as-core sh -c 'mkdir -p /data/workspace/e2e && echo core > /data/workspace/e2e/made-later.json'
docker exec nh-l2 stat -c '%U:%G %A' /data/workspace/e2e /data/workspace/e2e/made-later.json   # labib-core:labib drwxrwsr-x, -rw-rw-r--
docker exec nh-l2 setpriv --reuid=labib --regid=labib-n03 --groups=labib sh -c 'echo s >> /data/workspace/e2e/made-later.json && echo writable'   # writable
docker exec nh-l2 rm -r /data/workspace/e2e
docker exec nh-l2 curl -s http://127.0.0.1:3199/health    # "level2":true
docker exec nh-l2 openssl x509 -in /run/labib-net/ca.pem -noout -enddate -ext nameConstraints   # a week, the hosts, no IPs
docker exec nh-l2 sh -c 'grep -l "PRIVATE KEY" /run/labib-net/* || echo no key'
S='setpriv --reuid=labib --regid=labib-n00 --groups=labib env CURL_CA_BUNDLE=/run/labib-net/bundle.pem'
# a session's read passes with Labib's certificate; its write, with no chat behind the group, is refused and sends nothing
docker exec nh-l2 $S curl -s -o /dev/null -w '%{http_code}\n' https://api.github.com/zen                                # 200
docker exec nh-l2 $S curl -s -i -X POST https://api.github.com/repos/octocat/hello-world/issues -d '{}' | grep -i labib-outward   # unattributed
# a program that trusts only the real roots falls back: refused once, then held whole
docker exec nh-l2 setpriv --reuid=labib --regid=labib-n01 --groups=labib curl -s -o /dev/null -w '%{http_code}\n' https://api.github.com/zen   # 000
docker exec nh-l2 grep fallback /var/log/labib/egress.log                                                              # fallback labib-n01 github: ...
# the person's own traffic is never read
docker exec nh-l2 setpriv --reuid=labib --regid=labib --groups=labib curl -s -o /dev/null -w '%{http_code}\n' https://api.github.com/zen       # 200
docker rm -f nh-l2 && docker volume rm nh-l2-data && docker network rm nh-l2-net
```

## Next step

Run the commands above on a scratch VM; if the health says `"level2":true`, the session's read is `200` and its
write says `unattributed`, phase 3 is ready to go with phase 2 to host1 when the owner says yes.
