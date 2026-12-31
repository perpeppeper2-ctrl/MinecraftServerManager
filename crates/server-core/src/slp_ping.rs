use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPingResult {
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub version_name: Option<String>,
    pub protocol: Option<i64>,
    pub players_online: Option<i64>,
    pub players_max: Option<i64>,
    pub motd: Option<String>,
    pub error: Option<String>,
}

fn write_varint(out: &mut Vec<u8>, mut value: i32) {
    let mut v = value as u32;
    loop {
        if (v & !0x7F) == 0 {
            out.push(v as u8);
            return;
        }
        out.push(((v & 0x7F) | 0x80) as u8);
        v >>= 7;
        let _ = &mut value;
    }
}

fn read_varint<R: Read>(reader: &mut R) -> std::io::Result<i32> {
    let mut num_read = 0;
    let mut result: i32 = 0;
    let mut buf = [0u8; 1];
    loop {
        reader.read_exact(&mut buf)?;
        let val = (buf[0] & 0x7F) as i32;
        if num_read >= 5 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "VarInt too big",
            ));
        }
        result |= val << (7 * num_read);
        num_read += 1;
        if (buf[0] & 0x80) == 0 {
            break;
        }
    }
    Ok(result)
}

fn build_handshake_packet(host: &str, port: u16) -> Vec<u8> {
    let mut payload = Vec::new();
    write_varint(&mut payload, 0x00); // Packet ID: Handshake
    write_varint(&mut payload, -1); // Protocol version: status probe
    write_varint(&mut payload, host.len() as i32);
    payload.extend_from_slice(host.as_bytes());
    payload.extend_from_slice(&port.to_be_bytes());
    write_varint(&mut payload, 1); // Next state: status

    let mut packet = Vec::new();
    write_varint(&mut packet, payload.len() as i32);
    packet.extend_from_slice(&payload);
    packet
}

/// Performs a genuine Minecraft Java Server List Ping (SLP) status query.
pub fn ping_minecraft_server(host: &str, port: u16, timeout: Duration) -> ServerPingResult {
    let addr = match (host, port)
        .to_socket_addrs()
        .ok()
        .and_then(|mut it| it.next())
    {
        Some(a) => a,
        None => {
            return ServerPingResult {
                online: false,
                latency_ms: None,
                version_name: None,
                protocol: None,
                players_online: None,
                players_max: None,
                motd: None,
                error: Some(format!("failed to resolve {host}:{port}")),
            };
        }
    };

    let start = Instant::now();
    let mut stream = match TcpStream::connect_timeout(&addr, timeout) {
        Ok(s) => s,
        Err(e) => {
            return ServerPingResult {
                online: false,
                latency_ms: None,
                version_name: None,
                protocol: None,
                players_online: None,
                players_max: None,
                motd: None,
                error: Some(e.to_string()),
            };
        }
    };
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));

    let handshake = build_handshake_packet(host, port);
    let status_req = [0x01u8, 0x00u8];
    if let Err(e) = stream
        .write_all(&handshake)
        .and_then(|_| stream.write_all(&status_req))
    {
        return ServerPingResult {
            online: false,
            latency_ms: None,
            version_name: None,
            protocol: None,
            players_online: None,
            players_max: None,
            motd: None,
            error: Some(e.to_string()),
        };
    }

    let result = (|| -> std::io::Result<String> {
        let _packet_len = read_varint(&mut stream)?;
        let packet_id = read_varint(&mut stream)?;
        if packet_id != 0x00 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!("unexpected packet id: {packet_id}"),
            ));
        }
        let json_len = read_varint(&mut stream)?;
        if !(0..=1_048_576).contains(&json_len) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "invalid status json length",
            ));
        }
        let mut buf = vec![0u8; json_len as usize];
        stream.read_exact(&mut buf)?;
        String::from_utf8(buf).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
    })();

    let latency_ms = start.elapsed().as_millis() as u64;
    match result {
        Ok(raw_json) => {
            let parsed: Value = serde_json::from_str(&raw_json).unwrap_or(Value::Null);
            let version_name = parsed
                .get("version")
                .and_then(|v| v.get("name"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
            let protocol = parsed
                .get("version")
                .and_then(|v| v.get("protocol"))
                .and_then(Value::as_i64);
            let players_online = parsed
                .get("players")
                .and_then(|v| v.get("online"))
                .and_then(Value::as_i64);
            let players_max = parsed
                .get("players")
                .and_then(|v| v.get("max"))
                .and_then(Value::as_i64);
            let motd = parsed.get("description").and_then(|d| {
                if let Some(s) = d.as_str() {
                    Some(s.to_string())
                } else {
                    d.get("text").and_then(Value::as_str).map(ToOwned::to_owned)
                }
            });
            ServerPingResult {
                online: version_name.is_some() && protocol.is_some(),
                latency_ms: Some(latency_ms),
                version_name,
                protocol,
                players_online,
                players_max,
                motd,
                error: None,
            }
        }
        Err(e) => ServerPingResult {
            online: false,
            latency_ms: Some(latency_ms),
            version_name: None,
            protocol: None,
            players_online: None,
            players_max: None,
            motd: None,
            error: Some(e.to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_valid_handshake_packet() {
        let pkt = build_handshake_packet("127.0.0.1", 25565);
        assert!(!pkt.is_empty());
        assert_eq!(pkt[1], 0x00); // packet id
                                  // total len byte matches remaining payload bytes
        assert_eq!(pkt[0] as usize, pkt.len() - 1);
    }
}
