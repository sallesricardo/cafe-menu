import { cn } from "@/lib/utils";

export function Badge({ online }: { online: boolean }) {
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium",
        online ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", online ? "bg-emerald-500" : "bg-destructive")} />
      {online ? "online" : "fora do ar"}
    </span>
  );
}
