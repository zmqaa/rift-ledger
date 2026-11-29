use serde::Serialize;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ClientPresence {
    Running,
    NotDetected,
    MultipleClients,
    Unavailable,
}

fn classify(count: usize) -> ClientPresence {
    match count {
        0 => ClientPresence::NotDetected,
        1 => ClientPresence::Running,
        _ => ClientPresence::MultipleClients,
    }
}

fn is_league_ui(name: &str) -> bool {
    name.eq_ignore_ascii_case("LeagueClientUx.exe")
}

pub fn detect() -> ClientPresence {
    #[cfg(windows)]
    if let Ok(clients) = local_clients() {
        return classify(clients.len());
    }
    ClientPresence::Unavailable
}

#[cfg(windows)]
pub(super) fn local_clients() -> std::io::Result<Vec<u32>> {
    use std::io;
    use windows_sys::Win32::{
        Foundation::{
            CloseHandle, ERROR_INVALID_PARAMETER, ERROR_NO_MORE_FILES, HANDLE, INVALID_HANDLE_VALUE,
        },
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            RemoteDesktop::ProcessIdToSessionId,
        },
    };

    fn session_id(pid: u32) -> io::Result<u32> {
        let mut session = 0;
        // The output pointer refers to a writable u32 for the duration of the call.
        if unsafe { ProcessIdToSessionId(pid, &mut session) } == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(session)
        }
    }

    struct Snapshot(HANDLE);
    impl Drop for Snapshot {
        fn drop(&mut self) {
            // The successful snapshot call gives this wrapper sole ownership of the handle.
            unsafe { CloseHandle(self.0) };
        }
    }

    let current_session = session_id(std::process::id())?;
    // For a process snapshot the second argument is ignored.
    let handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    let snapshot = Snapshot(handle);
    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    // The initialized structure remains writable until enumeration ends.
    let mut found = unsafe { Process32FirstW(snapshot.0, &mut entry) };
    let mut clients = Vec::new();
    while found != 0 {
        let len = entry
            .szExeFile
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(entry.szExeFile.len());
        if is_league_ui(&String::from_utf16_lossy(&entry.szExeFile[..len])) {
            match session_id(entry.th32ProcessID) {
                Ok(session) if session == current_session => clients.push(entry.th32ProcessID),
                Ok(_) => {}
                // The process may have exited since the snapshot was taken.
                Err(error) if error.raw_os_error() == Some(ERROR_INVALID_PARAMETER as i32) => {}
                Err(error) => return Err(error),
            }
        }
        // Same live handle and structure used for the next entry.
        found = unsafe { Process32NextW(snapshot.0, &mut entry) };
    }
    let error = io::Error::last_os_error();
    if error.raw_os_error() == Some(ERROR_NO_MORE_FILES as i32) {
        Ok(clients)
    } else {
        Err(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_league_ui_counts_toward_presence() {
        assert!(is_league_ui("leagueclientux.EXE"));
        for name in ["LeagueClient.exe", "LeagueClientUxRender.exe", "WeGame.exe"] {
            assert!(!is_league_ui(name));
        }
        assert_eq!(classify(0), ClientPresence::NotDetected);
        assert_eq!(classify(1), ClientPresence::Running);
        assert_eq!(classify(2), ClientPresence::MultipleClients);
    }

    #[cfg(windows)]
    #[test]
    fn windows_process_snapshot_completes() {
        let presence = detect();
        assert_ne!(presence, ClientPresence::Unavailable);
        println!("Local client presence: {presence:?}");
    }
}
