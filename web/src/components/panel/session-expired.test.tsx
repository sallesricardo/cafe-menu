// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { router } from "@/test/helpers";

vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { SessionExpired } from "./session-expired";

beforeEach(() => vi.clearAllMocks());

describe("SessionExpired", () => {
  it("explica o que houve e leva ao login avisando que a sessão expirou", async () => {
    render(<SessionExpired />);

    expect(screen.getByRole("heading", { name: "Sua sessão expirou" })).toBeInTheDocument();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });

  it("deixa um link para entrar de novo (funciona mesmo se o redirecionamento falhar)", () => {
    render(<SessionExpired />);
    expect(screen.getByRole("link", { name: "Entrar novamente" })).toHaveAttribute("href", "/login?expired=1");
  });
});
