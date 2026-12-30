// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/test/dom";

import { QrCodePanel } from "./qrcode-panel";

const props = { slug: "cafe-central", cafe: "Café Central", publicUrl: "https://cafe.example.com/cafe-central" };

describe("QrCodePanel", () => {
  it("mostra a prévia do QR pelo proxy, com texto alternativo da cafeteria", () => {
    render(<QrCodePanel {...props} />);
    const img = screen.getByAltText("QR code do cardápio de Café Central");
    expect(img).toHaveAttribute("src", "/api/admin/cafe-central/qrcode.png");
  });

  it("os dois downloads vêm do proxy e são de download (com o cookie de login junto)", () => {
    render(<QrCodePanel {...props} />);
    const png = screen.getByRole("link", { name: "Baixar PNG" });
    const pdf = screen.getByRole("link", { name: "Baixar PDF para imprimir" });
    expect(png).toHaveAttribute("href", "/api/admin/cafe-central/qrcode.png");
    expect(png).toHaveAttribute("download");
    expect(pdf).toHaveAttribute("href", "/api/admin/cafe-central/qrcode.pdf");
    expect(pdf).toHaveAttribute("download");
  });

  it("mostra o endereço que o QR aponta, o mesmo que vai impresso", () => {
    render(<QrCodePanel {...props} />);
    expect(screen.getByText("https://cafe.example.com/cafe-central")).toBeInTheDocument();
  });

  it("orienta o tamanho mínimo de impressão", () => {
    render(<QrCodePanel {...props} />);
    expect(screen.getByText(/pelo menos 3 cm/)).toBeInTheDocument();
  });
});
