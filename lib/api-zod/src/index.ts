export * from "./generated/api";
export * from "./generated/types";

export const ARKESEL_UNICODE_SMS_MAX_CHARACTERS = 402;

const GSM_7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_7_EXTENSION = "\f^{}\\[~]|€";
const GSM_7_CHARACTERS = new Set(Array.from(GSM_7_BASIC + GSM_7_EXTENSION));

export function isArkeselUnicodeSms(message: string): boolean {
  return Array.from(message).some((character) => !GSM_7_CHARACTERS.has(character));
}
