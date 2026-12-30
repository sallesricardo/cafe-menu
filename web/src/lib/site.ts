/** Endereço público do sistema (sem barra no fim). O mesmo valor que a API usa para os QR codes. */
export const SITE_URL = (process.env.WEB_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const SITE_NAME = "Cardápio para cafeterias";
