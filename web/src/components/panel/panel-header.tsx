"use client";

import { Coffee, LogOut } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api/client";
import { unwrap } from "@/lib/api/unwrap";
import { toApiError } from "@/lib/form-errors";
import { roleLabel, type Membership } from "@/lib/panel";

type Props = { user: { email: string; name: string | null }; memberships: Membership[] };

export function PanelHeader({ user, memberships }: Props) {
  const router = useRouter();
  const { slug } = useParams<{ slug?: string }>();
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function logout() {
    setLeaving(true);
    setLogoutError(null);
    try {
      await unwrap(api.POST("/auth/logout"));
      router.replace("/login");
      router.refresh();
    } catch (caught) {
      // Se a API não respondeu o cookie continua valendo: avisa em vez de fingir que saiu.
      setLogoutError(toApiError(caught).message);
      setLeaving(false);
    }
  }

  return (
    <header className="border-b">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 px-6 py-3">
        <Link href="/painel" className="flex items-center gap-2 font-semibold">
          <Coffee className="size-5" aria-hidden />
          Cardápio
        </Link>

        {memberships.length > 0 ? (
          <div className="flex items-center gap-2">
            <label htmlFor="cafe-switcher" className="sr-only">
              Cafeteria
            </label>
            <NativeSelect
              id="cafe-switcher"
              value={slug ?? ""}
              onChange={(event) => event.target.value && router.push(`/painel/${event.target.value}`)}
            >
              {slug ? null : (
                <option value="" disabled>
                  Escolha a cafeteria
                </option>
              )}
              {memberships.map((m) => (
                <option key={m.tenant_id} value={m.slug}>
                  {m.name} ({roleLabel(m.role)})
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}

        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-sm text-muted-foreground sm:inline">{user.name ?? user.email}</span>
          <Button variant="outline" size="sm" onClick={logout} disabled={leaving}>
            <LogOut aria-hidden />
            {leaving ? "Saindo…" : "Sair"}
          </Button>
        </div>
      </div>
      {logoutError ? (
        <p role="alert" className="mx-auto max-w-5xl px-6 pb-2 text-sm text-destructive">
          Não foi possível sair: {logoutError}
        </p>
      ) : null}
    </header>
  );
}
