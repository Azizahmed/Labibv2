# The first real move

A checklist for the first time a computer is moved between two real servers. How a move works, and moving everyone off a server:
[README.md](README.md), "Moving computers". So far moves were tried on two test hosts on one PC, never on real servers.

**The backend is never put back to a version from before moves existed once a computer has moved.** That version doesn't know
a moved computer's token: it refuses the computer, which then runs no agents. Something wrong with the backend is mended forward, with a new version.
Before the first move, going back is harmless.

## 1. Update, in this order

| | What | Then check |
|---|---|---|
| 1 | **Backend**: merge and deploy. It makes its table and columns itself | the console's Servers page opens and shows "Move computers between servers"; both servers say "needs a newer hostd" |
| 2 | **The server moved to**: keep the images there now (`for i in hostd computer; do docker tag labib-$i:latest labib-$i:before-moves; done`), then update it, below | `check-computer.sh --run labib-computer:latest` ends in `VERDICT: PASS`; the console no longer says "needs a newer hostd" |
| 3 | **The server moved from**: the same | the same, and the computers on it still open |

A server made with `setup-host.sh` (`oci1`, a new `ovh1`): send this version there (README, "Deploy") and run the same
`setup-host.sh` line again. Tokens, disk and certificates are kept.

`host1`, by hand (README, "Deploy (an Alpine host…)"), from a fresh export in `/srv/labib/ctx`:

```sh
cd /srv/labib/ctx
docker build -f Dockerfile.hostd -t labib-hostd:latest . && docker build -f labib/images/computer/Dockerfile -t labib-computer:latest .
cp -a /etc/nginx/http.d /root/nginx-before-moves && cp /usr/local/bin/labib-nginx-sync /root/labib-nginx-sync-before-moves
apk add ca-certificates
cp labib/hostd/deploy/nginx/labib-computers.conf /etc/nginx/http.d/20-labib-computers.conf      # the name it has there; only one copy of it
install -m 0755 labib/hostd/deploy/labib-nginx-sync /usr/local/bin/ && nginx -t && nginx -s reload && rc-service labib-nginx-sync restart
cp labib/hostd/deploy/compose.yml /srv/labib/hostd-deploy/ && cd /srv/labib/hostd-deploy && docker compose -p labib-hostd up -d   # computers go on running
```

If `nginx -t` fails, put the old file back and stop here: nothing has changed for anyone.

The console shows each server's places. The target needs a free one, and `MAX_CPUS`, `MAX_MEMORY_MB` and `MAX_DISK_GB` of at least the
plan's size (Starter: 2, 4096, 12), or the move is refused. `host1` was set up for one small computer: look before counting on it.

## 2. The test computer

Not the one you work on, and not a tester's.

1. In the console, give a free **Starter** to a second email of your own, on the server to move from.
2. Sign in to it from the desktop app and from a phone. Connect a test Telegram bot, and make a routine that runs every 15 minutes and
   writes the time to a file. Have one short chat with an agent.
3. In its terminal, put down something to compare later:

```sh
mkdir -p ~/move-check && cd ~/move-check
head -c 300M /dev/urandom > big.bin; for i in $(seq 1 2000); do echo "file $i" > "$i.txt"; done; echo مرحبا > "ملف عربي.txt"; ln -s 1.txt link
find . -type f ! -name sums -print0 | sort -z | xargs -0 sha256sum > sums; wc -l < sums      # 2002
```

4. Write down: how many agents, chats and routines it has, and its paired devices.

## 3. Move it

Console, Servers, "Move computers between servers": one computer, the target, type its email. Expect some minutes without it:
the page shows each step. It can be cancelled until it says "Switching over".

## 4. Was anything lost

| Look at | It should |
|---|---|
| the move's line | say "Moved", with how long it was down |
| the target: `docker logs labib-hostd-hostd-1 2>&1 \| grep filled` | say `every file compared` for this computer |
| its terminal: `cd ~/move-check && sha256sum -c --quiet sums && ls \| wc -l` | print no `FAILED`, then `2004` (the files, the link and the list) |
| its agents, chats, routines, paired devices | be what you wrote down; an agent answers without a new sign-in |
| desktop app and phone, both without pairing again | open it (the desktop app may need a restart) |
| the routine's file | have one line every 15 minutes, a gap for the move, and **no time twice** |
| the Telegram bot | answer once |
| both servers: `docker ps --filter name=lc-<id>` | list it on the new one only |
| the old address, `https://<id>.<old server's domain>/api/health` | answer `{"ok":true…}` |
| the operators' mail and the log | have nothing about `move:` |

Look again the next day: it slept, it woke when a phone opened it, and it has a nightly copy.

## 5. Going back

- **During the move**: Cancel. A move that fails goes back by itself, and the operators get an email saying why.
- **After it, and the new server works**: move it back the same way. Nothing is lost.
- **After it, and the new computer is broken**: "Go back to the old copy", within 7 days. What changed since the move is lost.
- **Don't** start the old copy with `docker start`: it isn't the computer any more, and gets no leave to work.
- **The update itself is bad on a server** (nobody has moved yet): put `labib-hostd:before-moves` and the old nginx files back, and `up -d`.

Move testers only after this list has passed, once in the direction they will go. For `oci1`: start by 2027-01-06.
