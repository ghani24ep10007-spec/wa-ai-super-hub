const crypto = require("crypto");

const SECRET = process.env.BOT_AUTH_SECRET || "ghani-wa-ai-super-hmac-2026-secret";

const USERS = {
  admin: {
    password: process.env.BOT_ADMIN_PASS || "GhaniAdmin2026!",
    role: "ADMIN",
    name: "Rizqi Ghani Adinata (AI & Bot Administrator)",
    permissions: ["CHAT_AI", "WA_SIMULATE", "POOL_CRUD", "RULES_CRUD", "VAULT_WRITE", "VAULT_DELETE", "EXPORT"]
  },
  analyst: {
    password: process.env.BOT_ANALYST_PASS || "GhaniAnalyst2026!",
    role: "ANALYST",
    name: "Enterprise Bot Analyst",
    permissions: ["CHAT_AI", "WA_SIMULATE", "EXPORT"]
  }
};

function signToken(obj) {
  const b64 = Buffer.from(JSON.stringify(obj)).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(b64).digest("base64url");
  return b64 + "." + sig;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(parts[0]).digest("base64url");
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch { return null; }
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  const action = (req.query && req.query.action) ? req.query.action : "status";

  if (req.method === "GET" && action === "status") {
    const h = req.headers.authorization || "";
    const tok = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
    const user = verifyToken(tok);
    return res.status(200).json({ status: "success", service: "wa-ai-auth", authenticated: Boolean(user), user: user || null });
  }

  if (req.method === "POST" && action === "login") {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    body = body || {};
    const username = String(body.username || "").trim().toLowerCase();
    const password = String(body.password || "");
    const rec = USERS[username];
    if (!rec || rec.password !== password) {
      return res.status(401).json({ status: "error", message: "Username atau password tidak sesuai." });
    }
    const payload = { username, role: rec.role, name: rec.name, permissions: rec.permissions, iat: Date.now(), exp: Date.now() + 43200000 };
    return res.status(200).json({ status: "success", token: signToken(payload), user: payload });
  }

  return res.status(400).json({ status: "error", message: "Action auth tidak valid." });
};