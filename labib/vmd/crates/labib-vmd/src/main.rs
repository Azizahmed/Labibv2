// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! `labib-vmd --data <folder> [--fake]`: JSON-RPC 2.0 on stdin and stdout,
//! diagnostics on stderr. See `labib/vmd/README.md`.

use labib_vmd::rpc::Out;
use labib_vmd::server::Server;
use labib_vmd::{Config, build, serve};
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

const USAGE: &str = "usage: labib-vmd --data <folder> [--fake] [--fake-boot-ms <n>] [--fake-mirror <host:port>] [--door-wait-s <n>]\n\
JSON-RPC 2.0 over stdin and stdout (newline-delimited); see labib/vmd/README.md.\n\
Environment: LABIB_VMD_DATA, LABIB_VMD_FAKE=1, LABIB_CLOUD_HYPERVISOR, LABIB_VM_FIRMWARE, LABIB_VM_GUEST, LABIB_VM_IMAGE, LABIB_VZ (macOS: the labib-vz helper).";

fn parse_args() -> Result<Config, String> {
    let mut data: Option<PathBuf> = std::env::var_os("LABIB_VMD_DATA").map(PathBuf::from);
    let mut fake = std::env::var("LABIB_VMD_FAKE").as_deref() == Ok("1");
    let mut boot_ms = 100u64;
    let mut mirror = None;
    let mut door_wait = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let mut value = |name: &str| args.next().ok_or_else(|| format!("{name} needs a value"));
        match arg.as_str() {
            "--data" => data = Some(PathBuf::from(value("--data")?)),
            "--fake" => fake = true,
            "--fake-boot-ms" => {
                boot_ms = value("--fake-boot-ms")?
                    .parse()
                    .map_err(|_| "--fake-boot-ms is a number".to_string())?;
            }
            "--fake-mirror" => {
                let v = value("--fake-mirror")?;
                let (host, port) = v
                    .rsplit_once(':')
                    .and_then(|(h, p)| Some((h.to_string(), p.parse::<u16>().ok()?)))
                    .ok_or_else(|| "--fake-mirror is host:port".to_string())?;
                mirror = Some((host, port));
            }
            "--door-wait-s" => {
                let n: u64 = value("--door-wait-s")?
                    .parse()
                    .map_err(|_| "--door-wait-s is a number".to_string())?;
                door_wait = Some(Duration::from_secs(n));
            }
            "-h" | "--help" => {
                println!("{USAGE}");
                std::process::exit(0);
            }
            other => return Err(format!("unknown option {other}")),
        }
    }
    let data = data.ok_or("--data <folder> is needed")?;
    let mut config = Config::new(data);
    config.fake = fake;
    config.fake_boot = Duration::from_millis(boot_ms);
    config.fake_mirror = mirror;
    if let Some(w) = door_wait {
        config.door_wait = w;
    }
    Ok(config)
}

fn main() {
    let config = match parse_args() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("labib-vmd: {e}\n{USAGE}");
            std::process::exit(2);
        }
    };
    let (computer, info, settings_path) = match build(&config) {
        Ok(x) => x,
        Err(e) => {
            eprintln!("labib-vmd: {e}");
            std::process::exit(1);
        }
    };
    eprintln!(
        "labib-vmd {} ({}) ready, data in {}",
        env!("CARGO_PKG_VERSION"),
        info.hypervisor,
        config.data.display()
    );
    // Stdout is JSON-RPC and nothing else.
    let out = Out::new(Box::new(std::io::stdout()));
    let server = Server::new(computer, out.clone(), Some(settings_path), info, config.door_wait);
    let stdin = BufReader::new(std::io::stdin());
    let result = serve(
        stdin,
        out,
        server,
        Arc::new(|| {
            // `shutdown` was answered and the machine stopped.
            std::process::exit(0);
        }),
    );
    if let Err(e) = result {
        eprintln!("labib-vmd: {e}");
        std::process::exit(1);
    }
}
