import type { components } from "./api/schema";

export type Membership = components["schemas"]["MembershipOut"];

export type PanelHome =
  | { kind: "create" } // ainda não participa de nenhuma cafeteria
  | { kind: "redirect"; slug: string } // só uma: vai direto
  | { kind: "choose" }; // várias: o usuário escolhe

/** O que `/painel` deve fazer conforme as cafeterias de que o usuário participa. */
export function panelHome(memberships: Membership[]): PanelHome {
  if (memberships.length === 0) return { kind: "create" };
  if (memberships.length === 1) return { kind: "redirect", slug: memberships[0].slug };
  return { kind: "choose" };
}

const ROLE_LABELS: Record<string, string> = { owner: "Dono", admin: "Administrador", staff: "Equipe" };

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

/** Só `owner` e `admin` gerenciam o cardápio (mesma regra da API: `Manager` em api/app/access.py). */
export function canManage(role: string): boolean {
  return role === "owner" || role === "admin";
}
