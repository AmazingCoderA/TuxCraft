//! Accounts: offline (UUID v3 like Java's UUID.nameUUIDFromBytes("OfflinePlayer:"+name))
//! and Microsoft (device-code OAuth -> Xbox Live -> XSTS -> Minecraft services).

use crate::net;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub name: String,
    /// "offline" or "microsoft"
    #[serde(rename = "type")]
    pub kind: String,
    pub uuid: String,
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub xuid: String,
    #[serde(default)]
    pub skin_url: Option<String>,
    #[serde(default)]
    pub cape_url: Option<String>,
}

/// Java's UUID.nameUUIDFromBytes(("OfflinePlayer:" + name).getBytes(UTF_8)).
pub fn offline_uuid(name: &str) -> String {
    let mut hash: [u8; 16] = md5::compute(format!("OfflinePlayer:{name}").as_bytes()).0;
    hash[6] = (hash[6] & 0x0f) | 0x30; // version 3
    hash[8] = (hash[8] & 0x3f) | 0x80; // IETF variant
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        hash[0], hash[1], hash[2], hash[3], hash[4], hash[5], hash[6], hash[7],
        hash[8], hash[9], hash[10], hash[11], hash[12], hash[13], hash[14], hash[15]
    )
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

const CLIENT_ID: &str = "00000000402b5328";
const SCOPE: &str = "service::user.auth.xboxlive.com::MBI_SSL offline_access";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeviceCode {
    pub device_code: String,
    #[serde(rename = "user_code")]
    pub user_code: String,
    #[serde(rename = "verification_uri")]
    pub verification_uri: String,
    #[serde(rename = "expires_in")]
    pub expires_in: u64,
    pub interval: u64,
    pub message: String,
}

pub fn device_code_start() -> Result<DeviceCode, String> {
    let body = format!(
        "client_id={}&scope={}",
        urlencode(CLIENT_ID),
        urlencode(SCOPE)
    );
    let (status, text) = net::post(
        "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode",
        "application/x-www-form-urlencoded",
        &body,
    )?;
    if status >= 400 {
        return Err(format!("Microsoft device code: {text}"));
    }
    serde_json::from_str(&text).map_err(|e| format!("Microsoft device code: {e}"))
}

pub fn device_code_poll(device_code: &str) -> Result<Account, String> {
    let body = format!(
        "grant_type=urn:ietf:params:oauth:grant-type:device_code&client_id={}&device_code={}",
        urlencode(CLIENT_ID),
        urlencode(device_code)
    );
    let (status, text) = net::post(
        "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
        "application/x-www-form-urlencoded",
        &body,
    )?;
    let json: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status >= 400 {
        let err = json["error"].as_str().unwrap_or("error");
        if err == "authorization_pending" || err == "slow_down" {
            return Err("pending".into());
        }
        return Err(format!(
            "Microsoft sign-in: {}",
            json["error_description"].as_str().unwrap_or(err)
        ));
    }
    let msa_token = json["access_token"]
        .as_str()
        .ok_or("Microsoft returned no token")?
        .to_string();

    // Xbox Live
    let (status, text) = net::post(
        "https://user.auth.xboxlive.com/user/authenticate",
        "application/json",
        &json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={msa_token}")
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        })
        .to_string(),
    )?;
    if status >= 400 {
        return Err(format!("Xbox Live sign-in failed: {text}"));
    }
    let xbl: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let xbl_token = xbl["Token"].as_str().ok_or("Xbox Live returned no token")?;
    let uhs = xbl["DisplayClaims"]["xui"][0]["uhs"]
        .as_str()
        .ok_or("Xbox Live returned no user hash")?
        .to_string();

    // XSTS
    let (status, text) = net::post(
        "https://xsts.auth.xboxlive.com/xsts/authorize",
        "application/json",
        &json!({
            "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl_token] },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        })
        .to_string(),
    )?;
    if status >= 400 {
        return Err(format!("XSTS authorization failed: {text}"));
    }
    let xsts: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let xsts_token = xsts["Token"].as_str().ok_or("XSTS returned no token")?;
    let xuid = xsts["DisplayClaims"]["xui"][0]["xid"]
        .as_str()
        .unwrap_or_default()
        .to_string();

    // Minecraft services
    let (status, text) = net::post(
        "https://api.minecraftservices.com/authentication/login_with_xbox",
        "application/json",
        &json!({ "identityToken": format!("XBL3.0 x={uhs};{xsts_token}") }).to_string(),
    )?;
    if status >= 400 {
        return Err(format!("Minecraft login failed: {text}"));
    }
    let mc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let token = mc["access_token"]
        .as_str()
        .ok_or("Minecraft returned no token")?
        .to_string();

    // Profile (also tells us whether the account owns Minecraft)
    let resp = net::agent()
        .get("https://api.minecraftservices.com/minecraft/profile")
        .set("Authorization", &format!("Bearer {token}"))
        .call();
    let profile: Value = match resp {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(_) => return Err("This Microsoft account does not own Minecraft: Java Edition".into()),
    };
    let uuid = profile["id"].as_str().ok_or("profile has no id")?.to_string();
    let name = profile["name"]
        .as_str()
        .ok_or("profile has no name")?
        .to_string();
    let skin_url = profile["skins"]
        .as_array()
        .and_then(|a| a.iter().find(|s| s["state"] == "ACTIVE").or_else(|| a.first()))
        .and_then(|s| s["url"].as_str())
        .map(String::from);
    let cape_url = profile["capes"]
        .as_array()
        .and_then(|a| a.iter().find(|s| s["state"] == "ACTIVE").or_else(|| a.first()))
        .and_then(|s| s["url"].as_str())
        .map(String::from);
    Ok(Account {
        id: uuid.clone(),
        name,
        kind: "microsoft".into(),
        uuid,
        access_token: token,
        xuid,
        skin_url,
        cape_url,
    })
}

/// Skin URL for a premium account by nickname.
pub fn lookup_skin(name: &str) -> Result<Value, String> {
    let text = net::fetch_text(&format!(
        "https://api.mojang.com/users/profiles/minecraft/{}",
        urlencode(name)
    ))?;
    let user: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let id = user["id"].as_str().ok_or("Player not found")?;
    let text = net::fetch_text(&format!(
        "https://sessionserver.mojang.com/session/minecraft/profile/{id}"
    ))?;
    let profile: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let textures_b64 = profile["properties"][0]["value"].as_str().unwrap_or_default();
    let skin_url = base64::engine::general_purpose::STANDARD
        .decode(textures_b64)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|t| t["textures"]["SKIN"]["url"].as_str().map(String::from));
    Ok(json!({
        "id": id,
        "name": profile["name"],
        "skin_url": skin_url,
        "textures": textures_b64,
    }))
}

/// Fetch the logged-in account's Minecraft profile (name, skins, capes).
fn fetch_profile(token: &str) -> Result<Value, String> {
    let json = net::json_with(
        "https://api.minecraftservices.com/minecraft/profile",
        &[("Authorization", &format!("Bearer {token}"))],
    )?;
    if json["id"].is_null() {
        return Err("This Microsoft account does not own Minecraft: Java Edition".into());
    }
    Ok(json)
}

/// Upload a PNG skin for the Microsoft account that owns `token`.
pub fn upload_skin(token: &str, variant: &str, png: &[u8]) -> Result<Value, String> {
    if png.len() < 64 || &png[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Skin must be a PNG image".into());
    }
    let variant = if variant == "slim" { "slim" } else { "classic" };
    let boundary = "----TuxCraftSkinBoundary7d3f";
    let mut body: Vec<u8> = Vec::new();
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"variant\"\r\n\r\n{variant}\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"skin.png\"\r\nContent-Type: image/png\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(png);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let auth = format!("Bearer {token}");
    let resp = net::agent()
        .put("https://api.minecraftservices.com/minecraft/profile/skins")
        .set("Authorization", &auth)
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .send_bytes(&body);
    match resp {
        Ok(_) => fetch_profile(token),
        Err(ureq::Error::Status(code, r)) => {
            let text = r.into_string().unwrap_or_default();
            Err(format!("Minecraft skin upload failed (HTTP {code}): {}", &text[..text.len().min(300)]))
        }
        Err(e) => Err(format!("Minecraft skin upload failed: {e}")),
    }
}

/// Reset the Microsoft account's skin to the default one.
pub fn reset_skin(token: &str) -> Result<Value, String> {
    let auth = format!("Bearer {token}");
    let resp = net::agent()
        .delete("https://api.minecraftservices.com/minecraft/profile/skins")
        .set("Authorization", &auth)
        .call();
    match resp {
        Ok(_) => fetch_profile(token),
        Err(ureq::Error::Status(code, r)) => {
            let text = r.into_string().unwrap_or_default();
            Err(format!("Skin reset failed (HTTP {code}): {}", &text[..text.len().min(200)]))
        }
        Err(e) => Err(format!("Skin reset failed: {e}")),
    }
}

/// Download a remote image as a `data:` URL (so the webview can draw it on a canvas
/// without CORS issues).
pub fn fetch_data_url(url: &str) -> Result<String, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only http(s) URLs are allowed".into());
    }
    let bytes = net::fetch(url)?;
    let mime = if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else {
        "image/jpeg"
    };
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}
