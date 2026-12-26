# C41: the phone's way in belongs to the TypeScript command

`openrho pair --remote` and `openrho service get|set|unset remote` let the phone of the signed-in RHOBEAR account
reach this computer, or end it. They read the account, ask the person, and turn the account's switch.

Rust: `openrho-native` checks the arguments and the service config, then runs the TypeScript command with the same
arguments (`openrho_service::delegate::forward`), as `serve` and `uninstall` do. The words, the prompt and the exit code
are the TypeScript command's. No P-CLI case covers it, since the scenarios give the Rust client a TypeScript binary that
does not exist; `crates/cli/tests/service.rs` pins that every one of them is handed over.
