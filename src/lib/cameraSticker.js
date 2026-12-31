/**
 * Reads the QR code on a Dahua camera sticker, such as {SN:ABC123,DT:DH-H3I,SC:...}.
 * Some stickers hold only the serial number. Returns null for any other QR code.
 */
export function parseCameraSticker(value) {
  const text = String(value || "").trim();
  const field = (name) => text.match(new RegExp(`(?:^|[{,;\\s])"?${name}"?\\s*:\\s*"?([^,;"}\\s]+)`, "i"))?.[1] || "";
  const serial = field("SN") || (/^[A-Za-z0-9]{10,32}$/.test(text) ? text : "");
  if (!/^[A-Za-z0-9]{6,120}$/.test(serial)) return null;
  return { serial: serial.toUpperCase(), model: field("DT") };
}
