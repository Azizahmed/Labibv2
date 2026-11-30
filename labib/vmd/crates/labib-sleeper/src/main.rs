//! `labib-sleeper --plan <wake-plan.json> [--unlink-self]`
//!
//! Started by Labib as it goes to rest (labib/packages/hibernate). `--unlink-self`: this program is a copy Labib made
//! outside the AppImage's mount (which goes away when Labib quits); the copy is removed at once, the running program
//! stays, so nothing is left behind.

use std::path::PathBuf;
use std::process::ExitCode;

use labib_sleeper::{log, run, Outcome, Plan};

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let mut plan_path: Option<PathBuf> = None;
    let mut unlink = false;
    while let Some(a) = args.next() {
        match a.as_str() {
            "--plan" => plan_path = args.next().map(PathBuf::from),
            "--unlink-self" => unlink = true,
            "--version" => { println!("labib-sleeper {}", env!("CARGO_PKG_VERSION")); return ExitCode::SUCCESS; }
            _ => { eprintln!("usage: labib-sleeper --plan <wake-plan.json> [--unlink-self]"); return ExitCode::from(2); }
        }
    }
    let Some(plan_path) = plan_path else { eprintln!("labib-sleeper: --plan is required"); return ExitCode::from(2) };
    if unlink {
        if let Ok(exe) = std::env::current_exe() { let _ = std::fs::remove_file(exe); }
    }
    // not in a folder that may go away (the AppImage's mount)
    let _ = std::env::set_current_dir("/");
    let plan = match Plan::read(&plan_path) {
        Ok(p) => p,
        Err(e) => { eprintln!("labib-sleeper: {e}"); let _ = std::fs::remove_file(&plan_path); return ExitCode::from(1); }
    };
    let outcome = run(plan, Some(&plan_path));
    log(&format!("done: {outcome:?}"));
    // the watching threads are blocked in I/O: the process ends without waiting for them
    std::process::exit(match outcome { Outcome::Woke(_, Some(_)) | Outcome::Exited(_) => 0, Outcome::Woke(_, None) => 1 })
}
