import { cn } from "@/lib/utils";

/** The Ensileta logo. Use onDark on dark backgrounds, where the green lettering is hard to read. */
export function Logo({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  return (
    <img
      src={onDark ? "/logo-light.png" : "/logo.png"}
      alt="Ensileta contractor payments"
      width={632}
      height={168}
      className={cn("h-11 w-auto", className)}
    />
  );
}
