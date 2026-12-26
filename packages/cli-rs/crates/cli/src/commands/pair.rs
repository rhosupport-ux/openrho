//! One-time pairing links. The way through the RHOBEAR account (`--remote`) is the TypeScript command's.

use std::net::Ipv4Addr;

use openrho_api::client::Client;
use openrho_service::delegate;
use openrho_ui::qr;
use openrho_util::{bail, error};

use super::Context;
use super::client::block_on;
use super::service::Local;
use super::stats::js_round;
use crate::args::PairArgs;
use crate::output::print;

pub fn run(_context: &Context, args: &PairArgs) -> error::Result<()> {
    let local = Local::from_env()?;
    let config = local.config().read()?;
    if config.disabled == Some(true) {
        bail!("Pairing requires the background service; run `openrho service unset disabled` first");
    }
    if args.remote && args.url.is_some() {
        bail!("--remote cannot be combined with --url");
    }
    if args.remote {
        return Err(delegate::forward().into());
    }
    block_on(pair(&local, args))?
}

async fn pair(local: &Local, args: &PairArgs) -> error::Result<()> {
    let found = local.ensure().await?;
    let endpoint = found.service.endpoint;
    let client = endpoint.client(local.transport())?;
    let urls = server_urls(&client, args.url.as_deref()).await?;
    let pairing = client.server_pair().await?;
    print(&links(&urls, &pairing.code, pairing.expires_in))?;
    if args.url.is_some() {
        return Ok(());
    }
    if let Some(hint) = ssh_hint(&endpoint.url) {
        eprint!("{hint}");
    }
    Ok(())
}

/// `serverURLs`: the `--url` given, else the server's own URLs.
pub(crate) async fn server_urls(client: &Client, url: Option<&str>) -> error::Result<Vec<String>> {
    match url {
        Some(url) => Ok(vec![url.to_owned()]),
        None => Ok(client.server_info().await?.urls),
    }
}

/// The links, and a QR code of the reachable ones, as TS prints them to stdout.
fn links(urls: &[String], code: &str, expires_in: i64) -> String {
    let links: Vec<String> = urls
        .iter()
        .map(|url| {
            // `new URL(`/auth/connect/${code}`, url).href`.
            openrho_api::js::parse_url(url)
                .and_then(|base| openrho_api::js::join_url(&base, &format!("/auth/connect/{code}")))
                .map_or_else(|_| format!("{url}/auth/connect/{code}"), String::from)
        })
        .collect();
    // Loopback URLs are useless to the scanning device, so the QR code only carries reachable addresses.
    let remote: Vec<&String> = urls
        .iter()
        .filter(|url| !openrho_api::js::parse_url(url).is_ok_and(|url| is_loopback(url.host_str().unwrap_or(""))))
        .collect();
    let mut lines = vec![
        String::new(),
        format!(
            "  Open a link to connect. Links work once and expire in {} minutes.",
            js_round(expires_in as f64 / 60.0)
        ),
        String::new(),
    ];
    if links.is_empty() {
        lines.push("  (no server URLs)".into());
    }
    lines.extend(links.iter().map(|link| format!("  {link}")));
    if !remote.is_empty() {
        let payload = serde_json::json!({ "code": code, "urls": remote }).to_string();
        lines.push(String::new());
        lines.push(
            qr::render_unicode_compact(&payload, 2)
                .split('\n')
                .map(|line| format!("  {line}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }
    lines.push(String::new());
    lines.join("\n") + "\n"
}

/// The SSH port-forwarding hint for a service on a loopback address, for stderr.
fn ssh_hint(endpoint: &str) -> Option<String> {
    let url = openrho_api::js::parse_url(endpoint).ok()?;
    let host = url.host_str()?;
    if !["localhost", "127.0.0.1", "[::1]"].contains(&host) {
        return None;
    }
    let port = url.port().map(|port| port.to_string()).unwrap_or_default();
    Some(
        [
            "  Over SSH? Forward the port, then open the link on your machine:".to_string(),
            format!("  ssh -L {port}:{host}:{port} <host>"),
            format!("  If port {port} is busy locally, forward another port and use it in the link."),
            String::new(),
            "  To connect from other devices, run `openrho service set hostname 0.0.0.0`.".into(),
            String::new(),
        ]
        .join("\n")
            + "\n",
    )
}

pub(crate) fn is_loopback(hostname: &str) -> bool {
    let normalized = hostname.strip_suffix('.').unwrap_or(hostname);
    matches!(normalized, "localhost" | "::1" | "[::1]")
        || normalized.ends_with(".localhost")
        || normalized.parse::<Ipv4Addr>().is_ok_and(|ip| ip.is_loopback())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_follow_the_server_urls() {
        let text = links(&["http://127.0.0.1:4096".into(), "http://[::1]:4096/".into()], "abc", 600);
        assert_eq!(
            text,
            "\n  Open a link to connect. Links work once and expire in 10 minutes.\n\n  http://127.0.0.1:4096/auth/connect/abc\n  http://[::1]:4096/auth/connect/abc\n\n"
        );
        assert!(links(&[], "abc", 90).contains("expire in 2 minutes.\n\n  (no server URLs)\n"));
        let remote = links(&["https://x.example/base".into()], "abc", 600);
        assert!(remote.contains("  https://x.example/auth/connect/abc\n\n  ████"));
        assert!(!links(&["http://localhost.:4096".into()], "abc", 600).contains("████"));
        assert!(links(&["https://127.example.com".into()], "abc", 600).contains("████"));
    }

    /// machine.test.ts "machine reach".
    #[test]
    fn loopback_hosts_match_typescript() {
        for (hostname, expected) in [
            ("localhost", true),
            ("localhost.", true),
            ("api.localhost.", true),
            ("127.0.0.1", true),
            ("127.example.com", false),
            ("::1", true),
            ("[::1]", true),
            ("example.com", false),
        ] {
            assert_eq!(is_loopback(hostname), expected, "{hostname}");
        }
    }

    #[test]
    fn server_urls_with_non_ascii_hosts_do_not_panic() {
        let url = "https://Bücher.example";
        assert!(matches!(openrho_api::js::parse_url(url), Err(openrho_api::js::UrlError::NonAsciiHost(_))));
        assert!(links(&[url.into()], "abc", 600).contains("  https://Bücher.example/auth/connect/abc\n\n  ████"));
        assert_eq!(ssh_hint(url), None);
    }
}
