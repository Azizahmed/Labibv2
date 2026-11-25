# Labib's computer image as a container (docs/PLAN.md, phase 6.1): the same machine setup.sh makes on a CranL sandbox.
#   docker build -t labib-computer labib/images/computer
#   docker run --rm -it -p 127.0.0.1:7900:7900 labib-computer
FROM debian:trixie-slim
COPY setup.sh labib-computer /opt/labib-setup/
RUN /opt/labib-setup/setup.sh && rm -rf /var/lib/apt/lists/* /root/.cargo/registry /root/.rustup
# the headless core and labib-vm-guest are copied in by the release build (apps/headless, labib/vmd) when present
ENV LABIB_VOXL_PORT=7900
EXPOSE 7900
CMD ["bash", "-c", "labib-computer start && tail -F /var/log/labib/*.log"]
