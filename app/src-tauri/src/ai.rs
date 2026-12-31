use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    endpoint: String,
    model: String,
    api_key: String,
}

#[cfg(windows)]
mod credential {
    use super::Settings;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
    use windows_sys::Win32::Security::Credentials::{
        CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    };

    fn target() -> Vec<u16> {
        "Rift Ledger AI Settings\0".encode_utf16().collect()
    }

    pub(super) fn read() -> Result<Option<Settings>, String> {
        let name = target();
        let mut pointer = std::ptr::null_mut();
        unsafe {
            if CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut pointer) == 0 {
                return if GetLastError() == ERROR_NOT_FOUND {
                    Ok(None)
                } else {
                    Err("无法读取 Windows 凭据。".into())
                };
            }
            let credential = &*pointer;
            let bytes = std::slice::from_raw_parts(
                credential.CredentialBlob,
                credential.CredentialBlobSize as usize,
            );
            let settings = serde_json::from_slice(bytes);
            CredFree(pointer.cast());
            settings
                .map(Some)
                .map_err(|_| "AI 接口设置格式有误。".into())
        }
    }

    pub(super) fn write(settings: Settings) -> Result<(), String> {
        let mut name = target();
        let mut bytes = serde_json::to_vec(&settings).map_err(|_| "无法编码 AI 设置。")?;
        if bytes.len() > 2560 {
            return Err("AI 接口设置过长。".into());
        }
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: name.as_mut_ptr(),
            CredentialBlobSize: bytes.len() as u32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        if unsafe { CredWriteW(&credential, 0) } == 0 {
            return Err("无法保存 Windows 凭据。".into());
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod credential {
    use super::Settings;
    use std::sync::Mutex;

    static SETTINGS: Mutex<Option<Settings>> = Mutex::new(None);

    pub(super) fn read() -> Result<Option<Settings>, String> {
        let settings = SETTINGS.lock().map_err(|_| "无法读取 AI 设置。")?;
        Ok(settings.clone())
    }

    pub(super) fn write(settings: Settings) -> Result<(), String> {
        *SETTINGS.lock().map_err(|_| "无法保存 AI 设置。")? = Some(settings);
        Ok(())
    }
}

fn endpoint(value: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(value).map_err(|_| "请输入有效的接口地址。")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || url.scheme() == "http" && loopback)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
        || !url.has_host()
    {
        return Err("接口需要 HTTPS，本地服务可使用 HTTP。地址中请勿包含凭据或参数。".into());
    }
    let path = url.path().trim_end_matches('/');
    if !path.ends_with("/chat/completions") {
        let path = format!("{path}/chat/completions");
        url.set_path(&path);
    }
    Ok(url)
}

#[tauri::command]
pub fn get_ai_settings() -> Result<Option<Value>, String> {
    Ok(credential::read()?.map(|s| {
        json!({
            "endpoint": s.endpoint, "model": s.model, "hasKey": !s.api_key.is_empty()
        })
    }))
}

#[tauri::command]
pub fn save_ai_settings(
    endpoint_url: String,
    model: String,
    api_key: Option<String>,
) -> Result<(), String> {
    let url = endpoint(endpoint_url.trim())?;
    let model = model.trim();
    if model.is_empty() {
        return Err("请输入模型名。".into());
    }
    let previous = credential::read()?;
    let api_key = api_key.unwrap_or_else(|| {
        previous
            .filter(|s| s.endpoint == url.as_str())
            .map(|s| s.api_key)
            .unwrap_or_default()
    });
    credential::write(Settings {
        endpoint: url.to_string(),
        model: model.into(),
        api_key,
    })
}

#[tauri::command]
pub async fn ai_completion(
    messages: Vec<Value>,
    tools: Option<Vec<Value>>,
) -> Result<Value, String> {
    let s = credential::read()?.ok_or("请先保存 AI 接口设置。")?;
    complete(s, messages, tools).await
}

async fn complete(
    s: Settings,
    messages: Vec<Value>,
    tools: Option<Vec<Value>>,
) -> Result<Value, String> {
    let mut body = json!({ "model": s.model, "messages": messages });
    if let Some(tools) = tools {
        body["tools"] = json!(tools);
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "无法初始化 AI 请求。")?;
    let mut request = client
        .post(endpoint(&s.endpoint)?)
        .header("content-type", "application/json")
        .body(body.to_string());
    if !s.api_key.is_empty() {
        request = request.bearer_auth(s.api_key);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "无法连接 AI 接口或请求超时。")?;
    if !response.status().is_success() {
        return Err(format!(
            "AI 接口返回 HTTP {}。请检查地址、模型和 API Key。",
            response.status().as_u16()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "无法读取 AI 响应。")? {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err("AI 响应过大。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let response: Value = serde_json::from_slice(&bytes).map_err(|_| "AI 接口未返回有效 JSON。")?;
    let message = &response["choices"][0]["message"];
    if !message.is_object() {
        return Err("AI 接口未返回聊天消息，请检查接口兼容性。".into());
    }
    Ok(
        json!({ "role": "assistant", "content": message["content"], "tool_calls": message["tool_calls"] }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    #[test]
    fn compatible_endpoint_preserves_tool_calls() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut stream = BufReader::new(stream);
            let mut line = String::new();
            stream.read_line(&mut line).unwrap();
            assert!(line.starts_with("POST /v1/chat/completions "));
            let mut length = 0;
            let mut authorized = false;
            loop {
                line.clear();
                stream.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                let header = line.trim().to_ascii_lowercase();
                if let Some(value) = header.strip_prefix("content-length: ") {
                    length = value.parse().unwrap();
                }
                authorized |= header == "authorization: bearer test-token";
            }
            assert!(authorized);
            let mut body = vec![0; length];
            stream.read_exact(&mut body).unwrap();
            let body: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(body["model"], "fixture");
            assert_eq!(body["tools"][0]["function"]["name"], "query_matches");
            let response = json!({"choices":[{"message":{"content":null,"tool_calls":[{
                "id":"call-1","type":"function","function":{"name":"query_matches","arguments":"{}"}
            }]}}]})
            .to_string();
            write!(
                stream.get_mut(),
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(),
                response
            )
            .unwrap();
        });
        let settings = Settings {
            endpoint: format!("http://{address}/v1"),
            model: "fixture".into(),
            api_key: "test-token".into(),
        };
        let result = tauri::async_runtime::block_on(complete(
            settings,
            vec![json!({"role":"user","content":"fixture"})],
            Some(vec![
                json!({"type":"function","function":{"name":"query_matches"}}),
            ]),
        ))
        .unwrap();
        assert_eq!(result["tool_calls"][0]["id"], "call-1");
        server.join().unwrap();
    }
}
