// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! Labib's helper inside the agents' computer (`docs/contracts/computer.md`
//! §3). The library is the protocol the host and the helper share
//! ([`proto`]); the binary (`src/main.rs`) is the helper itself, a static
//! musl service started by systemd in the machine.

pub mod proto;
pub mod vsock;
