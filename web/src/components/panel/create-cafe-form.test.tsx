// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok, router } from "@/test/helpers";

const post = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));

import { CreateCafeForm } from "./create-cafe-form";

beforeEach(() => vi.clearAllMocks());

async function submit(name: string, slug = "") {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nome da cafeteria"), name);
  if (slug) await user.type(screen.getByLabelText("Endereço do cardápio (opcional)"), slug);
  await user.click(screen.getByRole("button", { name: "Criar cafeteria" }));
}

describe("CreateCafeForm", () => {
  it("cria e abre o painel da nova cafeteria", async () => {
    post.mockResolvedValue(ok({ slug: "cafe-central", name: "Café Central", role: "owner", tenant_id: "1" }, 201));
    render(<CreateCafeForm />);

    await submit("Café Central");

    expect(post).toHaveBeenCalledWith("/tenants", { body: { name: "Café Central", slug: null } });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/painel/cafe-central"));
  });

  it("envia o endereço quando informado", async () => {
    post.mockResolvedValue(ok({ slug: "meu-cafe" }, 201));
    render(<CreateCafeForm />);

    await submit("Café", "meu-cafe");

    expect(post).toHaveBeenCalledWith("/tenants", { body: { name: "Café", slug: "meu-cafe" } });
  });

  it("endereço em uso aparece no campo do endereço", async () => {
    post.mockResolvedValue(fail(409, { code: "slug_taken", message: "Esse endereço já está em uso" }));
    render(<CreateCafeForm />);

    await submit("Café", "cafe-central");

    expect(await screen.findByText("Esse endereço já está em uso")).toBeInTheDocument();
    expect(screen.getByLabelText("Endereço do cardápio (opcional)")).toHaveAttribute("aria-invalid", "true");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("limite de cafeterias por conta vira alerta geral", async () => {
    post.mockResolvedValue(
      fail(403, { code: "tenant_limit_reached", message: "Limite de 3 cafeterias por conta atingido" }),
    );
    render(<CreateCafeForm />);

    await submit("Café");

    expect(await screen.findByRole("alert")).toHaveTextContent("Limite de 3 cafeterias por conta atingido");
  });
});
