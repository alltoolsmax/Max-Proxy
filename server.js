/**
 * Max Proxy: mỗi hồ sơ một Chrome riêng (thư mục --user-data-dir riêng) đi qua một proxy riêng.
 * Cơ chế giống mục Tài khoản của Video AI Automation (lib/webAccounts/proxy.ts + proxyRelay.ts):
 * Chrome được trỏ vào một trạm chuyển tiếp trên máy (http://127.0.0.1:<cổng>, không mật khẩu); trạm tự đăng nhập
 * vào proxy thật (HTTP hoặc SOCKS5). Proxy hỏng thì trạm trả 502: Chrome không bao giờ đi thẳng bằng IP thật.
 * Không cần thư viện ngoài: chỉ cần Node.js và Google Chrome.
 */
"use strict";
const http = require("http");
const https = require("https");
const net = require("net");
const { spawn, spawnSync } = require("child_process");
const { randomUUID, createHash } = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");

const VERSION = "1.4.4";
const PORT = Number(process.env.MAXPROXY_PORT) || 17891; // MAXPROXY_PORT: chỉ để chạy thử
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Chạy dạng file .exe (Node single executable): giao diện nằm sẵn trong file, dữ liệu để cạnh file .exe.
const sea = (() => { try { const m = require("node:sea"); return m.isSea() ? m : null; } catch { return null; } })();
const APP_DIR = sea ? path.dirname(process.execPath) : __dirname;
/** Thư mục data cạnh ứng dụng; nếu không ghi được (ví dụ đặt trong Program Files) thì dùng %LOCALAPPDATA%\Max Proxy. */
const DATA_DIR = (() => {
  const local = path.join(APP_DIR, "data");
  try { fs.mkdirSync(local, { recursive: true }); fs.accessSync(local, fs.constants.W_OK); return local; }
  catch { return path.join(process.env.LOCALAPPDATA || APP_DIR, "Max Proxy", "data"); }
})();
const LOGO = () => (sea ? Buffer.from(sea.getAsset("logo.png")) : fs.readFileSync(path.join(APP_DIR, "assets", "logo.png")));
/** Logo các ứng dụng khác (assets/apps/<tên>.png), tên lấy từ APP_LINKS. */
const APP_LOGO = name => (sea ? Buffer.from(sea.getAsset(`apps/${name}.png`)) : fs.readFileSync(path.join(APP_DIR, "assets", "apps", `${name}.png`)));
const UI_HTML = () => (sea ? sea.getAsset("ui.html", "utf8") : fs.readFileSync(path.join(APP_DIR, "ui.html"), "utf8"));
/** Bản .exe không có cửa sổ dòng lệnh: chỉ ghi ra khi có. */
const log = (...a) => { try { if (process.stdout && process.stdout.writable) console.log(...a); } catch { /* không có console */ } };
const FILE = path.join(DATA_DIR, "profiles.json");
const PROFILES_DIR = path.join(DATA_DIR, "profiles");
const UI_DIR = path.join(DATA_DIR, "_ui");
const TIMEOUT_MS = 20_000;
const PROXY_SHOP = "https://proxy.info.vn/";
/** Nút ứng dụng khác của Mr. Huỳnh (địa chỉ cố định; màn hình chỉ gửi tên nút). */
const APP_LINKS = {
  video: "https://mrhuynh.net/video-ai-automation/",
  voice: "https://mrhuynh.net/voice-ai",
  social: "https://mrhuynh.net/max-social",
  maxvideo: "https://mrhuynh.net/max-video-ai",
  desk: "https://mrhuynh.net/max-desk",
};

/* ───────────── Chrome ───────────── */
function findChrome() {
  const c = [];
  for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]) {
    if (base) c.push(path.join(base, "Google", "Chrome", "Application", "chrome.exe"));
  }
  return c.find(p => fs.existsSync(p)) || null;
}

/* ───────────── Lưu hồ sơ ───────────── */
function list() {
  if (!fs.existsSync(FILE)) return [];
  try { const v = JSON.parse(fs.readFileSync(FILE, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; }
}
function save(all) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(all, null, 2), "utf8");
  fs.renameSync(`${FILE}.tmp`, FILE);
}
const get = id => list().find(p => p.id === id);
function update(id, patch) { save(list().map(p => (p.id === id ? { ...p, ...patch } : p))); }
const profileDir = id => path.join(PROFILES_DIR, id);

class UserError extends Error {}
const HOST = /^[A-Za-z0-9.-]{1,253}$|^\[[0-9A-Fa-f:.]+\]$/;

/** Đọc proxy từ màn hình. Host trống → không proxy. Mật khẩu trống giữ mật khẩu đã lưu nếu cùng host và tài khoản. */
function readProxy(v, old) {
  if (!v || typeof v !== "object") return null;
  const str = (x, max) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const host = str(v.host, 260).replace(/^[a-z0-9]+:\/\//i, "").replace(/\/.*$/, "");
  if (!host) return null;
  const type = v.type === "socks5" ? "socks5" : "http";
  if (!HOST.test(host)) throw new UserError(`Host proxy không hợp lệ: ${host}`);
  const port = Number(v.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new UserError("Port proxy phải là số từ 1 đến 65535.");
  const username = str(v.username, 200);
  let password = typeof v.password === "string" ? v.password.slice(0, 200) : "";
  if (!password && username && old && old.host === host && old.username === username) password = old.password;
  if (username && !password) throw new UserError("Proxy có tài khoản thì cần nhập mật khẩu.");
  return { type, host, port, username, password };
}

/** "host:port", "host:port:user:pass", "user:pass@host:port" hoặc "socks5://user:pass@host:port". */
function parseProxyText(raw, defType = "http") {
  const s = String(raw || "").trim();
  if (!s) return null;
  const url = s.match(/^(https?|socks5h?):\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^:/@\s]+):(\d{1,5})\/?$/i);
  if (url) return { type: url[1].toLowerCase().startsWith("socks") ? "socks5" : "http", host: url[4], port: url[5], username: decodeURIComponent(url[2] || ""), password: decodeURIComponent(url[3] || "") };
  const at = s.match(/^([^:@\s]+):([^@\s]*)@([^:@\s]+):(\d{1,5})$/);
  if (at) return { type: defType, host: at[3], port: at[4], username: at[1], password: at[2] };
  const parts = s.split(":");
  if ((parts.length === 2 || parts.length === 4) && /^\d{1,5}$/.test(parts[1])) {
    return { type: defType, host: parts[0], port: parts[1], username: parts[2] || "", password: parts[3] || "" };
  }
  return null;
}

/** Những gì màn hình được thấy: không bao giờ có mật khẩu proxy. */
function view(p) {
  return {
    id: p.id, name: p.name, startUrl: p.startUrl || "",
    proxy: p.proxy ? { type: p.proxy.type, host: p.proxy.host, port: p.proxy.port, username: p.proxy.username, hasPassword: !!p.proxy.password } : null,
    check: p.check || null, lastOpenAt: p.lastOpenAt || null, createdAt: p.createdAt,
    open: isOpen(p.id), checking: checking.has(p.id),
  };
}

/* ───────────── Kết nối qua proxy (giống proxyRelay.ts) ───────────── */
function reader(sock) {
  let buf = Buffer.alloc(0), waiting = null, failed = null;
  const onData = d => { buf = Buffer.concat([buf, d]); waiting && waiting(); };
  const onEnd = () => { failed = failed || new Error("proxy đóng kết nối"); waiting && waiting(); };
  const onError = e => { failed = e; waiting && waiting(); };
  sock.on("data", onData); sock.on("end", onEnd); sock.on("error", onError);
  const until = async ready => {
    for (;;) {
      const n = ready();
      if (n >= 0) { const out = buf.subarray(0, n); buf = buf.subarray(n); return out; }
      if (failed) throw failed;
      await new Promise(r => { waiting = r; });
      waiting = null;
    }
  };
  return {
    bytes: n => until(() => (buf.length >= n ? n : -1)),
    head: () => until(() => { const i = buf.indexOf("\r\n\r\n"); return i < 0 ? -1 : i + 4; }),
    detach: () => { sock.off("data", onData); sock.off("end", onEnd); sock.off("error", onError); const rest = buf; buf = Buffer.alloc(0); return rest; },
  };
}

const NET_ERROR = {
  ECONNREFUSED: "proxy từ chối kết nối (sai IP hoặc port, hoặc proxy đang tắt)",
  ENOTFOUND: "không tìm thấy host proxy",
  EAI_AGAIN: "không tìm thấy host proxy (lỗi mạng)",
  ETIMEDOUT: "hết thời gian kết nối proxy",
  ECONNRESET: "proxy ngắt kết nối",
  EHOSTUNREACH: "không tới được máy proxy",
  ENETUNREACH: "không có mạng tới proxy",
};

function connectTo(host, port) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: host.replace(/^\[|\]$/g, ""), port });
    const t = setTimeout(() => { s.destroy(); reject(new Error("hết thời gian kết nối proxy")); }, TIMEOUT_MS);
    s.once("connect", () => { clearTimeout(t); resolve(s); });
    s.once("error", e => { clearTimeout(t); reject(new Error(NET_ERROR[e.code] || e.message)); });
  });
}

const basic = p => `Basic ${Buffer.from(`${p.username}:${p.password}`).toString("base64")}`;

/** Một kết nối qua proxy của hồ sơ tới host:port. */
async function openThrough(p, host, port) {
  const s = await connectTo(p.host, p.port);
  const r = reader(s);
  const t = setTimeout(() => s.destroy(new Error("proxy không trả lời")), TIMEOUT_MS);
  try {
    if (p.type === "http") {
      s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${p.username ? `Proxy-Authorization: ${basic(p)}\r\n` : ""}\r\n`);
      const status = (await r.head()).toString("latin1").split("\r\n")[0];
      if (!/^HTTP\/1\.[01] 200/.test(status)) {
        throw new Error(/ 407/.test(status) ? "sai tài khoản hoặc mật khẩu proxy" : `proxy trả lời: ${status.slice(9, 60)}`);
      }
    } else {
      const auth = !!p.username;
      s.write(Buffer.from(auth ? [5, 2, 0, 2] : [5, 1, 0]));
      const [ver, method] = await r.bytes(2);
      if (ver !== 5) throw new Error("không phải proxy SOCKS5");
      if (method === 2) {
        const u = Buffer.from(p.username), pw = Buffer.from(p.password);
        s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([pw.length]), pw]));
        if ((await r.bytes(2))[1] !== 0) throw new Error("sai tài khoản hoặc mật khẩu proxy");
      } else if (method !== 0) throw new Error(auth ? "proxy SOCKS5 không nhận kiểu đăng nhập này" : "proxy SOCKS5 đòi tài khoản / mật khẩu");
      const h = Buffer.from(host.replace(/^\[|\]$/g, ""));
      s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h, Buffer.from([port >> 8, port & 255])]));
      const [, rep, , atyp] = await r.bytes(4);
      if (rep !== 0) throw new Error(`proxy SOCKS5 từ chối kết nối (mã ${rep})`);
      await r.bytes(atyp === 1 ? 6 : atyp === 4 ? 18 : (await r.bytes(1))[0] + 2);
    }
    clearTimeout(t);
    return { sock: s, rest: r.detach() };
  } catch (e) {
    clearTimeout(t);
    s.destroy();
    throw e;
  }
}

/** Kiểm tra proxy: đo thời gian kết nối, rồi hỏi IP mà trang web nhìn thấy và quốc gia (ip-api.com). */
async function testProxy(p) {
  const t0 = Date.now();
  const { sock, rest } = await openThrough(p, "ip-api.com", 80);
  const ms = Date.now() - t0;
  const body = await new Promise((resolve, reject) => {
    const chunks = [rest];
    const t = setTimeout(() => { sock.destroy(); reject(new Error("proxy không trả lời khi hỏi IP")); }, TIMEOUT_MS);
    sock.on("data", d => chunks.push(d));
    sock.on("error", e => { clearTimeout(t); reject(e); });
    sock.on("close", () => { clearTimeout(t); resolve(Buffer.concat(chunks).toString("utf8")); });
    sock.write("GET /json/?fields=status,message,country,city,query&lang=vi HTTP/1.1\r\nHost: ip-api.com\r\nConnection: close\r\n\r\n");
  });
  let info = {};
  try { info = JSON.parse(body.slice(body.indexOf("\r\n\r\n") + 4).trim()); } catch { /* proxy chạy nhưng không đọc được IP */ }
  return { ok: true, ms, ip: info.query || "", country: info.country || "", city: info.city || "" };
}

/* ───────────── Trạm chuyển tiếp cho Chrome ───────────── */
function serve(p, client) {
  const r = reader(client);
  client.on("error", () => {});
  (async () => {
    const head = (await r.head()).toString("latin1");
    const [method, target] = head.split("\r\n")[0].split(" ");
    let host, port, first;
    if (method === "CONNECT") {
      const m = target.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
      if (!m) throw new Error("bad target");
      host = m[1]; port = Number(m[2]); first = Buffer.alloc(0);
    } else {
      const u = new URL(target);
      host = u.hostname; port = Number(u.port) || 80;
      first = Buffer.from(head.replace(target, `${u.pathname}${u.search}`), "latin1");
    }
    let up;
    try { up = await openThrough(p, host, port); }
    catch { client.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n"); return; }
    const pending = r.detach();
    if (method === "CONNECT") client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (first.length) up.sock.write(first);
    if (pending.length) up.sock.write(pending);
    if (up.rest.length) client.write(up.rest);
    up.sock.on("error", () => client.destroy());
    client.on("close", () => up.sock.destroy());
    up.sock.pipe(client);
    client.pipe(up.sock);
  })().catch(() => client.destroy());
}

const relays = new Map();
const keyOf = p => JSON.stringify([p.type, p.host, p.port, p.username, p.password]);
async function relayFor(id, p) {
  const cur = relays.get(id);
  if (cur && cur.key === keyOf(p) && cur.server.listening) return cur.url;
  stopRelay(id);
  const server = net.createServer(c => serve(p, c));
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const url = `http://127.0.0.1:${server.address().port}`;
  relays.set(id, { key: keyOf(p), server, url });
  return url;
}
function stopRelay(id) {
  const cur = relays.get(id);
  if (!cur) return;
  relays.delete(id);
  cur.server.close();
}

/* ───────────── Mở / đóng Chrome của hồ sơ ───────────── */
const browsers = new Map(); // id → ChildProcess
const checking = new Set();
const isOpen = id => { const c = browsers.get(id); return !!c && c.exitCode === null && c.signalCode === null; };

/** Chrome bị đóng ép coi là bị lỗi và hỏi "Khôi phục trang?": đánh dấu là thoát bình thường. */
function cleanExit(dir) {
  const f = path.join(dir, "Default", "Preferences");
  try {
    if (!fs.existsSync(f)) return;
    const prefs = JSON.parse(fs.readFileSync(f, "utf8"));
    prefs.profile = { ...(prefs.profile || {}), exit_type: "Normal", exited_cleanly: true };
    fs.writeFileSync(f, JSON.stringify(prefs));
  } catch { /* Chrome tự ghi lại */ }
}

async function openBrowser(id) {
  const p = get(id);
  if (!p) throw new UserError("Không tìm thấy hồ sơ.");
  if (isOpen(id)) throw new UserError("Chrome của hồ sơ này đang mở.");
  const exe = findChrome();
  if (!exe) throw new UserError("Không tìm thấy Google Chrome trên máy. Hãy cài Chrome rồi thử lại.");
  // Kiểm tra proxy trước: proxy hỏng thì không mở, báo rõ lý do.
  if (p.proxy) await runCheck(id, true);
  const dir = profileDir(id);
  fs.mkdirSync(dir, { recursive: true });
  cleanExit(dir);
  const args = [`--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--hide-crash-restore-bubble"];
  if (p.proxy) {
    args.push(`--proxy-server=${await relayFor(id, p.proxy)}`, "--proxy-bypass-list=<-loopback>",
      // WebRTC không được đi đường UDP ngoài proxy (tránh lộ IP thật).
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp");
  }
  if (p.startUrl) args.push(p.startUrl);
  const child = spawn(exe, args, { stdio: "ignore" });
  browsers.set(id, child);
  child.on("exit", () => { if (browsers.get(id) === child) { browsers.delete(id); stopRelay(id); } });
  child.on("error", () => { browsers.delete(id); stopRelay(id); });
  update(id, { lastOpenAt: new Date().toISOString() });
}

function closeBrowser(id) {
  const c = browsers.get(id);
  if (!c || !isOpen(id)) return;
  spawnSync("taskkill", ["/PID", String(c.pid), "/T"], { windowsHide: true });
  setTimeout(() => { if (isOpen(id)) spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"], { windowsHide: true }); }, 4000);
}

async function runCheck(id, throwOnFail) {
  const p = get(id);
  if (!p) throw new UserError("Không tìm thấy hồ sơ.");
  if (!p.proxy) { update(id, { check: null }); return null; }
  checking.add(id);
  let check;
  try { check = { ...(await testProxy(p.proxy)), at: new Date().toISOString() }; }
  catch (e) { check = { ok: false, error: e.message, at: new Date().toISOString() }; }
  finally { checking.delete(id); }
  update(id, { check });
  if (!check.ok && throwOnFail) throw new UserError(`Proxy không dùng được: ${check.error}. Chưa mở Chrome để tránh lộ IP thật.`);
  return check;
}

/* ───────────── Đếm máy + cập nhật online (trang quản trị chung active.mrhuynh.net › 🌐 Max Proxy) ───────────── */
const UPDATE_API = process.env.MAXPROXY_API || "https://active.mrhuynh.net/maxproxy/v1/app";
const RELEASES_PAGE = "https://github.com/alltoolsmax/Max-Proxy/releases/latest";
// Chỉ gửi: mã máy đã băm, phiên bản, hệ điều hành. Không gửi proxy hay hồ sơ. MAXPROXY_OFFLINE=1 để tắt (khi thử).
const OFFLINE = process.env.MAXPROXY_OFFLINE === "1";
const app = { shop: PROXY_SHOP, update: null, job: null };

/** Mã máy: MachineGuid của Windows, băm SHA-256 (không gửi mã gốc). */
const MACHINE = (() => {
  let guid = "";
  try {
    const r = spawnSync("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"], { windowsHide: true, encoding: "utf8" });
    guid = ((r.stdout || "").match(/MachineGuid\s+REG_SZ\s+(\S+)/) || [])[1] || "";
  } catch { /* không đọc được */ }
  if (!guid) {
    const f = path.join(DATA_DIR, "machine-id");
    try { guid = fs.readFileSync(f, "utf8").trim(); } catch { guid = randomUUID(); try { fs.writeFileSync(f, guid); } catch { /* bỏ qua */ } }
  }
  return createHash("sha256").update(`maxproxy:${guid}`).digest("hex").slice(0, 32);
})();

const newer = (a, b) => {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
};

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = web(url).get(url, { headers: { "User-Agent": `MaxProxy/${VERSION}` }, timeout: 15_000 }, res => {
      let s = "";
      res.setEncoding("utf8");
      res.on("data", d => { s += d; if (s.length > 200_000) req.destroy(); });
      res.on("end", () => { try { resolve(JSON.parse(s)); } catch { reject(new Error(`máy chủ trả lời lạ (HTTP ${res.statusCode})`)); } });
    });
    req.on("timeout", () => req.destroy(new Error("hết thời gian")));
    req.on("error", reject);
  });
}
/** https cho máy chủ thật; http chỉ cho 127.0.0.1 (máy chủ thử trên máy). */
const okUrl = u => /^https:\/\/[^\s"<>]+$/.test(u) || /^http:\/\/127\.0\.0\.1[:/]/.test(u);
const web = u => (u.startsWith("http:") ? http : https);
const query = extra => `os=win&arch=x64&v=${VERSION}${extra}`;

async function ping() {
  if (OFFLINE) return;
  try { await getJson(`${UPDATE_API}/ping?${query(`&m=${MACHINE}`)}`); } catch { /* mất mạng: lần sau */ }
}

async function checkUpdate() {
  if (OFFLINE) return;
  try {
    const j = await getJson(`${UPDATE_API}/version?${query(`&iid=${MACHINE}`)}`);
    if (!j || !j.ok) return;
    if (j.links && /^https:\/\/[^\s"<>]+$/.test(j.links.shop || "")) app.shop = j.links.shop;
    app.update = j.version && j.url && okUrl(j.url) && newer(j.version, VERSION)
      ? { version: j.version, url: j.url, sha256: String(j.sha256 || "").toLowerCase(), size: Number(j.size) || 0, notes: j.notes || "", mandatory: !!j.mandatory }
      : null;
    // Bắt buộc: tự cập nhật, nhưng chỉ khi không có Chrome hồ sơ nào đang mở (trạm proxy phải sống cùng Chrome).
    if (app.update && app.update.mandatory && sea && !app.job && ![...browsers.keys()].some(isOpen)) startUpdate().catch(() => {});
  } catch { /* mất mạng: lần sau */ }
}

/** Tải file (theo chuyển hướng của GitHub) vào dest, báo tiến độ vào app.job. */
function download(url, dest, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 6) return reject(new Error("chuyển hướng quá nhiều"));
    const req = web(url).get(url, { headers: { "User-Agent": `MaxProxy/${VERSION}` }, timeout: 60_000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).href, dest, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`không tải được bản mới (HTTP ${res.statusCode})`)); }
      app.job.total = Number(res.headers["content-length"]) || app.job.total;
      const hash = createHash("sha256");
      const out = fs.createWriteStream(dest);
      res.on("data", d => { hash.update(d); app.job.got += d.length; });
      res.pipe(out);
      out.on("finish", () => resolve(hash.digest("hex")));
      out.on("error", reject);
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("mạng chậm, hết thời gian tải")));
    req.on("error", reject);
  });
}

/** Bản đã cài bằng bộ cài (có file gỡ cài đặt cạnh .exe). Bản chạy rời (portable) cập nhật thì được cài vào thư mục mặc định. */
const INSTALLED = !!sea && fs.existsSync(path.join(APP_DIR, "unins000.exe"));
const INSTALL_DIR = INSTALLED ? APP_DIR : path.join(process.env.LOCALAPPDATA || os.homedir(), "Programs", "Max Proxy");

async function startUpdate() {
  const u = app.update;
  if (!u) throw new UserError("Đang dùng bản mới nhất.");
  if (app.job && app.job.phase !== "error") throw new UserError("Đang cập nhật.");
  if ([...browsers.keys()].some(isOpen)) throw new UserError("Hãy đóng hết Chrome của các hồ sơ trước khi cập nhật.");
  const setup = path.join(os.tmpdir(), `Max-Proxy-Setup-${u.version}.exe`);
  app.job = { phase: "download", got: 0, total: u.size, error: "" };
  try {
    const sha = await download(u.url, setup);
    if (u.sha256 && sha !== u.sha256) throw new Error("file tải về bị lỗi (sai SHA-256), hãy thử lại");
    if (u.size && fs.statSync(setup).size !== u.size) throw new Error("file tải về không đủ dung lượng, hãy thử lại");
  } catch (e) {
    try { fs.rmSync(setup, { force: true }); } catch { /* bỏ qua */ }
    app.job = { ...app.job, phase: "error", error: e.message };
    throw new UserError(`Cập nhật lỗi: ${e.message}`);
  }
  app.job.phase = "restart";
  // Sau khi app này thoát: chạy bộ cài im lặng vào đúng thư mục, rồi mở lại app.
  // Dùng VBScript (wscript): chạy ẩn hoàn toàn. File .cmd thì Windows 11 hiện cửa sổ Terminal cho tasklist/find/ping,
  // khách đóng cửa sổ đó là app không được mở lại; PowerShell tách riêng khỏi app thì không chạy.
  const vbs = path.join(os.tmpdir(), "max-proxy-update.vbs");
  const lines = [
    'On Error Resume Next',
    'Set sh = CreateObject("WScript.Shell")',
    'Set env = sh.Environment("Process")',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")',
    'For i = 1 To 120',
    '  If wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId=" & env("MP_PID")).Count = 0 Then Exit For',
    '  WScript.Sleep 500',
    'Next',
    'q = Chr(34)',
    'sh.Run q & env("MP_SETUP") & q & " /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /DIR=" & q & env("MP_DIR") & q, 0, True',
    'fso.DeleteFile env("MP_SETUP"), True',
    'app = q & env("MP_DIR") & "\\Max Proxy.exe" & q',
    'If env("MP_OLD") <> "" Then app = app & " --import-data " & q & env("MP_OLD") & q',
    'sh.Run app, 1, False',
    'fso.DeleteFile WScript.ScriptFullName, True',
    '',
  ];
  fs.writeFileSync(vbs, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(lines.join("\r\n"), "utf16le")]));
  const env = { ...process.env, MP_PID: String(process.pid), MP_SETUP: setup, MP_DIR: INSTALL_DIR };
  delete env.MP_OLD;
  // Bản chạy rời: hồ sơ đang nằm cạnh file .exe cũ, mang sang bản cài.
  if (!INSTALLED && path.resolve(DATA_DIR) !== path.resolve(path.join(INSTALL_DIR, "data"))) env.MP_OLD = DATA_DIR;
  spawn("wscript.exe", ["//B", "//NoLogo", vbs], { env, detached: true, stdio: "ignore", windowsHide: true }).unref();
  setTimeout(() => {
    if (uiProc && uiProc.exitCode === null) spawnSync("taskkill", ["/PID", String(uiProc.pid), "/T", "/F"], { windowsHide: true });
    process.exit(0);
  }, 1500);
}

/** Bản chạy rời vừa được cài: chép hồ sơ và proxy từ thư mục cũ sang (chỉ khi bản cài chưa có gì). */
function importData() {
  const k = process.argv.indexOf("--import-data");
  const from = k > 0 ? process.argv[k + 1] : "";
  if (!from || path.resolve(from) === path.resolve(DATA_DIR) || !fs.existsSync(path.join(from, "profiles.json")) || fs.existsSync(FILE)) return;
  const skip = path.join(path.resolve(from), "_ui");
  try {
    fs.cpSync(from, DATA_DIR, { recursive: true, filter: s => { const r = path.resolve(s); return r !== skip && !r.startsWith(skip + path.sep); } });
  } catch (e) { log(`import: ${e.message}`); }
}

function appInfo() {
  return { version: VERSION, update: app.update, job: app.job, shop: app.shop, selfUpdate: !!sea };
}

/* ───────────── Máy chủ giao diện ───────────── */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = "";
    req.on("data", d => { s += d; if (s.length > 2_000_000) req.destroy(); });
    req.on("end", () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new UserError("Dữ liệu gửi lên không đúng.")); } });
    req.on("error", reject);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
const cleanName = v => (typeof v === "string" ? v.trim().slice(0, 120) : "");
function cleanUrl(v) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  const u = /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`;
  try { const x = new URL(u); if (x.protocol !== "http:" && x.protocol !== "https:") throw 0; return x.href; }
  catch { throw new UserError("Trang mở sẵn không phải địa chỉ web hợp lệ."); }
}

async function api(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
  const m = req.method;
  if (parts[1] === "profiles" && parts.length === 2) {
    if (m === "GET") return send(res, 200, { profiles: list().map(view), chrome: !!findChrome() });
    if (m === "POST") {
      const b = await readBody(req);
      const name = cleanName(b.name);
      if (!name) throw new UserError("Hãy đặt tên cho hồ sơ.");
      const p = { id: randomUUID(), name, startUrl: cleanUrl(b.startUrl), proxy: readProxy(b.proxy, null), check: null, createdAt: new Date().toISOString() };
      save([...list(), p]);
      if (p.proxy) await runCheck(p.id, false);
      return send(res, 200, { profile: view(get(p.id)) });
    }
  }
  if (parts[1] === "import" && m === "POST") {
    const b = await readBody(req);
    const prefix = cleanName(b.prefix) || "Hồ sơ";
    const lines = String(b.text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const bad = [], made = [];
    const all = list();
    let n = all.length;
    for (const line of lines) {
      try {
        const px = readProxy(parseProxyText(line, b.type === "socks5" ? "socks5" : "http"), null);
        if (!px) throw 0;
        n += 1;
        const p = { id: randomUUID(), name: `${prefix} ${String(n).padStart(2, "0")}`, startUrl: cleanUrl(b.startUrl), proxy: px, check: null, createdAt: new Date().toISOString() };
        all.push(p); made.push(p.id);
      } catch { bad.push(line.slice(0, 60)); }
    }
    save(all);
    return send(res, 200, { made: made.length, bad });
  }
  if (parts[1] === "shop" && m === "POST") {
    // Trang mua proxy (link đặt ở trang quản trị, mặc định proxy.info.vn): mở trong trình duyệt mặc định của máy.
    spawn("cmd", ["/c", "start", "", app.shop], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
    return send(res, 200, { ok: true });
  }
  if (parts[1] === "open" && m === "POST") {
    const b = await readBody(req);
    const to = Object.prototype.hasOwnProperty.call(APP_LINKS, b.to) ? APP_LINKS[b.to] : null;
    if (!to) throw new UserError("Không có liên kết này.");
    spawn("cmd", ["/c", "start", "", to], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
    return send(res, 200, { ok: true });
  }
  if (parts[1] === "app" && parts.length === 2 && m === "GET") return send(res, 200, appInfo());
  if (parts[1] === "app" && parts[2] === "check" && m === "POST") { await checkUpdate(); return send(res, 200, appInfo()); }
  if (parts[1] === "app" && parts[2] === "update" && m === "POST") {
    if (!sea) {
      // Bản chạy bằng Node (mã nguồn): mở trang tải bản mới.
      spawn("cmd", ["/c", "start", "", RELEASES_PAGE], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
      return send(res, 200, { ...appInfo(), opened: true });
    }
    // Lỗi ngay từ đầu (Chrome hồ sơ đang mở, thư mục không ghi được…) thì báo luôn; còn lại tải ngầm, màn hình theo dõi tiến độ.
    const started = startUpdate();
    started.catch(() => {});
    const early = await Promise.race([started.then(() => null, e => e), new Promise(r => setTimeout(r, 300, null))]);
    if (early) throw early;
    return send(res, 200, appInfo());
  }
  if (parts[1] === "test-proxy" && m === "POST") {
    const b = await readBody(req);
    const old = b.id ? (get(b.id) || {}).proxy : null;
    const px = readProxy(b.proxy, old);
    if (!px) throw new UserError("Hãy nhập Host và Port của proxy.");
    try { return send(res, 200, await testProxy(px)); }
    catch (e) { return send(res, 200, { ok: false, error: e.message }); }
  }
  if (parts[1] === "profiles" && parts.length >= 3) {
    const id = parts[2];
    const p = get(id);
    if (!p) throw new UserError("Không tìm thấy hồ sơ.");
    const act = parts[3];
    if (!act && m === "PUT") {
      const b = await readBody(req);
      const patch = {};
      if ("name" in b) { patch.name = cleanName(b.name); if (!patch.name) throw new UserError("Tên hồ sơ không được để trống."); }
      if ("startUrl" in b) patch.startUrl = cleanUrl(b.startUrl);
      if ("proxy" in b) {
        if (isOpen(id)) throw new UserError("Đóng Chrome của hồ sơ này trước khi đổi proxy.");
        patch.proxy = readProxy(b.proxy, p.proxy);
        patch.check = null;
      }
      update(id, patch);
      if ("proxy" in b && patch.proxy) await runCheck(id, false);
      return send(res, 200, { profile: view(get(id)) });
    }
    if (!act && m === "DELETE") {
      closeBrowser(id);
      for (let i = 0; i < 20 && isOpen(id); i++) await new Promise(r => setTimeout(r, 300));
      save(list().filter(x => x.id !== id));
      stopRelay(id);
      try { fs.rmSync(profileDir(id), { recursive: true, force: true }); } catch { /* Chrome còn giữ file: để lại thư mục */ }
      return send(res, 200, { ok: true });
    }
    if (m === "POST" && act === "open") { await openBrowser(id); return send(res, 200, { ok: true }); }
    if (m === "POST" && act === "close") { closeBrowser(id); return send(res, 200, { ok: true }); }
    if (m === "POST" && act === "check") return send(res, 200, { check: await runCheck(id, false) });
    if (m === "POST" && act === "folder") {
      fs.mkdirSync(profileDir(id), { recursive: true });
      spawn("explorer.exe", [profileDir(id)], { stdio: "ignore", detached: true }).unref();
      return send(res, 200, { ok: true });
    }
  }
  send(res, 404, { error: "Không có chức năng này." });
}

let uiProc = null;
function openUi() {
  const exe = findChrome();
  if (!exe) { spawn("cmd", ["/c", "start", "", ORIGIN], { windowsHide: true, detached: true, stdio: "ignore" }).unref(); return; }
  if (uiProc && uiProc.exitCode === null) {
    // Cửa sổ đã mở: Chrome cùng thư mục giao diện chỉ đưa nó lên trước.
    spawn(exe, [`--user-data-dir=${UI_DIR}`, `--app=${ORIGIN}/`], { stdio: "ignore" });
    return;
  }
  uiProc = spawn(exe, [`--user-data-dir=${UI_DIR}`, `--app=${ORIGIN}/`, "--window-size=1060,820", "--no-first-run",
    "--no-default-browser-check", "--disable-background-mode", "--hide-crash-restore-bubble"], { stdio: "ignore" });
}

const server = http.createServer(async (req, res) => {
  try {
    // Chỉ nhận yêu cầu từ chính giao diện của app (trang web khác không gọi được).
    if (req.headers.host !== `127.0.0.1:${PORT}`) return send(res, 403, { error: "forbidden" });
    const url = new URL(req.url, ORIGIN);
    if (url.pathname === "/ping") return send(res, 200, { app: "max-proxy" });
    if (url.pathname === "/show" && req.method === "POST") { openUi(); return send(res, 200, { ok: true }); }
    if (url.pathname.startsWith("/api/")) {
      if (req.method !== "GET" && req.headers.origin !== ORIGIN) return send(res, 403, { error: "forbidden" });
      if (req.method === "GET" && req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return send(res, 403, { error: "forbidden" });
      return await api(req, res, url);
    }
    const appLogo = url.pathname.match(/^\/apps\/([a-z]+)\.png$/);
    if (appLogo && Object.prototype.hasOwnProperty.call(APP_LINKS, appLogo[1])) {
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
      return res.end(APP_LOGO(appLogo[1]));
    }
    if (url.pathname === "/logo.png") {
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" });
      return res.end(LOGO());
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(UI_HTML());
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, e instanceof UserError ? 400 : 500, { error: e instanceof UserError ? e.message : `Lỗi: ${e.message}` });
  }
});

/** App đã chạy sẵn: chỉ bảo nó mở lại cửa sổ rồi thoát. */
function showExisting() {
  const req = http.request({ host: "127.0.0.1", port: PORT, path: "/show", method: "POST" }, () => process.exit(0));
  req.on("error", () => process.exit(1));
  req.end();
}

server.on("error", e => { if (e.code === "EADDRINUSE") showExisting(); else { log(e); process.exit(1); } });
server.listen(PORT, "127.0.0.1", () => {
  importData();
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  log(`Max Proxy: ${ORIGIN}`);
  if (!process.argv.includes("--no-ui")) openUi();
  // Báo máy đang dùng (mỗi 30 phút) và hỏi bản mới (mỗi 6 giờ).
  ping(); setInterval(ping, 30 * 60 * 1000);
  setTimeout(checkUpdate, 3000); setInterval(checkUpdate, 6 * 60 * 60 * 1000);
  // File của cách cập nhật cũ (1.3.0) còn sót lại.
  if (sea) try { fs.rmSync(`${process.execPath}.new`, { force: true }); } catch { /* bỏ qua */ }
  // Tự tắt khi cửa sổ app đã đóng và không còn Chrome hồ sơ nào mở (trạm proxy phải sống cùng Chrome).
  setInterval(() => {
    const uiAlive = uiProc && uiProc.exitCode === null;
    const anyOpen = [...browsers.keys()].some(isOpen);
    if (uiProc && !uiAlive && !anyOpen) process.exit(0);
  }, 5000);
});
