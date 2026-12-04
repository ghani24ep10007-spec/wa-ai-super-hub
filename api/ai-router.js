async function fetchJson(url, options = {}, ms = 6200) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { ok: res.ok, status: res.status, json, text };
  } finally { clearTimeout(id); }
}

async function fetchLiveTicker(symbol) {
  try {
    const r = await fetchJson("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol) + "?interval=1d&range=5d", {
      headers: { "User-Agent": "Mozilla/5.0 GhaniAiRouter/1.0" }
    }, 4000);
    const m = r.json && r.json.chart && r.json.chart.result && r.json.chart.result[0] && r.json.chart.result[0].meta;
    if (!m || m.regularMarketPrice === undefined) return null;
    const p = Number(m.regularMarketPrice);
    const prev = Number(m.chartPreviousClose || m.previousClose || p);
    const pct = prev > 0 ? ((p - prev) / prev) * 100 : 0;
    return { symbol: m.symbol || symbol, name: m.longName || m.shortName || symbol, price: p.toFixed(2), currency: m.currency || "USD", changePct: pct.toFixed(2) };
  } catch { return null; }
}

async function fetchLiveFx() {
  try {
    const r = await fetchJson("https://open.er-api.com/v6/latest/USD", {}, 4000);
    return (r.json && r.json.rates) ? r.json.rates : null;
  } catch { return null; }
}

function detectSymbolInPrompt(text) {
  const upper = String(text || "").toUpperCase();
  const map = {
    "BBCA": "BBCA.JK", "BCA": "BBCA.JK", "BBRI": "BBRI.JK", "BRI": "BBRI.JK",
    "TLKM": "TLKM.JK", "TELKOM": "TLKM.JK", "BMRI": "BMRI.JK", "MANDIRI": "BMRI.JK",
    "ASII": "ASII.JK", "ASTRA": "ASII.JK", "ANTM": "ANTM.JK", "ANTAM": "ANTM.JK",
    "GOTO": "GOTO.JK", "NVDA": "NVDA", "NVIDIA": "NVDA", "AAPL": "AAPL", "APPLE": "AAPL",
    "MSFT": "MSFT", "MICROSOFT": "MSFT", "TSLA": "TSLA", "TESLA": "TSLA",
    "SAMSUNG": "005930.KS", "ALIBABA": "9988.HK", "TOYOTA": "7203.T"
  };
  const explicit = upper.match(/\b([A-Z]{2,5}\.JK|[0-9]{4,6}\.(KS|HK|T))\b/);
  if (explicit) return explicit[1];
  for (const k of Object.keys(map)) {
    if (new RegExp("\\b" + k + "\\b").test(upper)) return map[k];
  }
  return null;
}

async function callExternalProvider(acc, systemPrompt, userPrompt) {
  const prov = String(acc.provider || "").toLowerCase();
  let key = String(acc.apiKey || "").trim();
  if (!key) {
    if (prov === "gemini") key = process.env.GEMINI_API_KEY || "";
    else if (prov === "groq") key = process.env.GROQ_API_KEY || "";
    else if (prov === "openrouter") key = process.env.OPENROUTER_API_KEY || "";
    else if (prov === "openai") key = process.env.OPENAI_API_KEY || "";
  }
  if (!key) {
    return { ok: false, status: 401, reason: "API Key belum diisi (alih ke model berikutnya)" };
  }

  if (prov === "gemini") {
    const model = acc.model || "gemini-2.5-flash";
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
    const r = await fetchJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: systemPrompt + "\n\nPertanyaan: " + userPrompt }] }]
      })
    }, 6200);
    const out = r.json && r.json.candidates && r.json.candidates[0] && r.json.candidates[0].content && r.json.candidates[0].content.parts && r.json.candidates[0].content.parts[0] && r.json.candidates[0].content.parts[0].text;
    if (r.ok && out) return { ok: true, text: out };
    return { ok: false, status: r.status, reason: r.status === 429 ? "Token/Rate Limit Habis (HTTP 429)" : ("Gemini HTTP " + r.status) };
  }

  // OpenAI-compatible endpoints (Groq, OpenRouter, OpenAI)
  let endpoint = "https://openrouter.ai/api/v1/chat/completions";
  if (prov === "groq") endpoint = "https://api.groq.com/openai/v1/chat/completions";
  else if (prov === "openai") endpoint = "https://api.openai.com/v1/chat/completions";

  const headers = { "Content-Type": "application/json", "Authorization": "Bearer " + key };
  if (prov === "openrouter") {
    headers["HTTP-Referer"] = "https://rizqighaniadinata.my.id";
    headers["X-Title"] = "Ghani WA-AI Super Hub";
  }

  const r = await fetchJson(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: acc.model || (prov === "groq" ? "llama-3.3-70b-versatile" : "openrouter/free"),
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      max_tokens: 450
    })
  }, 6200);

  const out = r.json && r.json.choices && r.json.choices[0] && r.json.choices[0].message && r.json.choices[0].message.content;
  if (r.ok && out) return { ok: true, text: out };
  const reason = (r.status === 429 || r.status === 402)
    ? ("Kuota/Token Habis (HTTP " + r.status + ")")
    : (prov.toUpperCase() + " HTTP " + r.status);
  return { ok: false, status: r.status, reason };
}

function buildEnterpriseFallbackReply(prompt, liveQuote, liveFx, activeEmail) {
  const parts = [];
  parts.push("[AI Super Enterprise Engine | Akun Aktif: " + (activeEmail || "default@enterprise") + "]");
  if (liveQuote) {
    const dir = Number(liveQuote.changePct) >= 0 ? "menguat" : "melemah";
    parts.push("Data Bursa Riil " + liveQuote.name + " (" + liveQuote.symbol + "): harga terkini " + liveQuote.price + " " + liveQuote.currency + " (" + dir + " " + liveQuote.changePct + "%).");
  }
  if (liveFx && /kurs|usd|idr|rupiah|rub|cny|krw|valas/i.test(prompt)) {
    const idr = Number(liveFx.IDR || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
    const cny = Number(liveFx.CNY || 0).toFixed(2);
    const krw = Number(liveFx.KRW || 0).toFixed(2);
    const rub = Number(liveFx.RUB || 0).toFixed(2);
    parts.push("Kurs Valas Global Riil (Basis 1 USD): IDR " + idr + " | CNY " + cny + " | KRW " + krw + " | RUB " + rub + ".");
  }
  if (!liveQuote && !/kurs|usd|idr|rupiah|rub|cny|krw|valas/i.test(prompt)) {
    parts.push("Permintaan Anda: \"" + prompt.slice(0, 140) + "\" telah diterima oleh Bot AI Super. Untuk jawaban generatif penuh dari LLM eksternal, lengkapi API Key gratis (Gemini/Groq/OpenRouter) pada salah satu email di Pool Akun—atau ketik nama perusahaan/emiten seperti 'cek BBCA.JK', 'saham NVDA', atau 'kurs USD' untuk langsung menarik data pasar riil.");
  } else {
    parts.push("Rekomendasi Eksekutif: Pantau batas risiko harian dan cocokkan tren harga dengan margin laba bersih sektor pada Tab Data PT Riil.");
  }
  return parts.join("\n\n");
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    return res.status(200).json({
      status: "success",
      service: "wa-ai-failover-router",
      supported_providers: ["gemini", "groq", "openrouter", "openai", "enterprise-builtin"]
    });
  }

  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    body = body || {};

    const prompt = String(body.prompt || "").trim();
    if (!prompt) return res.status(400).json({ status: "error", message: "Prompt tidak boleh kosong." });

    const pool = Array.isArray(body.pool) && body.pool.length ? body.pool : [
      { id: "acc-1", email: "primary@abifernterm.my.id", provider: "gemini", model: "gemini-2.5-flash", tokenLimit: 100000, tokensUsed: 0, active: true },
      { id: "acc-2", email: "backup@abifernterm.my.id", provider: "groq", model: "llama-3.3-70b-versatile", tokenLimit: 100000, tokensUsed: 0, active: true },
      { id: "acc-3", email: "builtin@abifernterm.my.id", provider: "enterprise-builtin", model: "enterprise-realdata-v1", tokenLimit: 9999999, tokensUsed: 0, active: true }
    ];

    // Tarik data PT riil & kurs jika prompt menyebut emiten atau kurs
    const sym = detectSymbolInPrompt(prompt);
    const needFx = /kurs|usd|idr|rupiah|rub|cny|krw|valas/i.test(prompt);
    const [liveQuote, liveFx] = await Promise.all([
      sym ? fetchLiveTicker(sym) : Promise.resolve(null),
      needFx ? fetchLiveFx() : Promise.resolve(null)
    ]);

    let realContext = "";
    if (liveQuote) realContext += "Data bursa riil terbaru: " + liveQuote.name + " (" + liveQuote.symbol + ") = " + liveQuote.price + " " + liveQuote.currency + " (" + liveQuote.changePct + "%). ";
    if (liveFx) realContext += "Kurs 1 USD = Rp " + Number(liveFx.IDR || 0).toFixed(0) + ", CNY " + Number(liveFx.CNY || 0).toFixed(2) + ", KRW " + Number(liveFx.KRW || 0).toFixed(1) + ". ";

    const systemPrompt = "Anda adalah Asisten AI Super & Bot WhatsApp Korporat berbahasa Indonesia yang ringkas, analitis, dan berstandar eksekutif perusahaan. " + realContext;

    const trace = [];
    let finalReply = null;
    let chosenAcc = null;
    let switchedCount = 0;

    for (const acc of pool) {
      if (acc.active === false) {
        trace.push({ email: acc.email, provider: acc.provider, model: acc.model, result: "SKIPPED (Nonaktif)" });
        continue;
      }
      const limit = Number(acc.tokenLimit || 100000);
      const used  = Number(acc.tokensUsed || 0);
      if (used >= limit && acc.provider !== "enterprise-builtin") {
        switchedCount++;
        trace.push({ email: acc.email, provider: acc.provider, model: acc.model, result: "AUTO-SWITCH (Kuota Token Habis: " + used + "/" + limit + ")" });
        continue;
      }

      if (acc.provider === "enterprise-builtin") {
        finalReply = buildEnterpriseFallbackReply(prompt, liveQuote, liveFx, acc.email);
        chosenAcc = acc;
        trace.push({ email: acc.email, provider: acc.provider, model: acc.model, result: "SUCCESS (Built-in Real-Data Engine)" });
        break;
      }

      const attempt = await callExternalProvider(acc, systemPrompt, prompt);
      if (attempt.ok) {
        finalReply = attempt.text;
        chosenAcc = acc;
        trace.push({ email: acc.email, provider: acc.provider, model: acc.model, result: "SUCCESS (HTTP 200)" });
        break;
      } else {
        switchedCount++;
        trace.push({ email: acc.email, provider: acc.provider, model: acc.model, result: "AUTO-SWITCH (" + attempt.reason + ")" });
      }
    }

    if (!finalReply) {
      const lastEmail = pool[pool.length - 1] ? pool[pool.length - 1].email : "enterprise@abifernterm.my.id";
      finalReply = buildEnterpriseFallbackReply(prompt, liveQuote, liveFx, lastEmail);
      chosenAcc = { id: "fallback-core", email: lastEmail, provider: "enterprise-builtin", model: "enterprise-realdata-v1" };
      trace.push({ email: lastEmail, provider: "enterprise-builtin", model: "enterprise-realdata-v1", result: "SUCCESS (Lapis Cadangan Tanpa Batas)" });
    }

    const estTokens = Math.max(24, Math.round((prompt.length + finalReply.length) / 3.8));
    return res.status(200).json({
      status: "success",
      reply: finalReply,
      activeAccountId: chosenAcc.id || null,
      activeEmail: chosenAcc.email,
      providerUsed: chosenAcc.provider,
      modelUsed: chosenAcc.model,
      estimatedTokens: estTokens,
      switchedCount,
      realDataUsed: Boolean(liveQuote || liveFx),
      liveQuote,
      failoverTrace: trace
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
};