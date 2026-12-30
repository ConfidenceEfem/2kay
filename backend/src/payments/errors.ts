// A payment provider (Kora, Flutterwave) refused, failed or could not be reached.
// The provider's own message goes to our log, never to the person using the app.
export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number, // HTTP status, or 0 if we never got a response
    public readonly body?: unknown
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }

  get isOutcomeUncertain(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}