use crate::domain::{QueryError, Result};

pub struct LocalCredentials {
    pub pid: u32,
    pub port: u16,
    pub token: String,
}

const UNAVAILABLE: QueryError =
    QueryError::Unavailable("无法获取本地客户端连接信息，请确认客户端处于大厅。");

fn parse(pid: u32, command_line: &str) -> Option<LocalCredentials> {
    let mut port = None;
    let mut token = None;
    for argument in command_line.split(|ch: char| ch == '"' || ch.is_whitespace()) {
        if let Some(value) = argument.strip_prefix("--app-port=") {
            port = value.parse::<u16>().ok().filter(|port| *port != 0);
        } else if let Some(value) = argument.strip_prefix("--remoting-auth-token=") {
            if !value.is_empty()
                && value.len() <= 512
                && value.bytes().all(|b| b.is_ascii_graphic())
            {
                token = Some(value.to_owned());
            }
        }
    }
    Some(LocalCredentials {
        pid,
        port: port?,
        token: token?,
    })
}

#[cfg(windows)]
pub fn discover() -> Result<LocalCredentials> {
    let clients = super::discovery::local_clients().map_err(|_| UNAVAILABLE)?;
    let [pid] = clients.as_slice() else {
        return Err(QueryError::Unavailable(if clients.is_empty() {
            "未检测到英雄联盟客户端，请先打开客户端。"
        } else {
            "检测到多个客户端，请只保留一个客户端。"
        }));
    };
    let command_line = process_command_line(*pid)?;
    parse(*pid, &command_line).ok_or(UNAVAILABLE)
}

#[cfg(not(windows))]
pub fn discover() -> Result<LocalCredentials> {
    Err(UNAVAILABLE)
}

#[cfg(windows)]
fn process_command_line(pid: u32) -> Result<String> {
    use std::{mem::size_of, ptr};
    use windows_sys::{
        Wdk::System::Threading::{NtQueryInformationProcess, ProcessCommandLineInformation},
        Win32::{
            Foundation::{CloseHandle, HANDLE, UNICODE_STRING},
            System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
        },
    };
    struct Process(HANDLE);
    impl Drop for Process {
        fn drop(&mut self) {
            // This handle is owned by the wrapper.
            unsafe { CloseHandle(self.0) };
        }
    }
    // This handle has only metadata query rights.
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        return Err(UNAVAILABLE);
    }
    let process = Process(handle);
    let mut needed = 0;
    // Ask the operating system for the size of its metadata response.
    unsafe {
        NtQueryInformationProcess(
            process.0,
            ProcessCommandLineInformation,
            ptr::null_mut(),
            0,
            &mut needed,
        );
    }
    let size = needed as usize;
    if !(size_of::<UNICODE_STRING>()..=256 * 1024).contains(&size) {
        return Err(UNAVAILABLE);
    }
    let mut buffer = vec![0_usize; size.div_ceil(size_of::<usize>())];
    // The aligned output buffer has at least the advertised capacity.
    let status = unsafe {
        NtQueryInformationProcess(
            process.0,
            ProcessCommandLineInformation,
            buffer.as_mut_ptr().cast(),
            needed,
            &mut needed,
        )
    };
    if status < 0 {
        return Err(UNAVAILABLE);
    }
    // On success the header is initialized. Validate its pointer against our local allocation.
    let header = unsafe { &*buffer.as_ptr().cast::<UNICODE_STRING>() };
    let bytes = usize::from(header.Length);
    let offset = (header.Buffer as usize)
        .checked_sub(buffer.as_ptr() as usize)
        .filter(|offset| offset % 2 == 0 && *offset >= size_of::<UNICODE_STRING>())
        .ok_or(UNAVAILABLE)?;
    if bytes == 0 || bytes % 2 != 0 || offset.saturating_add(bytes) > size {
        return Err(UNAVAILABLE);
    }
    // The validated UTF-16 text lies entirely within the initialized output allocation.
    let units = unsafe {
        std::slice::from_raw_parts(
            buffer.as_ptr().cast::<u8>().add(offset).cast::<u16>(),
            bytes / 2,
        )
    };
    String::from_utf16(units).map_err(|_| UNAVAILABLE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_league_flags() {
        let result = parse(
            17,
            r#"app "--riotclient-app-port=8" "--app-port=1234" "--remoting-auth-token=fixture""#,
        )
        .unwrap();
        assert_eq!(
            (result.pid, result.port, result.token.as_str()),
            (17, 1234, "fixture")
        );
        assert!(parse(17, "app --app-port=0 --remoting-auth-token=fixture").is_none());
        assert!(parse(
            17,
            "app --riotclient-app-port=4321 --riotclient-auth-token=fixture"
        )
        .is_none());
    }
}
