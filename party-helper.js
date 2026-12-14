'use strict';

const net = require('net');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

// --- Paths & Config ---
const BASE_DIR = __dirname;
const CONFIG_PATH = path.join(BASE_DIR, 'config.json');
const ALIASES_PATH = path.join(BASE_DIR, 'aliases.json');
const BACKUPS_DIR = path.join(BASE_DIR, 'backups');
const RECENT_ALL_PATH = path.join(BACKUPS_DIR, 'recent-all.json');
const LOG_PATH = path.join(BASE_DIR, 'helper.log');
const PID_PATH = path.join(BASE_DIR, 'helper.pid');

const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const SHADEFALL_DATA_DIR = path.join(LOCAL_APPDATA, 'Shadefall');
const STATE_PATH = path.join(SHADEFALL_DATA_DIR, 'state.json');
const LISTS_DIR = path.join(SHADEFALL_DATA_DIR, 'lists');

const STEAMID64_BASE = 76561197960265728n;
const FOLLOW_SHADEFALL = process.argv.includes('--follow-shadefall');
const SELF_TEST = process.argv.includes('--self-test');
const PROBE_ONCE = process.argv.includes('--probe');

const DEFAULT_CONFIG = {
  shadefallDir: path.join(os.homedir(), 'Documents', 'Shadefall'),
  localSteamId64: '',
  pollIntervalMs: 3000,
  announceUnassignedAfterMs: 8000,
  announceTeamSwitch: true,
  announceLeave: true,
  announceListMarks: true,
  excludeKindLabels: [],
  aliasSyncPort: 8731,
  showInGameNameWithAlias: true,
};

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

const CONFIG = loadConfig();

// --- Logger ---
function log(msg) {
  const ts = new Date().toTimeString().slice(0, 8);
  const line = `[${ts}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_PATH, line + '\n', 'utf8');
  } catch {}
}

// Rotate helper.log once it exceeds 1 MB.
try {
  if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 1024 * 1024) {
    fs.writeFileSync(LOG_PATH, '', 'utf8');
  }
} catch {}

// --- Single-Instance Guard ---
function isProcessAlive(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquirePidLock() {
  if (SELF_TEST) return true;
  try {
    if (fs.existsSync(PID_PATH)) {
      const oldPid = parseInt(fs.readFileSync(PID_PATH, 'utf8').trim(), 10);
      if (oldPid && oldPid !== process.pid && isProcessAlive(oldPid)) {
        log(`Another helper instance (pid=${oldPid}) is already running. Exiting.`);
        return false;
      }
    }
    fs.writeFileSync(PID_PATH, String(process.pid), 'utf8');
  } catch {}
  return true;
}

function releasePidLock() {
  try {
    if (fs.existsSync(PID_PATH)) {
      const pid = parseInt(fs.readFileSync(PID_PATH, 'utf8').trim(), 10);
      if (pid === process.pid) fs.unlinkSync(PID_PATH);
    }
  } catch {}
}

// --- Shadefall State, Followed Lists, & Custom Aliases ---
let stateMtime = 0;
let aliasesMtime = 0;
let listsLoaded = false;

let rconPort = 56010;
let rconPassword = '';
let tfDir = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Team Fortress 2\\tf';
let markKinds = new Map(); // kind_id -> label
let userMarksBySteamId = new Map(); // steamId64 -> Set<label>
let listMarksBySteamId = new Map(); // steamId64 -> Set<label>
let aliasesBySteamId = new Map(); // steamId64 -> alias

function loadLists(followedLists) {
  const map = new Map();
  if (!CONFIG.announceListMarks || !Array.isArray(followedLists) || !fs.existsSync(LISTS_DIR)) {
    listMarksBySteamId = map;
    return;
  }

  // Build a lookup table from followed list ID/title to its linked mark kind.
  const byTitle = new Map();
  for (const fl of followedLists) {
    if (!fl || !fl.links) continue;
    if (fl.id) byTitle.set(String(fl.id).toLowerCase(), fl.links);
    if (fl.title) byTitle.set(String(fl.title).toLowerCase(), fl.links);
  }

  let files = [];
  try {
    files = fs.readdirSync(LISTS_DIR).filter((f) => f.endsWith('.json'));
  } catch {
    return;
  }

  let totalEntries = 0;
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(LISTS_DIR, file), 'utf8'));
      const title = String(data?.file_info?.title || '').toLowerCase();
      const links = byTitle.get(title) || null;
      if (!links || !Array.isArray(data.players)) continue;

      for (const p of data.players) {
        const sid = String(p?.steamid || '');
        if (!/^\d{17}$/.test(sid)) continue;
        const attrs = Array.isArray(p.attributes) ? p.attributes : [];
        for (const attr of attrs) {
          const kindId = links[attr];
          if (!kindId) continue;
          const label = markKinds.get(kindId);
          if (!label) continue;
          if (!map.has(sid)) map.set(sid, new Set());
          map.get(sid).add(label);
          totalEntries++;
        }
      }
    } catch {}
  }

  listMarksBySteamId = map;
  listsLoaded = true;
  log(`Loaded community list marks: ${map.size} players (${totalEntries} tags)`);
}

function reloadStateIfNeeded() {
  try {
    if (!fs.existsSync(STATE_PATH)) return;
    const st = fs.statSync(STATE_PATH);
    if (st.mtimeMs === stateMtime) return;
    stateMtime = st.mtimeMs;

    const data = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (Number.isInteger(data.rcon_port) && data.rcon_port > 0) rconPort = data.rcon_port;
    if (typeof data.rcon_password === 'string') rconPassword = data.rcon_password;
    if (typeof data.last_tf_dir === 'string' && data.last_tf_dir) tfDir = data.last_tf_dir;

    const kinds = new Map();
    for (const k of data.mark_kinds || []) {
      if (k && k.id && k.label) kinds.set(k.id, String(k.label));
    }
    markKinds = kinds;

    const marks = new Map();
    for (const m of data.marks || []) {
      if (!m || !m.steam_id || !m.kind_id) continue;
      const label = kinds.get(m.kind_id);
      if (!label) continue;
      const sid = String(m.steam_id);
      if (!marks.has(sid)) marks.set(sid, new Set());
      marks.get(sid).add(label);
    }
    userMarksBySteamId = marks;

    if (!listsLoaded) {
      loadLists(data.followed_lists);
    }

    log(`Loaded state.json: port=${rconPort}, kinds=${kinds.size}, marked=${marks.size}`);
  } catch (err) {
    log(`Failed reading state.json: ${err.message}`);
  }
}

function reloadAliasesIfNeeded() {
  try {
    if (!fs.existsSync(ALIASES_PATH)) {
      if (aliasesMtime !== 0) {
        aliasesMtime = 0;
        aliasesBySteamId = new Map();
      }
      return;
    }
    const st = fs.statSync(ALIASES_PATH);
    if (st.mtimeMs === aliasesMtime) return;
    aliasesMtime = st.mtimeMs;

    const raw = JSON.parse(fs.readFileSync(ALIASES_PATH, 'utf8'));
    const map = new Map();
    for (const [sid, val] of Object.entries(raw || {})) {
      if (!/^\d{17}$/.test(sid)) continue;
      const alias = typeof val === 'string' ? val.trim() : String(val?.alias || '').trim();
      if (alias) map.set(sid, alias);
    }
    aliasesBySteamId = map;
    log(`Loaded aliases.json: ${map.size} custom aliases`);
  } catch {}
}

function getMarkLabels(steamId) {
  if (!steamId || steamId === CONFIG.localSteamId64) return [];
  const excluded = new Set((CONFIG.excludeKindLabels || []).map((s) => s.toLowerCase()));
  const labels = new Set();
  const u = userMarksBySteamId.get(steamId);
  if (u) for (const l of u) if (!excluded.has(l.toLowerCase())) labels.add(l);
  const c = listMarksBySteamId.get(steamId);
  if (c) for (const l of c) if (!excluded.has(l.toLowerCase())) labels.add(l);
  return Array.from(labels);
}

function formatDisplayName(steamId, inGameName) {
  const alias = aliasesBySteamId.get(steamId);
  const name = (inGameName || steamId).trim();
  if (alias && alias.toLowerCase() !== name.toLowerCase()) {
    return `${name} (${alias})`;
  }
  return name;
}

// --- Localhost HTTP Server (Browser Alias Sync & Recent Backups) ---
const ALLOWED_ORIGINS = new Set(['http://127.0.0.1:8730', 'http://localhost:8730']);
let aliasServer = null;

function applyAliasesObject(raw) {
  const map = new Map();
  const normalized = {};
  for (const [sid, val] of Object.entries(raw || {})) {
    if (!/^\d{17}$/.test(sid)) continue;
    const alias = typeof val === 'string' ? val.trim() : String(val?.alias || '').trim();
    if (!alias) continue;
    map.set(sid, alias);
    normalized[sid] = typeof val === 'object' && val !== null
      ? { alias, lastName: String(val.lastName || ''), updatedAt: Number(val.updatedAt) || Date.now() }
      : { alias, lastName: '', updatedAt: Date.now() };
  }
  aliasesBySteamId = map;
  try {
    fs.writeFileSync(ALIASES_PATH, JSON.stringify(normalized, null, 2), 'utf8');
    aliasesMtime = fs.statSync(ALIASES_PATH).mtimeMs;
  } catch (err) {
    log(`Failed writing aliases.json: ${err.message}`);
  }
  log(`Synced aliases from browser: ${map.size} custom alias(es)`);
  return map.size;
}

function saveRecentBackupBatch(playersObj, kind = 'batch') {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });

  const cleanBatch = {};
  for (const [sid, val] of Object.entries(playersObj || {})) {
    if (!/^\d{17}$/.test(sid) || !val || typeof val !== 'object') continue;
    cleanBatch[sid] = val;
  }
  const batchCount = Object.keys(cleanBatch).length;
  if (batchCount === 0) return { batchCount: 0, totalCount: 0, file: '' };

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const prefix = kind === 'manual' ? 'recent-manual' : 'recent-batch';
  const batchFile = `${prefix}-${stamp}_${batchCount}p.json`;
  const batchPath = path.join(BACKUPS_DIR, batchFile);
  fs.writeFileSync(batchPath, JSON.stringify(cleanBatch, null, 2), 'utf8');

  // Merge batch into backups/recent-all.json (deduplicated master archive).
  let merged = {};
  try {
    if (fs.existsSync(RECENT_ALL_PATH)) {
      merged = JSON.parse(fs.readFileSync(RECENT_ALL_PATH, 'utf8')) || {};
    }
  } catch {
    merged = {};
  }

  for (const [sid, incoming] of Object.entries(cleanBatch)) {
    const prev = merged[sid];
    if (!prev) {
      merged[sid] = incoming;
    } else {
      const prevNames = Array.from(new Set([
        ...(Array.isArray(incoming.prevNames) ? incoming.prevNames : []),
        ...(Array.isArray(prev.prevNames) ? prev.prevNames : []),
        ...(prev.name && incoming.name && prev.name !== incoming.name ? [prev.name] : []),
      ])).slice(0, 10);
      merged[sid] = {
        ...prev,
        ...incoming,
        firstSeen: Math.min(Number(prev.firstSeen) || Infinity, Number(incoming.firstSeen) || Infinity) || incoming.lastSeen || 0,
        lastSeen: Math.max(Number(prev.lastSeen) || 0, Number(incoming.lastSeen) || 0),
        metCount: Math.max(Number(prev.metCount) || 1, Number(incoming.metCount) || 1),
        prevNames,
      };
    }
  }
  fs.writeFileSync(RECENT_ALL_PATH, JSON.stringify(merged, null, 2), 'utf8');

  const totalCount = Object.keys(merged).length;
  log(`Saved recent backup: ${batchFile} (${batchCount} players, total archive=${totalCount})`);
  return { batchCount, totalCount, file: batchFile };
}

function clearRecentBackups() {
  let deleted = 0;
  if (fs.existsSync(BACKUPS_DIR)) {
    for (const name of fs.readdirSync(BACKUPS_DIR)) {
      if (!/^recent-.*\.json$/i.test(name)) continue;
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, name));
        deleted++;
      } catch (err) {
        log(`Failed deleting backup file ${name}: ${err.message}`);
      }
    }
  }
  log(`Cleared local recent backup JSON files: ${deleted} file(s) removed`);
  return { deleted };
}

function startAliasSyncServer() {
  const port = Number(CONFIG.aliasSyncPort) || 8731;
  aliasServer = http.createServer((req, res) => {
    const origin = req.headers.origin || '';
    if (ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url === '/aliases' && req.method === 'GET') {
      const obj = {};
      for (const [sid, alias] of aliasesBySteamId.entries()) obj[sid] = alias;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
      return;
    }

    if (req.url === '/aliases' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2 * 1024 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end('{"error":"invalid json object"}');
            return;
          }
          const count = applyAliasesObject(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, count }));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end('{"error":"bad json"}');
        }
      });
      return;
    }

    if (req.url === '/recent-backup' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 20 * 1024 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const players = parsed && typeof parsed.players === 'object' ? parsed.players : parsed;
          const kind = parsed && parsed.kind === 'manual' ? 'manual' : 'batch';
          if (!players || typeof players !== 'object' || Array.isArray(players)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end('{"error":"invalid payload"}');
            return;
          }
          const result = saveRecentBackupBatch(players, kind);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, ...result }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message || 'bad json' }));
        }
      });
      return;
    }

    if (req.url === '/recent-backup/clear' && req.method === 'POST') {
      try {
        const result = clearRecentBackups();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...result }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message || 'failed to clear backups' }));
      }
      return;
    }

    res.writeHead(404);
    res.end();
  });

  aliasServer.on('error', (err) => {
    log(`Alias sync server warning (127.0.0.1:${port}): ${err.code || err.message}`);
  });

  aliasServer.listen(port, '127.0.0.1', () => {
    log(`Alias sync server listening on http://127.0.0.1:${port}/aliases`);
  });
}

// --- Source RCON Client (Zero-Dependency Node.js) ---
const SERVERDATA_AUTH = 3;
const SERVERDATA_AUTH_RESPONSE = 2;
const SERVERDATA_EXECCOMMAND = 2;
const SERVERDATA_RESPONSE_VALUE = 0;

function encodeRconPacket(id, type, body) {
  const bodyBuf = Buffer.from(body, 'utf8');
  const size = 4 + 4 + bodyBuf.length + 2;
  const buf = Buffer.alloc(4 + size);
  buf.writeInt32LE(size, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  buf.writeUInt8(0, 12 + bodyBuf.length);
  buf.writeUInt8(0, 13 + bodyBuf.length);
  return buf;
}

class RconClient {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.authenticated = false;
    this.connecting = false;
    this.buffer = Buffer.alloc(0);
    this.nextId = 10;
    this.pending = null; // { id, sentinelId, chunks, resolve, reject, timer }
    this.queue = [];
    this.lastConnectFailLog = 0;
  }

  connect(host, port, password) {
    if (this.connected && this.authenticated) return Promise.resolve();
    if (this.connecting) return Promise.reject(new Error('connecting'));
    if (!password) return Promise.reject(new Error('no password'));

    this.connecting = true;
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host, port });
      this.socket = sock;
      this.buffer = Buffer.alloc(0);

      const authId = this.nextId++;
      let settled = false;

      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(authTimer);
        this.connecting = false;
        if (err) {
          this.disconnect();
          reject(err);
        } else {
          this.connected = true;
          this.authenticated = true;
          log(`RCON connected + authenticated on ${host}:${port}`);
          resolve();
        }
      };

      const authTimer = setTimeout(() => {
        const now = Date.now();
        if (now - this.lastConnectFailLog > 30000) {
          this.lastConnectFailLog = now;
          log(`RCON auth timeout on ${host}:${port}`);
        }
        finish(new Error('RCON auth timeout'));
      }, 4000);

      sock.on('connect', () => {
        sock.write(encodeRconPacket(authId, SERVERDATA_AUTH, password));
      });

      sock.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        this._drainPackets((pkt) => {
          if (!this.authenticated) {
            if (pkt.type === SERVERDATA_AUTH_RESPONSE) {
              if (pkt.id === -1) {
                log(`RCON auth refused on ${host}:${port} (password mismatch)`);
                finish(new Error('RCON auth refused'));
              } else if (pkt.id === authId) {
                finish(null);
              }
            }
          } else {
            this._handlePacket(pkt);
          }
        });
      });

      sock.on('error', (err) => {
        if (!settled) {
          const now = Date.now();
          if (now - this.lastConnectFailLog > 30000) {
            this.lastConnectFailLog = now;
            log(`Waiting for TF2 RCON on ${host}:${port} (${err.code || err.message})`);
          }
          finish(err);
        } else {
          this.disconnect();
        }
      });

      sock.on('close', () => {
        if (!settled) finish(new Error('RCON closed during auth'));
        else this.disconnect();
      });
    });
  }

  disconnect() {
    if (this.connected) {
      log('RCON disconnected (TF2 closed or restarted)');
    }
    this.connected = false;
    this.authenticated = false;
    this.connecting = false;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('RCON disconnected'));
      this.pending = null;
    }
    while (this.queue.length) {
      const item = this.queue.shift();
      item.reject(new Error('RCON disconnected'));
    }
    if (this.socket) {
      try { this.socket.destroy(); } catch {}
      this.socket = null;
    }
    this.buffer = Buffer.alloc(0);
  }

  _drainPackets(onPacket) {
    while (this.buffer.length >= 4) {
      const size = this.buffer.readInt32LE(0);
      if (size < 10 || size > 65536) {
        this.disconnect();
        return;
      }
      if (this.buffer.length < 4 + size) break;
      const id = this.buffer.readInt32LE(4);
      const type = this.buffer.readInt32LE(8);
      const bodyLen = Math.max(0, size - 10);
      const body = this.buffer.slice(12, 12 + bodyLen).toString('utf8');
      this.buffer = this.buffer.slice(4 + size);
      onPacket({ id, type, body });
    }
  }

  _handlePacket(pkt) {
    if (!this.pending) return;
    if (pkt.id === this.pending.sentinelId) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      p.resolve(p.chunks.join(''));
      this._pumpQueue();
      return;
    }
    if (pkt.id === this.pending.id) {
      this.pending.chunks.push(pkt.body);
    }
  }

  exec(command, timeoutMs = 2500) {
    return new Promise((resolve, reject) => {
      if (!this.connected || !this.authenticated || !this.socket) {
        reject(new Error('RCON not connected'));
        return;
      }
      this.queue.push({ command, timeoutMs, resolve, reject });
      if (!this.pending) this._pumpQueue();
    });
  }

  _pumpQueue() {
    if (this.pending || !this.queue.length || !this.socket || !this.authenticated) return;
    const item = this.queue.shift();
    const id = this.nextId++;
    const sentinelId = this.nextId++;
    if (this.nextId > 0x7ffffff0) this.nextId = 10;

    const timer = setTimeout(() => {
      if (this.pending && this.pending.id === id) {
        const p = this.pending;
        this.pending = null;
        // Resolve with any chunks received before the timeout.
        p.resolve(p.chunks.join(''));
        this._pumpQueue();
      }
    }, item.timeoutMs);

    this.pending = {
      id,
      sentinelId,
      chunks: [],
      resolve: item.resolve,
      reject: item.reject,
      timer,
    };

    try {
      this.socket.write(encodeRconPacket(id, SERVERDATA_EXECCOMMAND, item.command));
      // A sentinel packet marks the end of a multi-packet Source RCON response.
      this.socket.write(encodeRconPacket(sentinelId, SERVERDATA_RESPONSE_VALUE, ''));
    } catch (err) {
      clearTimeout(timer);
      this.pending = null;
      item.reject(err);
      this.disconnect();
    }
  }
}

// --- TF2 g15_dumpplayer Parser ---
const TEAM_NAMES = {
  0: 'UNASSIGNED',
  1: 'SPEC',
  2: 'RED',
  3: 'BLU',
};

function parseG15Dump(output) {
  const slots = new Map();
  const ensure = (idx) => {
    if (!slots.has(idx)) {
      slots.set(idx, { index: idx, name: '', accountId: 0, team: 0, connected: false, valid: true });
    }
    return slots.get(idx);
  };

  const lines = String(output || '').split(/\r?\n/);
  for (const line of lines) {
    let m;
    if ((m = /m_szName\[(\d+)\]\s+string\s+\((.*)\)$/.exec(line))) {
      ensure(Number(m[1])).name = m[2];
    } else if ((m = /m_iAccountID\[(\d+)\]\s+integer\s+\((\d+)\)/.exec(line))) {
      ensure(Number(m[1])).accountId = Number(m[2]);
    } else if ((m = /m_iTeam\[(\d+)\]\s+integer\s+\((-?\d+)\)/.exec(line))) {
      ensure(Number(m[1])).team = Number(m[2]);
    } else if ((m = /m_bConnected\[(\d+)\]\s+bool\s+\((true|false)\)/i.exec(line))) {
      ensure(Number(m[1])).connected = m[2].toLowerCase() === 'true';
    } else if ((m = /m_bValid\[(\d+)\]\s+bool\s+\((true|false)\)/i.exec(line))) {
      ensure(Number(m[1])).valid = m[2].toLowerCase() === 'true';
    }
  }

  const players = [];
  for (const s of slots.values()) {
    if (!s.connected || !s.valid) continue;
    if (!s.accountId || s.accountId <= 0) continue; // skip bots & empty slots
    const steamId64 = (STEAMID64_BASE + BigInt(s.accountId)).toString();
    players.push({
      steamId: steamId64,
      name: s.name || steamId64,
      team: s.team,
      teamName: TEAM_NAMES[s.team] || '',
    });
  }
  return players;
}

// --- TF2 console.log Event Parser (Leave / Kick / Map Change) ---
const LEAVE_RE = /^(?:\d{2}\/\d{2}\/\d{4}\s+-\s+\d{2}:\d{2}:\d{2}:\s+)?(.+?)\s+left the game\s+\((.+)\)\s*$/;
const SELF_DISCONNECT_RE = /Disconnecting from|Sending request to abandon|Host_EndGame|Shutdown function/;

function parseLeaveLine(line) {
  const m = LEAVE_RE.exec(line);
  if (!m) return null;
  return { name: m[1].trim(), reason: m[2].trim() };
}

// --- Party Chat Queue (Sanitization & Rate Limiting) ---
function sanitizeForPartyChat(text) {
  return String(text || '')
    .replace(/["\r\n;]/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 210);
}

const rcon = new RconClient();
const chatQueue = [];
let chatDraining = false;

function queuePartyChat(message) {
  const safe = sanitizeForPartyChat(message);
  if (!safe) return;
  chatQueue.push(safe);
  drainPartyChat();
}

async function drainPartyChat() {
  if (chatDraining) return;
  chatDraining = true;
  try {
    while (chatQueue.length) {
      const msg = chatQueue.shift();
      if (!rcon.connected || !rcon.authenticated) break;
      try {
        await rcon.exec(`tf_party_chat "${msg}"`, 1500);
        log(`PARTY CHAT -> ${msg}`);
      } catch (err) {
        log(`Failed sending party chat: ${err.message}`);
      }
      if (chatQueue.length) {
        await new Promise((r) => setTimeout(r, 380));
      }
    }
  } finally {
    chatDraining = false;
  }
}

// --- Match State Tracker ---
// activePlayers: steamId -> { steamId, name, team, firstSeenMs, announcedJoin, announcedTeam, missingPolls, leftAnnounced }
let activePlayers = new Map();
let inMatch = false;
let emptyPolls = 0;

function resetMatchState(why) {
  if (activePlayers.size > 0 || inMatch) {
    log(`Match state cleared (${why})`);
  }
  activePlayers = new Map();
  inMatch = false;
  emptyPolls = 0;
}

function handleConsoleLine(line) {
  if (!line) return;
  if (SELF_DISCONNECT_RE.test(line)) {
    resetMatchState('local player disconnected');
    return;
  }
  if (!CONFIG.announceLeave || !inMatch) return;

  const leave = parseLeaveLine(line);
  if (!leave) return;

  // Match a disconnected player by in-game name among currently active players.
  for (const rec of activePlayers.values()) {
    if (rec.leftAnnounced) continue;
    if (rec.name.trim() === leave.name.trim()) {
      const labels = getMarkLabels(rec.steamId);
      if (labels.length) {
        rec.leftAnnounced = true;
        const tag = `[${labels.join(' / ')}]`;
        const who = formatDisplayName(rec.steamId, rec.name);
        queuePartyChat(`${tag} ${who} left (${leave.reason})`);
      }
      break;
    }
  }
}

async function pollG15() {
  reloadStateIfNeeded();
  reloadAliasesIfNeeded();

  if (!rconPassword) return;
  if (!rcon.connected || !rcon.authenticated) {
    try {
      await rcon.connect('127.0.0.1', rconPort, rconPassword);
    } catch {
      return;
    }
  }

  let raw = '';
  try {
    raw = await rcon.exec('g15_dumpplayer', 2500);
  } catch {
    return;
  }

  const players = parseG15Dump(raw);
  const now = Date.now();

  if (players.length === 0) {
    emptyPolls++;
    if (emptyPolls >= 2) {
      resetMatchState('no players in g15_dumpplayer');
    }
    return;
  }

  emptyPolls = 0;
  inMatch = true;

  const seenNow = new Set();

  for (const p of players) {
    seenNow.add(p.steamId);
    const labels = getMarkLabels(p.steamId);
    let rec = activePlayers.get(p.steamId);

    if (!rec) {
      rec = {
        steamId: p.steamId,
        name: p.name,
        team: p.team,
        firstSeenMs: now,
        announcedJoin: false,
        announcedTeam: 0,
        missingPolls: 0,
        leftAnnounced: false,
      };
      activePlayers.set(p.steamId, rec);
    } else {
      rec.name = p.name;
      rec.team = p.team;
      rec.missingPolls = 0;
      if (rec.leftAnnounced) {
        // Player reconnected to the same match.
        rec.leftAnnounced = false;
        rec.announcedJoin = false;
        rec.announcedTeam = 0;
        rec.firstSeenMs = now;
      }
    }

    if (!labels.length) continue;

    const tag = `[${labels.join(' / ')}]`;
    const who = formatDisplayName(p.steamId, p.name);

    // 1) Announce join once assigned to RED (2) or BLU (3), or after the unassigned timeout.
    if (!rec.announcedJoin) {
      if (p.team === 2 || p.team === 3) {
        rec.announcedJoin = true;
        rec.announcedTeam = p.team;
        queuePartyChat(`${tag} ${who} joined ${TEAM_NAMES[p.team]}`);
      } else if (now - rec.firstSeenMs >= CONFIG.announceUnassignedAfterMs) {
        rec.announcedJoin = true;
        rec.announcedTeam = p.team;
        const suffix = p.team === 1 ? ' joined SPEC' : ' joined';
        queuePartyChat(`${tag} ${who}${suffix}`);
      }
    } else if (
      CONFIG.announceTeamSwitch &&
      (p.team === 2 || p.team === 3) &&
      rec.announcedTeam !== p.team
    ) {
      const prevTeam = rec.announcedTeam;
      rec.announcedTeam = p.team;
      if (prevTeam === 2 || prevTeam === 3) {
        queuePartyChat(`${tag} ${who} switched to ${TEAM_NAMES[p.team]}`);
      } else {
        queuePartyChat(`${tag} ${who} joined ${TEAM_NAMES[p.team]}`);
      }
    }
  }

  // 2) Fallback leave detection when a player disappears without a console.log entry.
  for (const [sid, rec] of activePlayers.entries()) {
    if (seenNow.has(sid)) continue;
    rec.missingPolls++;
    if (rec.missingPolls >= 2) {
      if (CONFIG.announceLeave && rec.announcedJoin && !rec.leftAnnounced) {
        const labels = getMarkLabels(sid);
        if (labels.length) {
          const tag = `[${labels.join(' / ')}]`;
          const who = formatDisplayName(sid, rec.name);
          queuePartyChat(`${tag} ${who} left the game`);
        }
      }
      activePlayers.delete(sid);
    }
  }
}

// --- TF2 console.log File Tailer ---
let logOffset = -1;
let logCarry = '';

function pollConsoleLog() {
  const consoleLogPath = path.join(tfDir, 'console.log');
  try {
    if (!fs.existsSync(consoleLogPath)) {
      logOffset = 0;
      logCarry = '';
      return;
    }
    const st = fs.statSync(consoleLogPath);
    if (logOffset < 0) {
      // Start tailing from EOF on startup.
      logOffset = st.size;
      return;
    }
    if (st.size < logOffset) {
      // File was truncated or recreated.
      logOffset = 0;
      logCarry = '';
    }
    if (st.size === logOffset) return;

    const toRead = Math.min(st.size - logOffset, 256 * 1024);
    const fd = fs.openSync(consoleLogPath, 'r');
    const buf = Buffer.alloc(toRead);
    try {
      const bytesRead = fs.readSync(fd, buf, 0, toRead, logOffset);
      logOffset += bytesRead;
      const chunk = logCarry + buf.slice(0, bytesRead).toString('utf8');
      const lines = chunk.split(/\r?\n/);
      logCarry = lines.pop() || '';
      for (const line of lines) handleConsoleLine(line);
    } finally {
      fs.closeSync(fd);
    }
  } catch {}
}

// --- Shadefall Process Watcher (Auto-Exit on Close) ---
let shadefallSeenRunning = false;
let shadefallMissingChecks = 0;

function checkShadefallAlive() {
  if (!FOLLOW_SHADEFALL) return;
  execFile('tasklist', ['/NH', '/FO', 'CSV'], { windowsHide: true }, (err, stdout) => {
    if (err) return;
    const alive = /"shadefall-app[^"]*\.exe"/i.test(stdout);
    if (alive) {
      shadefallSeenRunning = true;
      shadefallMissingChecks = 0;
    } else if (shadefallSeenRunning) {
      shadefallMissingChecks++;
      if (shadefallMissingChecks >= 2) {
        log('Shadefall Companion exited — shutting down party helper.');
        cleanupAndExit(0);
      }
    }
  });
}

function cleanupAndExit(code = 0) {
  rcon.disconnect();
  if (aliasServer) {
    try { aliasServer.close(); } catch {}
    aliasServer = null;
  }
  releasePidLock();
  process.exit(code);
}

// --- Self-Test Mode (--self-test) ---
if (SELF_TEST) {
  const sampleG15 = [
    'm_szName[1] string (TestPlayer)',
    'm_iAccountID[1] integer (123456789)',
    'm_iTeam[1] integer (3)',
    'm_bConnected[1] bool (true)',
    'm_szName[2] string (BotPlayer)',
    'm_iAccountID[2] integer (0)',
    'm_iTeam[2] integer (2)',
    'm_bConnected[2] bool (true)',
  ].join('\n');
  const parsed = parseG15Dump(sampleG15);
  if (parsed.length !== 1 || parsed[0].steamId !== '76561198083722517' || parsed[0].teamName !== 'BLU') {
    throw new Error('g15 parse failed: ' + JSON.stringify(parsed));
  }
  const lv = parseLeaveLine('12/14/2026 - 14:55:12: TestPlayer left the game (Kicked by console : Cheating)');
  if (!lv || lv.name !== 'TestPlayer' || lv.reason !== 'Kicked by console : Cheating') {
    throw new Error('leave parse failed: ' + JSON.stringify(lv));
  }
  const safe = sanitizeForPartyChat('Bad"; quit; //\nName');
  if (safe.includes('"') || safe.includes(';') || safe.includes('\n')) {
    throw new Error('sanitize failed: ' + safe);
  }
  const pkt = encodeRconPacket(42, SERVERDATA_EXECCOMMAND, 'status');
  if (pkt.readInt32LE(0) !== 16 || pkt.readInt32LE(4) !== 42 || pkt.readInt32LE(8) !== 2) {
    throw new Error('rcon packet encode failed');
  }
  console.log('SELF-TEST OK');
  process.exit(0);
}

// --- Live Probe Mode (--probe) ---
if (PROBE_ONCE) {
  (async () => {
    reloadStateIfNeeded();
    reloadAliasesIfNeeded();
    try {
      await rcon.connect('127.0.0.1', rconPort, rconPassword);
      const raw = await rcon.exec('g15_dumpplayer', 2500);
      const players = parseG15Dump(raw);
      console.log(`PROBE OK: RCON 127.0.0.1:${rconPort} connected, g15 reply=${raw.length} bytes, parsed players=${players.length}`);
      if (players.length) {
        console.log('Sample players:', players.slice(0, 5));
      }
      rcon.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('PROBE FAILED:', err.message);
      rcon.disconnect();
      process.exit(1);
    }
  })();
} else {
  // --- Main ---
  if (!acquirePidLock()) process.exit(0);

  process.on('SIGINT', () => cleanupAndExit(0));
  process.on('SIGTERM', () => cleanupAndExit(0));
  process.on('exit', releasePidLock);

  log(`Shadefall Party Helper started (pid=${process.pid}, followShadefall=${FOLLOW_SHADEFALL})`);
  reloadStateIfNeeded();
  reloadAliasesIfNeeded();
  startAliasSyncServer();

  let polling = false;
  setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      await pollG15();
    } finally {
      polling = false;
    }
  }, CONFIG.pollIntervalMs);

  setInterval(pollConsoleLog, 700);
  if (FOLLOW_SHADEFALL) {
    setInterval(checkShadefallAlive, 5000);
    setTimeout(checkShadefallAlive, 2000);
  }
}
