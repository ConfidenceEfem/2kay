function tokens(name: string): string[] {
  return name
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // drop accents
    .replace(/[^A-Z\s]/g, " ") // hyphens, dots and digits become spaces
    .split(/\s+/)
    .filter(Boolean);
}

// The bank account may carry extra words (a middle name, a title), and the order may differ,
// but every word of the verified name must appear in it. Whole words only, so "ADAM" never matches "ADA".
export function namesMatch(verifiedName: string, accountName: string): boolean {
  const verified = tokens(verifiedName);
  const account = new Set(tokens(accountName));

  // A one-word name is too weak to trust
  return verified.length >= 2 && verified.every((word) => account.has(word));
}