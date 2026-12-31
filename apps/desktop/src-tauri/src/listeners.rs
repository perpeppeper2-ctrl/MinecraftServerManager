//! A previous manager's child has no usable stdin here. Never take control of a
//! process based on its port, PID, or a stale database status.
use std::path::Path;

#[derive(Debug)]
pub struct Listener {
    pub pid: u32,
    pub same_server: bool,
}

#[cfg(windows)]
fn owner(port: u16) -> Option<u32> {
    use windows_sys::Win32::{
        NetworkManagement::IpHelper::{
            GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID,
            TCP_TABLE_OWNER_PID_LISTENER,
        },
        Networking::WinSock::{AF_INET, AF_INET6},
    };
    // Both owner tables are a DWORD row count followed by DWORD-aligned rows.
    for family in [AF_INET, AF_INET6] {
        let mut size = 0;
        let query = |ptr, size| {
            // SAFETY: the initial null probe asks for the byte count; the second call
            // gets a writable DWORD buffer with at least that many bytes.
            unsafe {
                GetExtendedTcpTable(ptr, size, 0, family.into(), TCP_TABLE_OWNER_PID_LISTENER, 0)
            }
        };
        query(std::ptr::null_mut(), &mut size);
        if !(4..=16_777_216).contains(&size) {
            continue;
        }
        let mut words = vec![0u32; (size as usize).div_ceil(4)];
        if query(words.as_mut_ptr().cast(), &mut size) != 0 {
            continue;
        }
        let (stride, port_index, pid_index) = if family == AF_INET {
            (size_of::<MIB_TCPROW_OWNER_PID>() / 4, 2, 5)
        } else {
            (size_of::<MIB_TCP6ROW_OWNER_PID>() / 4, 5, 13)
        };
        for row in words[1..].chunks_exact(stride).take(words[0] as usize) {
            if u16::from_be(row[port_index] as u16) == port {
                return Some(row[pid_index]);
            }
        }
    }
    None
}

#[cfg(windows)]
pub fn inspect(port: u16, dir: &Path) -> Option<Listener> {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let pid = owner(port)?;
    let key = Pid::from_u32(pid);
    let mut sys = System::new().ok()?;
    sys.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[key]),
        true,
        ProcessRefreshKind::nothing()
            .with_cwd(UpdateKind::Always)
            .with_cmd(UpdateKind::Always),
    );
    let same_server = sys.process(key).is_some_and(|p| {
        let exe = p.name().to_string_lossy().to_ascii_lowercase();
        if !matches!(exe.as_str(), "java.exe" | "javaw.exe") {
            return false;
        }
        let Some(cwd) = p.cwd() else { return false };
        let Some(expected) = dir.join("server.jar").canonicalize().ok() else {
            return false;
        };
        p.cmd().windows(2).any(|pair| {
            pair[0] == "-jar" && cwd.join(&pair[1]).canonicalize().ok().as_ref() == Some(&expected)
        }) && cwd.canonicalize().ok() == dir.canonicalize().ok()
    });
    Some(Listener { pid, same_server })
}

#[cfg(not(windows))]
pub fn inspect(_: u16, _: &Path) -> Option<Listener> {
    None
}

#[cfg(all(windows, test))]
mod tests {
    use super::*;
    #[test]
    fn unrelated_listener_is_never_owned() {
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let info = inspect(socket.local_addr().unwrap().port(), Path::new(".")).unwrap();
        assert_eq!(info.pid, std::process::id());
        assert!(!info.same_server);
    }

    #[test]
    #[ignore = "requires an explicitly selected running local server"]
    fn verify_live_instance() {
        let root = std::env::var("MSM_TEST_ROOT").unwrap();
        let port = std::env::var("MSM_TEST_PORT").unwrap().parse().unwrap();
        let info = inspect(port, Path::new(&root)).unwrap();
        println!("listener {port}: {info:?}");
        assert!(info.same_server);
        assert!(!inspect(port, Path::new(".")).unwrap().same_server);
        let ping = server_core::slp_ping::ping_minecraft_server(
            "127.0.0.1",
            port,
            std::time::Duration::from_secs(1),
        );
        assert!(ping.online);
    }
}
