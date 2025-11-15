import { NextResponse } from "next/server";
import { load } from "cheerio";
import { CrocsSession } from "@/lib/crocsSession";

type CouponSource = {
  name: string;
  url: string;
};

type CouponCandidate = {
  code: string;
  sources: Set<string>;
};

type CouponStatus = "valid" | "invalid" | "error" | "unknown";

type CouponReport = {
  code: string;
  sources: string[];
  status: CouponStatus;
  notes?: string;
};

const SOURCES: CouponSource[] = [
  {
    name: "CouponFollow",
    url: "https://www.couponfollow.com/site/crocs.com",
  },
  {
    name: "RetailMeNot",
    url: "https://www.retailmenot.com/view/crocs.com",
  },
  {
    name: "Coupons.com",
    url: "https://www.coupons.com/store/crocs/",
  },
  {
    name: "CouponBirds",
    url: "https://www.couponbirds.com/codes/crocs.com",
  },
  {
    name: "DontPayFull",
    url: "https://www.dontpayfull.com/at/crocs.com",
  },
];

const BANNED_TOKENS = new Set([
  "CROCS",
  "SIGNIN",
  "VERZENDING",
  "LOGIN",
  "JOIN",
  "TODAY",
  "REMOVE",
  "WEBSITE",
  "PROMO",
  "DISCOUNT",
  "COUPON",
  "SAVE",
  "SALE",
  "EMAIL",
  "ENTER",
  "NOW",
  "SHOP",
  "EXTRA",
  "FLASH",
  "VALID",
  "CODE",
  "FREE",
]);

export async function POST() {
  try {
    const { map: candidateMap, errors } = await collectCandidates();
    if (!candidateMap.size) {
      return NextResponse.json({
        sources: SOURCES,
        results: [],
        meta: { extractedCodes: 0, sourceErrors: errors },
      });
    }

    const candidates = Array.from(candidateMap.values())
      .sort((a, b) => a.code.localeCompare(b.code))
      .slice(0, 15);

    const reports: CouponReport[] = [];
    for (const { code, sources } of candidates) {
      const attempt = await validateCoupon(code);
      reports.push({
        code,
        sources: Array.from(sources),
        status: attempt.status,
        notes: attempt.notes,
      });
    }

    return NextResponse.json({
      sources: SOURCES,
      results: reports,
      meta: {
        extractedCodes: candidateMap.size,
        testedCodes: candidates.length,
        sourceErrors: errors,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Onbekende serverfout.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function collectCandidates(): Promise<{
  map: Map<string, CouponCandidate>;
  errors: Record<string, string>;
}> {
  const result = new Map<string, CouponCandidate>();
  const errors: Record<string, string> = {};

  await Promise.all(
    SOURCES.map(async (source) => {
      try {
        const html = await fetchHtml(source.url);
        const codes = extractCouponCodes(html);
        for (const code of codes) {
          const existing = result.get(code) ?? {
            code,
            sources: new Set<string>(),
          };
          existing.sources.add(source.name);
          result.set(code, existing);
        }
      } catch (error) {
        errors[source.name] =
          error instanceof Error ? error.message : "Onbekende fout bij bron.";
      }
    })
  );

  return { map: result, errors };
}

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "nl-NL,nl;q=0.9,en-US;q=0.8,en;q=0.7",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Status ${res.status} bij ophalen van ${url}`);
  }
  return await res.text();
}

function extractCouponCodes(html: string): string[] {
  const $ = load(html);
  const text = $("body").text();
  const regex = /\b[A-Z0-9]{4,12}\b/g;
  const matches = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text))) {
    const candidate = match[0].trim().toUpperCase();
    if (candidate.length < 5 || candidate.length > 12) continue;
    if (BANNED_TOKENS.has(candidate)) continue;
    if (/^\d+$/.test(candidate)) continue;
    matches.add(candidate);
  }

  return Array.from(matches);
}

async function validateCoupon(
  code: string
): Promise<{ status: CouponStatus; notes?: string }> {
  const session = new CrocsSession();
  try {
    await session.init();
  } catch (error) {
    return {
      status: "error",
      notes: stringifyError("Initialisatie mislukt", error),
    };
  }

  try {
    const addResult = await session.addProduct();
    if (!addResult.ok) {
      return {
        status: "error",
        notes: addResult.reason,
      };
    }
  } catch (error) {
    return {
      status: "error",
      notes: stringifyError("Product toevoegen faalde", error),
    };
  }

  try {
    const applyResult = await session.applyCoupon(code);
    if (applyResult.ok) {
      return {
        status: "valid",
        notes: describeBasket(applyResult.basket),
      };
    }
    return {
      status: applyResult.reason.toLowerCase().includes("niet geldig")
        ? "invalid"
        : "unknown",
      notes: applyResult.reason,
    };
  } catch (error) {
    return {
      status: "error",
      notes: stringifyError("Coupon toepassen faalde", error),
    };
  }
}

function stringifyError(prefix: string, error: unknown): string {
  if (error instanceof Error) {
    return `${prefix}: ${error.message}`;
  }
  return `${prefix}: onbekende fout`;
}

function describeBasket(basket?: Record<string, unknown>): string | undefined {
  if (!basket) return undefined;
  const qty =
    typeof basket.cartQty === "number" ? `Items: ${basket.cartQty}. ` : "";
  const coupons = (basket.couponMessages ?? []) as string[];
  const couponBlurb = coupons.length
    ? `Meldingen: ${coupons.join(" | ")}`
    : undefined;
  return `${qty}${couponBlurb ?? ""}`.trim() || undefined;
}
