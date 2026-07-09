import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = "https://api.orderly.org";
const PRICE_POLL_MS = 15_000;

/** Symbols treated as indices rather than single stocks */
const INDEX_TICKERS = new Set(["SPX500", "NAS100", "QQQ", "SPY", "EWY", "KORU"]);
/** Futures-session symbols that are commodities */
const COMMODITY_TICKERS = new Set(["XAU", "XAG", "CL", "BZ", "NATGAS"]);

type Category = "all" | "stocks" | "indices" | "forex" | "commodities";

const CATEGORY_LABELS: [Category, string][] = [
  ["all", "All"],
  ["stocks", "Stocks"],
  ["indices", "Indices"],
  ["forex", "Forex"],
  ["commodities", "Commodities"],
];

interface RwaInfo {
  symbol: string;
  status: string;
  next_open: number;
  next_close: number;
  market_session: string;
}

interface Market {
  symbol: string;
  ticker: string;
  category: Category;
  open: boolean;
  nextOpen?: number;
  price?: number;
  change24h?: number; // fraction, e.g. 0.031
}

export interface MarketsExplorerProps {
  /** Optional CSS class for the wrapper */
  className?: string;
  /** Panel title */
  title?: string;
  /** Base path for market links */
  perpBasePath?: string;
}

function baseTicker(symbol: string): string {
  return symbol
    .replace(/^PERP_/, "")
    .replace(/_USDC.*$/, "");
}

function categorize(info: RwaInfo): Category {
  const t = baseTicker(info.symbol).replace(/_.*$/, "");
  if (info.market_session === "FX") return "forex";
  if (COMMODITY_TICKERS.has(t)) return "commodities";
  if (INDEX_TICKERS.has(t)) return "indices";
  return "stocks";
}

function fmtPrice(p?: number): string {
  if (p === undefined) return "—";
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (p >= 1) return p.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return p.toLocaleString("en-US", { maximumFractionDigits: 5 });
}

function fmtCountdown(ts?: number): string {
  if (!ts) return "";
  const s = Math.max(0, Math.floor((ts - Date.now()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function MarketsExplorer({
  className,
  title = "RWA Markets",
  perpBasePath = "/perp",
}: MarketsExplorerProps) {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [category, setCategory] = useState<Category>("all");
  const [error, setError] = useState<string | null>(null);
  const rwaRef = useRef<Map<string, RwaInfo>>(new Map());

  // Load the RWA symbol list once, then poll prices
  useEffect(() => {
    let cancelled = false;

    async function loadRwaList() {
      const res = await fetch(`${API_BASE}/v1/public/rwa/info`);
      if (!res.ok) throw new Error(`rwa/info ${res.status}`);
      const rows: RwaInfo[] = (await res.json()).data.rows;
      // Keep every listing; duplicates per underlying are resolved at
      // price-join time in favor of the one that actually has a price feed.
      rwaRef.current = new Map(rows.map((r) => [r.symbol, r]));
    }

    async function loadPrices() {
      const res = await fetch(`${API_BASE}/v1/public/futures`);
      if (!res.ok) throw new Error(`futures ${res.status}`);
      const rows: any[] = (await res.json()).data.rows;
      const prices = new Map<string, { price: number; change: number }>();
      for (const f of rows) {
        const open = Number(f["24h_open"]);
        const close = Number(f["24h_close"]);
        const mark = Number(f.mark_price);
        prices.set(f.symbol, {
          price: Number.isFinite(mark) ? mark : close,
          change:
            Number.isFinite(open) && open > 0 && Number.isFinite(close)
              ? (close - open) / open
              : 0,
        });
      }
      if (cancelled) return;
      const now = Date.now();
      // One card per underlying ticker: prefer the listing that has a live
      // price; among priced listings prefer the plain (non-suffixed) symbol.
      const byTicker = new Map<string, Market>();
      for (const info of rwaRef.current.values()) {
        const p = prices.get(info.symbol);
        const ticker = baseTicker(info.symbol).replace(/_.*$/, "");
        const isOpen =
          info.status === "open"
            ? !info.next_close || now < info.next_close
            : !!info.next_open && now >= info.next_open;
        const candidate: Market = {
          symbol: info.symbol,
          ticker,
          category: categorize(info),
          open: isOpen,
          nextOpen: info.next_open,
          price: p?.price,
          change24h: p?.change,
        };
        const existing = byTicker.get(ticker);
        const candidatePriced = candidate.price !== undefined;
        const existingPriced = existing?.price !== undefined;
        const candidatePlain = /_USDC$/.test(info.symbol);
        if (
          !existing ||
          (candidatePriced && !existingPriced) ||
          (candidatePriced === existingPriced &&
            candidatePlain &&
            !/_USDC$/.test(existing.symbol))
        ) {
          byTicker.set(ticker, candidate);
        }
      }
      const next = [...byTicker.values()];
      next.sort((a, b) => a.ticker.localeCompare(b.ticker));
      setMarkets(next);
      setError(null);
    }

    (async () => {
      try {
        await loadRwaList();
        await loadPrices();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    const t = setInterval(() => {
      loadPrices().catch(() => {
        /* transient poll failure — keep last data */
      });
    }, PRICE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  const visible = useMemo(
    () => markets.filter((m) => category === "all" || m.category === category),
    [markets, category],
  );

  return (
    <div
      className={className}
      style={{
        borderTop: "1px solid rgba(255,255,255,0.08)",
        padding: "12px 16px",
        fontFamily: "inherit",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
        <span
          style={{
            fontSize: 13,
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            opacity: 0.7,
          }}
        >
          {title}
        </span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {CATEGORY_LABELS.map(([c, label]) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "3px 10px",
                borderRadius: 12,
                border: "1px solid rgba(255,255,255,0.12)",
                background: category === c ? "rgba(255,255,255,0.14)" : "transparent",
                color: "inherit",
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div style={{ fontSize: 13, color: "#ef4444" }}>Markets unavailable: {error}</div>
      )}
      {!error && markets.length === 0 && (
        <div style={{ fontSize: 13, opacity: 0.5 }}>Loading markets…</div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
          gap: 8,
        }}
      >
        {visible.map((m) => {
          const up = (m.change24h ?? 0) >= 0;
          return (
            <a
              key={m.symbol}
              href={`${perpBasePath}/${m.symbol}`}
              style={{
                display: "block",
                padding: "10px 12px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.06)",
                textDecoration: "none",
                color: "inherit",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{m.ticker}</span>
                <span
                  title={m.open ? "Market open" : `Closed — opens in ${fmtCountdown(m.nextOpen)}`}
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: m.open ? "#22c55e" : "#6b7280",
                    display: "inline-block",
                  }}
                />
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
                {fmtPrice(m.price)}
              </div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  marginTop: 2,
                  color: up ? "#22c55e" : "#ef4444",
                }}
              >
                {m.change24h === undefined
                  ? ""
                  : `${up ? "+" : ""}${(m.change24h * 100).toFixed(2)}%`}
              </div>
              {!m.open && (
                <div style={{ fontSize: 10, opacity: 0.45, marginTop: 2 }}>
                  opens in {fmtCountdown(m.nextOpen)}
                </div>
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}
