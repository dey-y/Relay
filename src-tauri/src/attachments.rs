use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use uuid::Uuid;

const MAX_ATTACHMENT_BYTES: usize = 25 * 1024 * 1024; // 25 MiB
const CLIPBOARD_CMD_TIMEOUT: Duration = Duration::from_millis(2500);

fn run_command_capture_with_timeout(
    program: &str,
    args: &[&str],
    timeout: Duration,
) -> Result<Vec<u8>, String> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("No se pudo ejecutar {program}: {e}"))?;

    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| format!("Sin stdout para {program}"))?;

    let reader = thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        buf
    });

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("Tiempo de espera agotado ejecutando {program}."));
                }
                thread::sleep(Duration::from_millis(15));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Error esperando a {program}: {e}"));
            }
        }
    };

    let output = reader.join().unwrap_or_default();
    if status.success() {
        Ok(output)
    } else {
        Err(format!("{program} finalizó con código {:?}", status.code()))
    }
}

fn run_command_stdin_with_timeout(
    program: &str,
    args: &[&str],
    input: &[u8],
    timeout: Duration,
) -> Result<(), String> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("No se pudo ejecutar {program}: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input);
    }

    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return if status.success() {
                    Ok(())
                } else {
                    Err(format!("{program} finalizó con código {:?}", status.code()))
                };
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("Tiempo de espera agotado ejecutando {program}."));
                }
                thread::sleep(Duration::from_millis(15));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Error esperando a {program}: {e}"));
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedAttachment {
    pub id: String,
    pub name: String,
    pub path: String,
    pub mime: String,
    pub size_bytes: u64,
    pub data_url: String,
}

pub fn attachments_dir() -> Result<PathBuf, String> {
    let base = dirs::data_local_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join(".local/share")))
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("relay").join("attachments");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear directorio de adjuntos {}: {e}", dir.display()))?;
    Ok(dir)
}

pub fn is_supported_image_extension(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif" | "heic" | "heif"
    )
}

pub fn mime_from_extension(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "avif" => Some("image/avif"),
        "heic" => Some("image/heic"),
        "heif" => Some("image/heif"),
        _ => None,
    }
}

pub fn extension_from_mime(mime: &str) -> &'static str {
    match mime.trim().to_ascii_lowercase().as_str() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        "image/avif" => "avif",
        "image/heic" => "heic",
        "image/heif" => "heif",
        _ => "png",
    }
}

fn sniff_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("image/png");
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.starts_with(b"BM") {
        return Some("image/bmp");
    }
    None
}

fn sanitize_stem(name: &str) -> String {
    let stem = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("captura");
    let clean: String = stem
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(36)
        .collect();
    let trimmed = clean.trim_matches('_');
    if trimmed.is_empty() {
        "captura".to_string()
    } else {
        trimmed.to_string()
    }
}

fn persist_bytes(
    bytes: &[u8],
    raw_name: Option<&str>,
    mime_hint: Option<&str>,
) -> Result<SavedAttachment, String> {
    if bytes.is_empty() {
        return Err("La imagen está vacía.".to_string());
    }
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err(format!(
            "La imagen supera el límite de {} MB.",
            MAX_ATTACHMENT_BYTES / (1024 * 1024)
        ));
    }

    let mime = sniff_mime(bytes)
        .or_else(|| {
            mime_hint
                .map(|m| m.trim())
                .filter(|m| m.starts_with("image/"))
        })
        .unwrap_or("image/png")
        .to_string();

    let ext = extension_from_mime(&mime);
    let id = format!("att-{}", Uuid::new_v4().simple());
    let short_uid = &id[4..12];
    let stem = raw_name.map(sanitize_stem).unwrap_or_else(|| "captura".to_string());
    let file_name = format!("{stem}-{short_uid}.{ext}");
    let display_name = raw_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| format!("captura-{short_uid}.{ext}"));

    let dir = attachments_dir()?;
    let target_path = dir.join(&file_name);
    fs::write(&target_path, bytes)
        .map_err(|e| format!("No se pudo guardar adjunto {}: {e}", target_path.display()))?;

    let data_url = format!("data:{mime};base64,{}", encode_base64(bytes));

    Ok(SavedAttachment {
        id,
        name: display_name,
        path: target_path.to_string_lossy().into_owned(),
        mime,
        size_bytes: bytes.len() as u64,
        data_url,
    })
}

pub fn save_attachment_bytes(
    name: Option<String>,
    mime: Option<String>,
    bytes_base64: String,
) -> Result<SavedAttachment, String> {
    let trimmed = bytes_base64.trim();
    let (data_url_mime, b64_payload) = if let Some(rest) = trimmed.strip_prefix("data:") {
        if let Some((meta, payload)) = rest.split_once(',') {
            let parsed_mime = meta.split(';').next().map(|s| s.trim().to_string());
            (parsed_mime, payload)
        } else {
            (None, trimmed)
        }
    } else {
        (None, trimmed)
    };

    let bytes = decode_base64(b64_payload)?;
    let effective_mime = mime.or(data_url_mime);
    persist_bytes(&bytes, name.as_deref(), effective_mime.as_deref())
}

pub fn import_attachment_file(source_path: String) -> Result<SavedAttachment, String> {
    let path = PathBuf::from(source_path.trim());
    if !path.is_file() {
        return Err(format!("El archivo no existe: {}", path.display()));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    if !is_supported_image_extension(ext) {
        return Err(format!(
            "Formato no soportado ({ext}). Usa PNG, JPG, WebP, GIF, BMP, AVIF o HEIC."
        ));
    }

    let bytes = fs::read(&path)
        .map_err(|e| format!("No se pudo leer la imagen {}: {e}", path.display()))?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(ToString::to_string);
    let mime_hint = mime_from_extension(ext);

    persist_bytes(&bytes, name.as_deref(), mime_hint)
}

pub fn read_clipboard_image() -> Result<Option<SavedAttachment>, String> {
    let list_bytes =
        match run_command_capture_with_timeout("wl-paste", &["--list-types"], CLIPBOARD_CMD_TIMEOUT)
        {
            Ok(bytes) => bytes,
            Err(_) => return Ok(None),
        };

    let types_str = String::from_utf8_lossy(&list_bytes);
    let preferred = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"];
    let chosen_mime = preferred
        .iter()
        .copied()
        .find(|wanted| types_str.lines().any(|line| line.trim().eq_ignore_ascii_case(wanted)));

    let Some(mime) = chosen_mime else {
        return Ok(None);
    };

    let img_bytes = run_command_capture_with_timeout(
        "wl-paste",
        &["--no-newline", "--type", mime],
        CLIPBOARD_CMD_TIMEOUT,
    )?;

    if img_bytes.is_empty() {
        return Ok(None);
    }

    let ext = extension_from_mime(mime);
    let saved = persist_bytes(
        &img_bytes,
        Some(&format!("captura.{ext}")),
        Some(mime),
    )?;
    Ok(Some(saved))
}

pub fn read_clipboard_text() -> Result<String, String> {
    if let Ok(bytes) =
        run_command_capture_with_timeout("wl-paste", &["--no-newline"], CLIPBOARD_CMD_TIMEOUT)
    {
        return Ok(String::from_utf8_lossy(&bytes).into_owned());
    }
    if let Ok(bytes) = run_command_capture_with_timeout(
        "xclip",
        &["-selection", "clipboard", "-o"],
        CLIPBOARD_CMD_TIMEOUT,
    ) {
        return Ok(String::from_utf8_lossy(&bytes).into_owned());
    }
    Ok(String::new())
}

pub fn write_clipboard_text(text: String) -> Result<(), String> {
    if run_command_stdin_with_timeout("wl-copy", &[], text.as_bytes(), CLIPBOARD_CMD_TIMEOUT)
        .is_ok()
    {
        return Ok(());
    }
    if run_command_stdin_with_timeout(
        "xclip",
        &["-selection", "clipboard"],
        text.as_bytes(),
        CLIPBOARD_CMD_TIMEOUT,
    )
    .is_ok()
    {
        return Ok(());
    }
    Err("No se encontró wl-copy ni xclip para copiar al portapapeles.".to_string())
}

pub fn read_attachment_data_url(path: String) -> Result<String, String> {
    let p = PathBuf::from(path.trim());
    if !p.is_file() {
        return Err(format!("Imagen no encontrada: {}", p.display()));
    }
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
    if !is_supported_image_extension(ext) {
        return Err("El archivo no es una imagen soportada.".to_string());
    }
    let bytes = fs::read(&p).map_err(|e| format!("No se pudo leer {}: {e}", p.display()))?;
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err("La imagen supera el tamaño máximo permitido.".to_string());
    }
    let mime = sniff_mime(&bytes)
        .or_else(|| mime_from_extension(ext))
        .unwrap_or("image/png");
    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(B64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push(B64_TABLE[(n & 0x3F) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(B64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(B64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push('=');
    }
    out
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for b in input.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            break;
        }
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return Err("Base64 inválido en imagen adjunta.".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_roundtrip_works() {
        let samples: &[&[u8]] = &[
            b"",
            b"a",
            b"ab",
            b"abc",
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",
        ];
        for sample in samples {
            let encoded = encode_base64(sample);
            let decoded = decode_base64(&encoded).expect("valid base64");
            assert_eq!(decoded.as_slice(), *sample);
        }
    }

    #[test]
    fn sniff_mime_detects_png_and_jpeg() {
        assert_eq!(sniff_mime(b"\x89PNG\r\n\x1a\nxxxx"), Some("image/png"));
        assert_eq!(sniff_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(sniff_mime(b"RIFF\x00\x00\x00\x00WEBP"), Some("image/webp"));
    }

    #[test]
    fn command_timeout_aborts_hung_process() {
        let err = run_command_capture_with_timeout("sleep", &["5"], Duration::from_millis(80))
            .expect_err("hung process should time out");
        assert!(err.contains("Tiempo de espera agotado"));
    }
}
