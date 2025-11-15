import { CookieJar } from "./http/cookieJar";

type FetchOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
};

type BasketSnapshot = {
  cartItems?: unknown[];
  cartQty?: number;
  couponMessages?: unknown;
  couponError?: string;
  [key: string]: unknown;
};

type ExtractedUpdate = {
  basket?: {
    data?: BasketSnapshot;
  };
  messages?: unknown;
  [key: string]: unknown;
};

type ProductVariant = {
  id: string;
  color: string;
  size: string;
  inStock?: boolean;
  masterId?: string;
};

type TestStatus =
  | { ok: true; basket: BasketSnapshot }
  | { ok: false; reason: string; basket?: BasketSnapshot };

const BASE_URL = "https://www.crocs.com/on/demandware.store/Sites-crocs_us-Site";

export class CrocsSession {
  private readonly jar = new CookieJar();
  private csrfToken: string | null = null;

  async init(): Promise<void> {
    await this.fetch("/en_US/Cart-Show");
    this.csrfToken = await this.fetchCsrfToken();
  }

  async addProduct(): Promise<TestStatus> {
    const csrf = this.ensureCsrf();
    const variant = await this.fetchDefaultVariant();
    if (!variant) {
      return {
        ok: false,
        reason: "Geen voorraad gevonden voor standaardproduct.",
      };
    }

    const attemptVariant = await this.postForm(
      "/en_US/Cart-AddProduct?format=ajax",
      new URLSearchParams({
        pid: variant.id,
        quantity: "1",
        csrf_token: csrf,
      })
    );
    const basketAfterVariant = this.extractBasket(attemptVariant);
    if (basketAfterVariant?.cartItems && basketAfterVariant.cartItems.length) {
      return { ok: true, basket: basketAfterVariant };
    }

    const attemptMaster = await this.postForm(
      "/en_US/Cart-AddProduct?format=ajax",
      new URLSearchParams({
        pid: variant.masterId ?? "10001",
        [`dwvar_${variant.masterId ?? "10001"}_color`]: variant.color,
        [`dwvar_${variant.masterId ?? "10001"}_size`]: variant.size,
        quantity: "1",
        csrf_token: csrf,
      })
    );
    const basketAfterMaster = this.extractBasket(attemptMaster);
    if (basketAfterMaster?.cartItems && basketAfterMaster.cartItems.length) {
      return { ok: true, basket: basketAfterMaster };
    }

    return {
      ok: false,
      reason: "Product toevoegen aan winkelmand mislukt.",
      basket: basketAfterMaster ?? basketAfterVariant ?? undefined,
    };
  }

  async applyCoupon(code: string): Promise<TestStatus> {
    const csrf = this.ensureCsrf();
    const responseHtml = await this.postForm(
      "/en_US/Coupon-AddCoupon?format=ajax",
      new URLSearchParams({
        couponCode: code,
        csrf_token: csrf,
      })
    );
    const basket = this.extractBasket(responseHtml);
    if (!basket) {
      return {
        ok: false,
        reason: "Kon geen winkelmandstatus lezen na toepassen van coupon.",
      };
    }

    const hasItems = Array.isArray(basket.cartItems) && basket.cartItems.length > 0;
    if (!hasItems) {
      return {
        ok: false,
        reason:
          "Winkelmand leeg na toevoegen coupon; mogelijk anti-bot bescherming.",
        basket,
      };
    }

    const couponMessages = this.extractCouponMessage(responseHtml);
    if (couponMessages.success.length) {
      return { ok: true, basket: { ...basket, couponMessages: couponMessages.success } };
    }
    if (couponMessages.error.length) {
      return {
        ok: false,
        reason: couponMessages.error.join(" "),
        basket,
      };
    }

    return {
      ok: false,
      reason: "Onbekende status bij toepassen coupon.",
      basket,
    };
  }

  private ensureCsrf(): string {
    if (!this.csrfToken) {
      throw new Error("CSRF-token niet beschikbaar.");
    }
    return this.csrfToken;
  }

  private async fetch(path: string, options: FetchOptions = {}) {
    const headers = new Headers(options.headers ?? {});
    const cookieHeader = this.jar.header();
    if (cookieHeader) {
      headers.set("Cookie", cookieHeader);
    }
    if (!headers.has("User-Agent")) {
      headers.set(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      );
    }

    const res = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body,
    });

    const setCookies = res.headers.getSetCookie();
    this.jar.absorb(setCookies);

    return res;
  }

  private async postForm(path: string, data: URLSearchParams) {
    const res = await this.fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: data.toString(),
    });
    return await res.text();
  }

  private async fetchCsrfToken(): Promise<string> {
    const res = await this.fetch("/default/GlobalData-GetCsrfToken", {
      headers: {
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    const json = await res.json();
    if (typeof json?.value === "string" && json.value.length > 0) {
      return json.value;
    }
    throw new Error("Kon geen CSRF-token ophalen.");
  }

  private async fetchDefaultVariant() {
    const res = await this.fetch("/default/Product-API?pid=10001", {
      headers: {
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    const json = await res.json();
    const variations = (json?.variations ?? {}) as Record<string, ProductVariant>;
    const variantEntry = Object.values(variations).find(
      (item) => item && item.inStock
    );

    if (!variantEntry) {
      return null;
    }

    const masterId = (json?.data?.pidMaster as string | undefined) ?? "10001";

    return {
      id: variantEntry.id,
      color: variantEntry.color,
      size: variantEntry.size,
      masterId,
    };
  }

  private extractBasket(html: string): BasketSnapshot | undefined {
    const updates = this.extractAppUpdates(html);
    for (const update of updates) {
      if (update?.basket?.data) {
        return update.basket.data;
      }
    }
    return undefined;
  }

  private extractCouponMessage(html: string) {
    const updates = this.extractAppUpdates(html);
    const success: string[] = [];
    const error: string[] = [];
    for (const update of updates) {
      const messagePayload = (update as {
        messages?: {
          success?: { message?: string }[];
          error?: { message?: string }[];
        };
      }).messages;

      if (messagePayload?.success && Array.isArray(messagePayload.success)) {
        success.push(
          ...messagePayload.success.map((entry) => this.cleanText(entry?.message))
        );
      }
      if (messagePayload?.error && Array.isArray(messagePayload.error)) {
        error.push(
          ...messagePayload.error.map((entry) => this.cleanText(entry?.message))
        );
      }
    }
    const fallback = this.extractPlainTextMessage(html);
    if (fallback.success) success.push(...fallback.success);
    if (fallback.error) error.push(...fallback.error);
    return {
      success: success.filter(Boolean),
      error: error.filter(Boolean),
    };
  }

  private extractAppUpdates(html: string): ExtractedUpdate[] {
    const result: ExtractedUpdate[] = [];
    const regex = /app\.updateApp\((\{[\s\S]*?\})\);/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html))) {
      try {
        const parsed = JSON.parse(match[1]);
        result.push(parsed);
      } catch {
        // ignore malformed payloads
      }
    }
    return result;
  }

  private extractPlainTextMessage(html: string) {
    const success: string[] = [];
    const error: string[] = [];
    const regexSuccess = /coupon.*?(success|applied)[^<]+/gi;
    const regexError = /coupon[^<]*(invalid|expired|not applicable|error)[^<]*/gi;

    const successMatches = html.match(regexSuccess);
    if (successMatches) {
      success.push(...successMatches.map((line) => this.cleanText(line)));
    }
    const errorMatches = html.match(regexError);
    if (errorMatches) {
      error.push(...errorMatches.map((line) => this.cleanText(line)));
    }

    return { success, error };
  }

  private cleanText(value: unknown) {
    if (!value) return "";
    return String(value)
      .replace(/<\/?[^>]+(>|$)/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
}
