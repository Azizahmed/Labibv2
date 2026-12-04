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

# --- stage 3: the machine
FROM debian:trixie-slim
ARG WITH_VOXL=1
# voxl's compile jobs (empty: one per core); 1 on a small host that runs other services keeps the build's memory low
ARG LABIB_CARGO_JOBS=
COPY labib/images/computer/setup.sh labib/images/computer/labib-computer labib/images/computer/labib-net-rules /opt/labib-setup/
RUN /opt/labib-setup/setup.sh $([ "$WITH_VOXL" = 1 ] || echo --no-voxl) && rm -rf /var/lib/apt/lists/* /root/.cargo/registry /root/.rustup
# labib-vm-guest comes with the local computer (phase 7); the headless core is here
COPY --from=headless /out /opt/labib/headless
# the network hold (docs/design/network-hold.md): the egress runs as labib-net; labib-computer start writes the rules and
# turns the hold on only after its self-test passes, which needs gVisor's NET_ADMIN and NET_RAW (hostd gives them under runsc)
COPY --from=egress /out/labib-egress /opt/labib/bin/labib-egress
COPY --from=egress /out/net-rules.json /opt/labib/net-rules.json
ENV LABIB_VOXL_PORT=7900
EXPOSE 7900 3000
# start needs root once (folders, owners, each service's user); what stays in the foreground then is not root
# (labib-computer follow). A USER line isn't possible: the start itself must hand out the users.
CMD ["bash", "-c", "labib-computer start && exec labib-computer follow"]
