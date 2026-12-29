use std::net::TcpListener;

/// Probes whether a local TCP port can be bound right now.
pub fn is_port_available(port: u16) -> bool {
    if port == 0 {
        return false;
    }
    let ipv4_ok = TcpListener::bind(("0.0.0.0", port)).is_ok();
    let loopback_ok = TcpListener::bind(("127.0.0.1", port)).is_ok();
    ipv4_ok && loopback_ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_bound_port_conflict() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(!is_port_available(port));
        drop(listener);
        assert!(is_port_available(port));
    }
}
