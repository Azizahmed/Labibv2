# Labib's computer image as a container (docs/PLAN.md, phase 6.1 and 6.2): the same machine setup.sh makes on a CranL sandbox,
# with Labib's headless core (apps/headless) installed at /opt/labib/headless.
#
# Build from the repository root (the headless core is built from the workspace):
#   docker build -f labib/images/computer/Dockerfile -t labib-computer .
#   docker build -f labib/images/computer/Dockerfile --build-arg WITH_VOXL=0 -t labib-computer .   # without voxl: skips its
#                                                    # Rust compile, which takes many minutes on a small machine
# Run it (the backend gives a real sandbox these; LABIB_CLOUD_CONTROL_TOKEN is the only one required):
#   docker run --rm -it -p 127.0.0.1:3000:3000 -e LABIB_CLOUD_CONTROL_TOKEN=<16+ characters> -e LABIB_CLOUD_PORT=3000 labib-computer

# --- stage 1: the headless core, packed (bin/labib-headless, lib/, node_modules with Cua and the ACP adapters)
FROM node:22-trixie-slim AS headless
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 CI=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && node apps/headless/scripts/pack.mjs --out /out --install

# --- stage 2: the network hold's egress (labib/vmd/crates/labib-egress), one small static-ish binary, and the rules it reads
# (labib/packages/outward/net-rules.json, built into it and also installed beside it)
FROM rust:1-bookworm AS egress
WORKDIR /repo
COPY labib/vmd labib/vmd
COPY labib/packages/outward/net-rules.json labib/packages/outward/net-rules.json
RUN cd labib/vmd && cargo build --locked --release -p labib-egress \
 && install -D -m 0755 target/release/labib-egress /out/labib-egress \
 && install -m 0644 /repo/labib/packages/outward/net-rules.json /out/net-rules.json

# --- stage 3: Weavon (MIT; github.com/weavon/weavon), the Markdown to Word and PowerPoint converter labib-doc runs. A pinned
# release whose SHA-256 is checked here, never a script piped to a shell, used unmodified: Labib's add-on (a Lua filter and
# an XML post-processor in labib/packages/doc-output) fixes its Arabic direction. Its own PDF engine is not used; it lays
# Arabic out left to right (builds/2026-12-06-weavon-spike/REPORT.md). Linux x86_64 and arm64 builds exist. To update it,
# change the version and both hashes here and run doc-output's golden test (labib/packages/doc-output/README.md).
FROM debian:trixie-slim AS weavon
ARG TARGETARCH
ARG WEAVON_VERSION=0.3.1
ARG WEAVON_SHA256_AMD64=737de0503131d3741b324823d593f6bfe07a8b92a99a1b6a376ef54831aaba6e
ARG WEAVON_SHA256_ARM64=7104322b87b79f492a3fc16bef8c2ebb1e57dfe3acc389c13b244eb2d8d872c6
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl >/dev/null
RUN set -eu; \
    # BuildKit sets TARGETARCH; without it (the old builder), this machine's own: an ARM64 host must not get the x86_64 build
    case "${TARGETARCH:-$(dpkg --print-architecture)}" in \
      amd64) triple=x86_64-unknown-linux-gnu; sum="$WEAVON_SHA256_AMD64" ;; \
      arm64) triple=aarch64-unknown-linux-gnu; sum="$WEAVON_SHA256_ARM64" ;; \
      *) echo "no Weavon build for ${TARGETARCH:-$(dpkg --print-architecture)}" >&2; exit 1 ;; \
    esac; \
    name="weavon-v${WEAVON_VERSION}-${triple}"; \
    curl -fsSL --proto '=https' --tlsv1.2 -o "/tmp/$name.tar.gz" "https://github.com/weavon/weavon/releases/download/v${WEAVON_VERSION}/$name.tar.gz"; \
    echo "$sum  /tmp/$name.tar.gz" | sha256sum -c -; \
    mkdir -p /tmp/weavon && tar -xzf "/tmp/$name.tar.gz" -C /tmp/weavon; \
    install -D -m 0755 "/tmp/weavon/$name/weavon" /out/weavon; \
    install -m 0644 "/tmp/weavon/$name/LICENSE-MIT" "/tmp/weavon/$name/THIRD_PARTY_NOTICES.md" /out/; \
    /out/weavon --version

# --- stage 4: the machine
FROM debian:trixie-slim
ARG WITH_VOXL=1
# voxl's compile jobs (empty: one per core); 1 on a small host that runs other services keeps the build's memory low
ARG LABIB_CARGO_JOBS=
COPY labib/images/computer/setup.sh labib/images/computer/labib-computer labib/images/computer/labib-net-rules /opt/labib-setup/
RUN /opt/labib-setup/setup.sh $([ "$WITH_VOXL" = 1 ] || echo --no-voxl) && rm -rf /var/lib/apt/lists/* /root/.cargo/registry /root/.rustup
# Chromium is Debian's `chromium`, which setup.sh installs for the desktop: there is no second browser. The agents' page
# tools (web_open, web_read…: labib/packages/webmcp/src/cdp.ts, which looks for /usr/bin/chromium first) start the same
# program without a window, as the agents' user, with a profile of its own. The build stops here if it is ever missing.
RUN test -x /usr/bin/chromium && chromium --version
# labib-vm-guest comes with the local computer (phase 7); the headless core is here
COPY --from=headless /out /opt/labib/headless
# the network hold (docs/design/network-hold.md): the egress runs as labib-net; labib-computer start writes the rules and
# turns the hold on only after its self-test passes, which needs gVisor's NET_ADMIN and NET_RAW (hostd gives them under runsc)
COPY --from=egress /out/labib-egress /opt/labib/bin/labib-egress
COPY --from=egress /out/net-rules.json /opt/labib/net-rules.json
# documents: `labib-doc <input.md> --to docx|pdf|pptx|html [--lang ar|en]` and `labib-doc read <file>`
# (labib/packages/doc-output), for the agents (user labib), offline. Weavon writes the Word file with Labib's Arabic or
# English reference document, the deck, or the web page (templates/labib.html), with Labib's direction filter (filters/)
# and post-processor (src/ooxml.mjs), and reads Word, PowerPoint and Excel files through filters/labib-read.lua into
# Markdown. `read` refuses PDFs (Weavon reverses their Arabic): poppler-utils' `pdftotext` reads them instead, for the
# agents' reference files (labib/packages/knowledge, whose golden test checks its Arabic comes out in reading order) and
# as `read`'s suggestion. poppler-utils is GPL: it is in this image only, never the desktop app. LibreOffice Writer, without a GUI
# and without recommends, prints it to PDF (HarfBuzz shapes the Arabic). The fonts are Debian's Noto (setup.sh installs
# fonts-noto-core: Noto Naskh Arabic, Noto Sans Arabic, Noto Sans, Noto Serif, Noto Sans Mono), named here so they stay.
RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends libreoffice-writer-nogui fonts-noto-core poppler-utils >/dev/null \
 && rm -rf /var/lib/apt/lists/* \
 && soffice --version \
 && pdftotext -v 2>&1 | head -1
COPY --from=weavon /out/ /opt/labib/weavon/
COPY labib/packages/doc-output/bin/labib-doc.mjs /opt/labib/doc/bin/
COPY labib/packages/doc-output/src/cli.mjs labib/packages/doc-output/src/business.mjs labib/packages/doc-output/src/ooxml.mjs labib/packages/doc-output/src/zip.mjs /opt/labib/doc/src/
COPY labib/packages/doc-output/filters/labib-direction.lua labib/packages/doc-output/filters/labib-html.lua labib/packages/doc-output/filters/labib-read.lua /opt/labib/doc/filters/
COPY labib/packages/doc-output/templates/labib.html /opt/labib/doc/templates/
COPY labib/packages/doc-output/reference/labib-ar.docx labib/packages/doc-output/reference/labib-en.docx /opt/labib/doc/reference/
RUN ln -sf /opt/labib/weavon/weavon /usr/local/bin/weavon \
 && chmod 0755 /opt/labib/doc/bin/labib-doc.mjs \
 && ln -sf /opt/labib/doc/bin/labib-doc.mjs /usr/local/bin/labib-doc \
 && labib-doc --help >/dev/null
ENV LABIB_VOXL_PORT=7900
EXPOSE 7900 3000
# start needs root once (folders, owners, each service's user); what stays in the foreground then is not root
# (labib-computer follow). A USER line isn't possible: the start itself must hand out the users.
CMD ["bash", "-c", "labib-computer start && exec labib-computer follow"]
