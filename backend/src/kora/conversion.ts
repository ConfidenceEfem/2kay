import { KoraApiError } from "./koraClient.js";
import type { KoraClient } from "./koraClient.js";

const HOME_CURRENCY = "NGN"; // every balance in 2kay is held in naira

export interface QuoteParams {
  toCurrency: string;
  amountKobo: number;
  reference: string; // ties the quote to this withdrawal
}

export interface ConversionQuote {
  rateReference: string;
  rate: number;
  toAmount: number; // what the person will receive, in the destination currency
  expiresAt: Date;
}

function assertConversionInput(toCurrency: string, amountKobo: number) {
  if (!/^[A-Z]{3}$/.test(toCurrency) || toCurrency === HOME_CURRENCY) throw new Error("INVALID_CURRENCY");
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) throw new Error("INVALID_AMOUNT");
}

interface RateResponse {
  reference?: unknown;
  rate?: unknown;
  to_amount?: unknown;
  expiry_in_seconds?: unknown;
}

// A live rate that is only good for a short time, so the person sees exactly what they will get
export async function getConversionQuote(
  kora: KoraClient,
  params: QuoteParams,
  now: Date = new Date()
): Promise<ConversionQuote> {
  assertConversionInput(params.toCurrency, params.amountKobo);

  const data = await kora.post<RateResponse>("/conversions/rates", {
    from_currency: HOME_CURRENCY,
    to_currency: params.toCurrency,
    amount: params.amountKobo / 100, // Kora takes naira (assumed: confirm in the sandbox)
    reference: params.reference,
  });

  const rate = Number(data?.rate);
  const toAmount = Number(data?.to_amount);
  const expirySeconds = Number(data?.expiry_in_seconds);

  if (
    typeof data?.reference !== "string" ||
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isFinite(toAmount) ||
    toAmount <= 0 ||
    !Number.isFinite(expirySeconds) ||
    expirySeconds <= 0
  ) {
    throw new KoraApiError("Kora returned an unusable exchange rate", 502, data);
  }

  return {
    rateReference: data.reference,
    rate,
    toAmount,
    expiresAt: new Date(now.getTime() + expirySeconds * 1000),
  };
}

export interface ConversionParams {
  quote: ConversionQuote;
  toCurrency: string;
  amountKobo: number;
  customerName: string;
  customerEmail: string;
  narration: string;
}

export interface ConversionResult {
  reference: string;
  status: string;
  convertedAmount: number;
}

interface ConversionResponse {
  reference?: unknown;
  status?: unknown;
  converted_amount?: unknown;
}

// Locks in the quoted rate. Refuses an expired quote before asking Kora.
export async function initiateConversion(
  kora: KoraClient,
  params: ConversionParams,
  now: Date = new Date()
): Promise<ConversionResult> {
  assertConversionInput(params.toCurrency, params.amountKobo);
  if (now >= params.quote.expiresAt) throw new Error("QUOTE_EXPIRED");

  const data = await kora.post<ConversionResponse>("/conversions", {
    rate_reference: params.quote.rateReference,
    amount: params.amountKobo / 100,
    from_currency: HOME_CURRENCY,
    to_currency: params.toCurrency,
    customer_name: params.customerName,
    customer_email: params.customerEmail,
    narration: params.narration,
  });

  const convertedAmount = Number(data?.converted_amount);
  if (typeof data?.reference !== "string" || !Number.isFinite(convertedAmount) || convertedAmount <= 0) {
    throw new KoraApiError("Kora returned an unusable conversion result", 502, data);
  }

  return {
    reference: data.reference,
    status: typeof data.status === "string" ? data.status : "unknown",
    convertedAmount,
  };
}