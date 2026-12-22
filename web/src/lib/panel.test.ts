import { describe, expect, it } from "vitest";

import { canManage, panelHome, roleLabel, type Membership } from "./panel";

const m = (slug: string, role = "owner"): Membership => ({ tenant_id: `id-${slug}`, slug, name: slug, role });

describe("panelHome", () => {
  it("sem cafeterias: pede para criar a primeira", () => {
    expect(panelHome([])).toEqual({ kind: "create" });
  });

  it("com uma cafeteria: vai direto para ela", () => {
    expect(panelHome([m("cafe-central")])).toEqual({ kind: "redirect", slug: "cafe-central" });
  });

  it("com várias: deixa escolher", () => {
    expect(panelHome([m("a"), m("b", "staff")])).toEqual({ kind: "choose" });
  });
});

describe("papéis", () => {
  it("rotula em português e mantém papéis desconhecidos como estão", () => {
    expect(roleLabel("owner")).toBe("Dono");
    expect(roleLabel("admin")).toBe("Administrador");
    expect(roleLabel("staff")).toBe("Equipe");
    expect(roleLabel("convidado")).toBe("convidado");
  });

  it("só dono e administrador gerenciam o cardápio (igual à API)", () => {
    expect(canManage("owner")).toBe(true);
    expect(canManage("admin")).toBe(true);
    expect(canManage("staff")).toBe(false);
    expect(canManage("qualquer")).toBe(false);
  });
});
