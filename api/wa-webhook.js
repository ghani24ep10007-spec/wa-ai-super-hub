const aiRouter = require("./ai-router");

const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN || "ghani-wa-verify-2026";

async function invokeAiInternal(prompt, pool) {
  let captured = null;
  const fakeReq = { method: "POST", body: { prompt, pool } };
  const fakeRes = {
    setHeader() {},
    status() { return this; },
    json(data) { captured = data; return this; }
  };
  await aiRouter(fakeReq, fakeRes);
  return captured;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  // 1. Verifikasi Webhook Resmi Meta WhatsApp Cloud API (GET)
  if (req.method === "GET") {
    const mode = req.query && req.query["hub.mode"];
    const token = req.query && req.query["hub.verify_token"];
    const challenge = req.query && req.query["hub.challenge"];

    if (mode === "subscribe" && token === VERIFY_TOKEN) {
      res.setHeader("Content-Type", "text/plain");
      return res.status(200).send(String(challenge || "OK"));
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(200).json({
      status: "success",
      service: "wa-bot-webhook-gateway",
      compatible_with: ["Meta WhatsApp Cloud API", "Fonnte", "Wablas", "WebApp Simulator"],
      verify_token_hint: "Cocokkan WA_VERIFY_TOKEN di Vercel Env"
    });
  }

  // 2. Penerimaan Pesan WA (POST — Simulator atau Webhook Gateway Eksternal)
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    body = body || {};

    // Deteksi format Meta Cloud API, Fonnte, atau Simulator WebApp
    let incomingText = String(body.message || body.pesan || "").trim();
    let sender = String(body.sender || body.pengirim || "Client-WA").trim();

    if (!incomingText && body.entry && body.entry[0] && body.entry[0].changes && body.entry[0].changes[0]) {
      const val = body.entry[0].changes[0].value || {};
      const msg = val.messages && val.messages[0];
      if (msg && msg.text && msg.text.body) {
        incomingText = msg.text.body;
        sender = msg.from || sender;
      }
    }

    if (!incomingText) {
      return res.status(200).json({ status: "ignored", message: "Tidak ada teks pesan." });
    }

    const rules = Array.isArray(body.rules) ? body.rules : [
      { keyword: "menu", reply: "Menu Bot WA Industri: ketik 'cek BBCA', 'saham NVDA', 'kurs USD', atau pertanyaan analisis bisnis apa saja." }
    ];

    const lower = incomingText.toLowerCase();
    const matchedRule = rules.find(r => r && r.keyword && lower.includes(String(r.keyword).toLowerCase().trim()));

    if (matchedRule) {
      return res.status(200).json({
        status: "success",
        source: "WA_AUTO_RULE",
        sender,
        reply: matchedRule.reply,
        matchedKeyword: matchedRule.keyword,
        modelUsed: "Rule Engine (0 Token)"
      });
    }

    // Jika tidak cocok rule statis -> eskalasi otomatis ke AI Super Multi-Email Failover + Data PT Riil
    const aiResult = await invokeAiInternal(incomingText, body.pool);
    return res.status(200).json({
      status: "success",
      source: "AI_SUPER_FAILOVER",
      sender,
      reply: aiResult ? aiResult.reply : "Bot sedang menyinkronkan data.",
      activeAccountId: aiResult ? aiResult.activeAccountId : null,
      activeEmail: aiResult ? aiResult.activeEmail : "-",
      providerUsed: aiResult ? aiResult.providerUsed : "-",
      modelUsed: aiResult ? aiResult.modelUsed : "-",
      estimatedTokens: aiResult ? aiResult.estimatedTokens : 0,
      switchedCount: aiResult ? aiResult.switchedCount : 0,
      failoverTrace: aiResult ? aiResult.failoverTrace : []
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
};