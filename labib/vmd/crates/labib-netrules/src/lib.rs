// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

//! What the network hold reads (`docs/design/network-hold.md`), in one crate
//! for both of its front ends: `labib-egress` inside the cloud computer and,
//! from phase 4, the local computer's door (`labib-vm`'s `door.rs`, which
//! already takes its host reader from here).
//!
//! - [`host`]: one plain host name or address, read strictly, and whether an
//!   address is this computer or its network.
//! - [`rules`]: `@labib/outward`'s `net-rules.json`: the never-touch list,
//!   the services and the destinations, matched the way `net.ts` matches
//!   them, and the answer a program gets when a held request didn't go.
//! - [`tls`]: the server name in a TLS ClientHello (no decryption), and how a
//!   client's refusal of a certificate looks on the wire.
//! - [`http`]: an HTTP/1.x request head (plain HTTP and the proxy's `CONNECT`).
//! - [`graphql`]: which GraphQL operation a body is, from its first 4 KB
//!   (level 2, GitHub's `/graphql`), the keyword only.
//! - [`dns`]: just enough of a DNS message to answer, strip `HTTPS` and
//!   `SVCB`, and note which name gave which address.
//!
//! Nothing here keeps or prints what it reads: the callers decide what may be
//! logged, and the rules' labels come from fixed words.

pub mod dns;
pub mod graphql;
pub mod host;
pub mod http;
pub mod rules;
pub mod tls;

/// What a parser made of the bytes so far.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Parse<T> {
    /// Not enough bytes yet to tell.
    NeedMore,
    /// Not this protocol at all.
    Not,
    /// This protocol, but broken or too large; the reason is fixed text.
    Bad(&'static str),
    Done(T),
}
