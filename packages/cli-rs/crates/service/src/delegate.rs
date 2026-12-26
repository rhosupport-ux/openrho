//! Commands delegated to `openrho` inherit the arguments, stdio and exit status. Letting the phone in uses the
//! TypeScript command because it owns the RHOBEAR account.

use std::ffi::OsString;
use std::io;
use std::process::{Child, Command, ExitStatus};

use crate::ts_command::TsCommand;

/// The TypeScript binary could not be started.
#[derive(Debug, thiserror::Error)]
#[error(
    "Failed to start {program}: {source}. Install openrho or set {var} to the TypeScript openrho binary.",
    var = TsCommand::VAR
)]
pub struct StartError {
    program: String,
    source: io::Error,
}

/// Runs `command` with `args` in place of this process and returns only when it cannot start.
///
/// On Unix the TypeScript binary replaces this process, so it keeps the pid, the terminal, signal
/// handling, and the exit status (`serve --service` registers the pid it runs as). On Windows this
/// process waits for the child and exits with its code. Ctrl+C and Ctrl+Break reach the child, which
/// shares the console, so this process ignores them rather than exit before it.
pub fn exec(command: &TsCommand, args: impl IntoIterator<Item = OsString>) -> StartError {
    let mut process = build(command, args);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let source = process.exec();
        start_error(command, source)
    }
    #[cfg(windows)]
    {
        // Children do not inherit the handler, so it can go first and leave no gap before the wait.
        let _ = openrho_util::win::ignore_interrupts();
        match process.status() {
            Ok(status) => std::process::exit(exit_code(status)),
            Err(source) => start_error(command, source),
        }
    }
}

/// Runs the TypeScript binary from the environment with this process's arguments, as [`exec`] does:
/// a delegated command gets exactly what the user typed, global flags included.
pub fn forward() -> StartError {
    exec(&TsCommand::from_env(), std::env::args_os().skip(1))
}

/// Starts `command` with `args` as a child that shares this process's stdio. The caller waits for it, so
/// a signal can wait for the child to finish its own teardown first.
pub fn spawn(command: &TsCommand, args: impl IntoIterator<Item = OsString>) -> Result<Child, StartError> {
    build(command, args).spawn().map_err(|source| start_error(command, source))
}

/// The process exit code for a child's status: its code, else `128 + signal` as a shell reports it.
pub fn exit_code(status: ExitStatus) -> i32 {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            return 128 + signal;
        }
    }
    status.code().unwrap_or(1)
}

fn build(command: &TsCommand, args: impl IntoIterator<Item = OsString>) -> Command {
    let mut process = Command::new(&command.program);
    process.args(&command.args).args(args);
    process
}

fn start_error(command: &TsCommand, source: io::Error) -> StartError {
    StartError { program: command.program.to_string_lossy().into_owned(), source }
}

#[cfg(all(test, unix))]
mod tests {
    use std::path::Path;

    use super::*;

    fn script(dir: &Path, body: &str) -> TsCommand {
        let path = dir.join("openrho");
        crate::ts_command::write_script(&path, &format!("#!/bin/sh\n{body}\n"));
        TsCommand::new(path)
    }

    #[test]
    fn the_child_gets_the_arguments_and_reports_its_exit_code() {
        let dir = openrho_util::temp::tempdir().unwrap();
        let log = dir.path().join("args");
        let command = script(dir.path(), &format!("printf '%s\\n' \"$@\" > '{}'\nexit 3", log.display()));
        let status = spawn(&command, ["service", "set", "remote", "true"].map(OsString::from)).unwrap().wait().unwrap();
        assert_eq!(exit_code(status), 3);
        assert_eq!(std::fs::read_to_string(&log).unwrap(), "service\nset\nremote\ntrue\n");
        let killed = script(dir.path(), "kill -9 $$");
        let status = spawn(&killed, []).unwrap().wait().unwrap();
        assert_eq!(exit_code(status), 128 + 9);
    }

    #[test]
    fn a_missing_binary_names_the_variable() {
        let error = spawn(&TsCommand::new("/nonexistent/openrho"), []).unwrap_err();
        assert!(
            error.to_string().starts_with("Failed to start /nonexistent/openrho: No such file or directory"),
            "{error}"
        );
        assert!(
            error.to_string().ends_with("Install openrho or set OPENRHO_TS_BIN to the TypeScript openrho binary.")
        );
        let error = exec(&TsCommand::new("/nonexistent/openrho"), []);
        assert!(error.to_string().starts_with("Failed to start"));
    }
}
