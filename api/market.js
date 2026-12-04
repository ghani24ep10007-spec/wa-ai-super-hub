const CORPS = [
  { symbol: "BBCA.JK",   name: "PT Bank Central Asia Tbk",     scope: "IDX",    sector: "Perbankan" },
  { symbol: "BBRI.JK",   name: "PT Bank Rakyat Indonesia Tbk", scope: "IDX",    sector: "Perbankan" },
  { symbol: "TLKM.JK",   name: "PT Telkom Indonesia Tbk",      scope: "IDX",    sector: "Telekomunikasi" },
  { symbol: "BMRI.JK",   name: "PT Bank Mandiri Tbk",          scope: "IDX",    sector: "Perbankan" },
  { symbol: "ASII.JK",   name: "PT Astra International Tbk",   scope: "IDX",    sector: "Otomotif & Ind" },
  { symbol: "ANTM.JK",   name: "PT Aneka Tambang Tbk",         scope: "IDX",    sector: "Pertambangan" },
  { symbol: "AAPL",      name: "Apple Inc.",                   scope: "Global", sector: "Teknologi" },
  { symbol: "NVDA",      name: "NVIDIA Corporation",           scope: "Global", sector: "Semikonduktor" },
  { symbol: "MSFT",      name: "Microsoft Corporation",        scope: "Global", sector: "Cloud & AI" },
  { symbol: "005930.KS", name: "Samsung Electronics",          scope: "Global", sector: "Elektronik" },
  { symbol: "9988.HK",   name: "Alibaba Group",                scope: "Global", sector: "E-Commerce" },
  { symbol: "7203.T",    name: "Toyota Motor Corp",            scope: "Global", sector: "Otomotif" }
];

async function fetchJson(url, ms = 4800) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 GhaniWaAiHub/1.0" }, signal: ctrl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(id); }
}

async function getFx() {
  try {
    const d = await fetchJson("https://open.er-api.com/v6/latest/USD", 4500);
    const r = d.rates || {};
    const idr = Number(r.IDR || 16000);
    const out = {};
    for (const c of ["USD","IDR","CNY","RUB","KRW","JPY","EUR","SGD"]) {
      if (r[c] !== undefined) out[c] = { per_usd: Number(r[c]), to_idr: r[c] > 0 ? Number((idr / r[c]).toFixed(2)) : null };
    }
    return { updated_utc: d.time_last_update_utc, rates: out };
  } catch { return { updated_utc: new Date().toUTCString(), rates: {} }; }
}

async function getSingleQuote(symbol) {
  const d = await fetchJson("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol) + "?interval=1d&range=5d", 4800);
  const m = d && d.chart && d.chart.result && d.chart.result[0] && d.chart.result[0].meta;
  if (!m || m.regularMarketPrice === undefined) throw new Error("No quote");
  const p = Number(m.regularMarketPrice);
  const prev = Number(m.chartPreviousClose || m.previousClose || p);
  const pct = prev > 0 ? ((p - prev) / prev) * 100 : 0;
  return {
    symbol: m.symbol || symbol,
    name: m.longName || m.shortName || symbol,
    price: Number(p.toFixed(2)),
    currency: m.currency || "USD",
    changePct: Number(pct.toFixed(2)),
    volume: m.regularMarketVolume || 0
  };
}

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=180, stale-while-revalidate=300");
  const action = (req.query && req.query.action) ? req.query.action : "overview";

  try {
    if (action === "quote") {
      const sym = String((req.query && req.query.symbol) || "BBCA.JK").trim().toUpperCase();
      const [fx, q] = await Promise.all([getFx(), getSingleQuote(sym)]);
      const idrRate = (fx.rates.IDR && fx.rates.IDR.per_usd) || 16000;
      const curRate = (fx.rates[q.currency] && fx.rates[q.currency].per_usd) || 0;
      q.priceIdr = q.currency === "IDR" ? Math.round(q.price) : (curRate > 0 ? Math.round((q.price / curRate) * idrRate) : null);
      return res.status(200).json({ status: "success", quote: q, forex: fx });
    }

    const [fx, quotes] = await Promise.all([
      getFx(),
      Promise.allSettled(CORPS.map(async (c) => {
        const q = await getSingleQuote(c.symbol);
        const idrRate = (fx.rates.IDR && fx.rates.IDR.per_usd) || 16000;
        const curRate = (fx.rates[q.currency] && fx.rates[q.currency].per_usd) || 0;
        const priceIdr = q.currency === "IDR" ? Math.round(q.price) : (curRate > 0 ? Math.round((q.price / curRate) * idrRate) : null);
        return Object.assign({}, c, { live: true, price: q.price, currency: q.currency, priceIdr, changePct: q.changePct, volume: q.volume });
      }))
    ]);

    const companies = quotes.map((q, i) => q.status === "fulfilled"
      ? q.value
      : Object.assign({}, CORPS[i], { live: false, price: null, currency: "-", priceIdr: null, changePct: null, volume: 0 })
    );

    return res.status(200).json({
      status: "success",
      relay: process.env.VERCEL_REGION || "VERCEL-EDGE",
      fetched_at: new Date().toISOString(),
      forex: fx,
      companies
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
};