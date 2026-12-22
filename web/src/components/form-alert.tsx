import { CircleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { ApiError } from "@/lib/api/errors";

/** Erro geral do formulário (não ligado a um campo). Em erro de servidor mostra o id para suporte. */
export function FormAlert({ title, error }: { title: string; error: ApiError }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{error.message}</p>
        {error.status >= 500 && error.requestId ? (
          <p className="text-xs">Código para o suporte: {error.requestId}</p>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
