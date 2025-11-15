"use client";

import { useCallback, useMemo, useState } from "react";

type CouponStatus = "valid" | "invalid" | "error" | "unknown";

type CouponReport = {
  code: string;
  sources: string[];
  status: CouponStatus;
  notes?: string;
};

type ApiResponse = {
  results: CouponReport[];
  meta?: {
    extractedCodes?: number;
    testedCodes?: number;
    sourceErrors?: Record<string, string>;
  };
  error?: string;
};

const STATUS_LABELS: Record<CouponStatus, string> = {
  valid: "Geldig",
  invalid: "Ongeldig",
  error: "Fout",
  unknown: "Onbekend",
};

const STATUS_COLORS: Record<CouponStatus, string> = {
  valid: "bg-emerald-100 text-emerald-800",
  invalid: "bg-rose-100 text-rose-800",
  error: "bg-amber-100 text-amber-800",
  unknown: "bg-zinc-100 text-zinc-700",
};

export default function Home() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CouponReport[]>([]);
  const [extracted, setExtracted] = useState<number | undefined>(undefined);
  const [tested, setTested] = useState<number | undefined>(undefined);
  const [sourceErrors, setSourceErrors] = useState<
    Record<string, string> | undefined
  >(undefined);

  const handleRun = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResults([]);
    setExtracted(undefined);
    setTested(undefined);
    setSourceErrors(undefined);

    try {
      const res = await fetch("/api/coupons", {
        method: "POST",
      });
      const payload = (await res.json()) as ApiResponse;
      if (!res.ok) {
        throw new Error(payload.error ?? "Onbekende serverfout");
      }
      setResults(payload.results ?? []);
      setExtracted(payload.meta?.extractedCodes);
      setTested(payload.meta?.testedCodes);
      setSourceErrors(payload.meta?.sourceErrors);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Onbekende fout";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const sortedResults = useMemo(() => {
    return [...results].sort((a, b) => {
      if (a.status === b.status) {
        return a.code.localeCompare(b.code);
      }
      const order: CouponStatus[] = ["valid", "unknown", "invalid", "error"];
      return order.indexOf(a.status) - order.indexOf(b.status);
    });
  }, [results]);

  return (
    <div className="min-h-screen bg-slate-950 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black py-16 text-white">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 rounded-3xl border border-white/10 bg-slate-950/70 p-10 shadow-2xl backdrop-blur">
        <header className="space-y-4">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1 text-sm font-medium text-sky-200">
            Live Crocs kortingscodescanner
          </span>
          <h1 className="text-4xl font-semibold sm:text-5xl">
            Vind en test Crocs kortingscodes automatisch
          </h1>
          <p className="max-w-3xl text-lg text-slate-200">
            De scanner doorzoekt populaire couponwebsites, haalt mogelijke codes
            op en probeert ze direct in de Crocs-webshop toe te passen. Je ziet
            per code de herkomst en de uitkomst van de validatiepoging.
          </p>
        </header>

        <section className="flex flex-col gap-6 rounded-2xl bg-slate-900/80 p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Scan uitvoeren</h2>
              <p className="text-sm text-slate-300">
                Klik op starten om direct te scrapen en testen. Dit proces kan
                30-60 seconden duren door anti-botmaatregelen van Crocs.
              </p>
            </div>
            <button
              className="inline-flex items-center justify-center rounded-full bg-sky-500 px-6 py-3 text-sm font-semibold text-white transition hover:bg-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-300 disabled:cursor-not-allowed disabled:bg-slate-700"
              onClick={handleRun}
              disabled={loading}
            >
              {loading ? "Bezig met scannen…" : "Start nieuwe scan"}
            </button>
          </div>
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}
          {sourceErrors && Object.keys(sourceErrors).length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
              <p className="font-medium">Let op: sommige bronnen faalden</p>
              <ul className="mt-2 space-y-1">
                {Object.entries(sourceErrors).map(([source, message]) => (
                  <li key={source} className="text-amber-200">
                    <span className="font-semibold">{source}:</span> {message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(typeof extracted === "number" || typeof tested === "number") && (
            <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-100">
              {typeof extracted === "number"
                ? `${extracted} mogelijke codes gevonden. `
                : ""}
              {typeof tested === "number"
                ? `${tested} codes getest.`
                : ""}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-slate-900/80 p-8">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Resultaten</h2>
            <span className="text-sm text-slate-400">
              {sortedResults.length} codes
            </span>
          </div>
          <div className="mt-6 overflow-hidden rounded-xl border border-white/10">
            <table className="min-w-full divide-y divide-white/10 text-left text-sm">
              <thead className="bg-white/5 text-xs uppercase tracking-wide text-slate-300">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Bronnen</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Opmerkingen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 bg-white/5">
                {sortedResults.length === 0 && !loading ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      Nog geen resultaten. Start een scan om meteen te beginnen.
                    </td>
                  </tr>
                ) : (
                  sortedResults.map((item) => (
                    <tr key={`${item.code}-${item.status}`} className="hover:bg-white/5">
                      <td className="px-4 py-4 font-mono text-base tracking-wider text-white">
                        {item.code}
                      </td>
                      <td className="px-4 py-4 text-slate-300">
                        <div className="flex flex-wrap gap-2">
                          {item.sources.map((source) => (
                            <span
                              key={source}
                              className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200"
                            >
                              {source}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${STATUS_COLORS[item.status]}`}
                        >
                          {STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-slate-200">
                        {item.notes ?? "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
