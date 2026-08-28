/* Human-readable names for PII categories and masking strategies.
 *
 * These mirror `PII_TYPE_LABELS` and the masking catalog in the backend. Three
 * screens used to derive a label each by title-casing the raw key, which turned
 * `email` into "Email" in one place and "Email address" in another for the same
 * column. One map, one name.
 */

export const PII_TYPE_LABELS = {
  email: "Email address",
  phone: "Phone number",
  credit_card: "Payment card",
  financial_account: "Financial account",
  financial_amount: "Financial amount",
  national_identifier: "ID / passport number",
  person_identifier: "Person identifier",
  person_name: "Person name",
  address: "Postal address",
  geolocation: "Geolocation",
  date_of_birth: "Date of birth",
  ip_address: "IP address",
  health: "Health data",
  custom: "Marked sensitive",
};

export const MASKING_LABELS = {
  none: "Leave unchanged",
  partial: "Partial mask",
  full: "Full mask",
  redact: "Redact",
  hash: "Hash",
  tokenize: "Tokenize",
};

export function piiTypeLabel(piiType) {
  if (!piiType) return "Sensitive";
  return (
    PII_TYPE_LABELS[piiType] ||
    String(piiType).replace(/_/g, " ").replace(/^./, (character) => character.toUpperCase())
  );
}

export function maskingLabel(masking) {
  return MASKING_LABELS[masking] || masking;
}
