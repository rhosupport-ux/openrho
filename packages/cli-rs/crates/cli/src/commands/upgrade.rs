//! `upgrade` prints how to update this build and exits with status 1.

use openrho_util::error;

use super::Context;
use crate::args::UpgradeArgs;
use crate::help::VERSION;

pub fn run(_context: &Context, _args: &UpgradeArgs) -> error::Result<()> {
    eprint!("{}", message(VERSION));
    Err(crate::output::Exit(1).into())
}

/// What `upgrade` says in a build of `version`.
fn message(version: &str) -> &'static str {
    if version == "local" {
        return "This openrho-native is a source build; rebuild it to update it.\n\
                `openrho upgrade` updates a separate TypeScript install, not this one.\n";
    }
    "openrho-native does not update itself. Download the newest release whose tag starts with cli-rs-v from\n\
     https://github.com/rhobear75/rho/releases and replace this one's whole folder, openrho-native and the\n\
     openrho beside it.\n\
     `openrho upgrade` updates a separate TypeScript install, not this one.\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    // Expected (native-upgrade): a release says where the next one is; a source build is rebuilt.
    #[test]
    fn upgrade_says_how_this_build_is_updated() {
        assert!(message("local").starts_with("This openrho-native is a source build; rebuild it"));
        assert!(message("0.1.0").contains("https://github.com/rhobear75/rho/releases"));
    }
}
