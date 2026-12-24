/** Small shadcn-style primitives: owned source, Radix for behavior, tokens for color. */
import * as RD from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { X } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...classes: unknown[]) => twMerge(clsx(classes as never));

const button = cva("inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none", {
  variants: {
    variant: {
      primary: "bg-accent text-on-accent hover:opacity-90",
      outline: "border border-rule bg-sheet hover:border-accent",
      ghost: "hover:bg-rule/40",
      danger: "border border-mark text-mark hover:bg-mark/10",
      link: "text-accent underline underline-offset-4",
    },
    size: { md: "h-10 px-4", sm: "h-8 px-3", icon: "h-10 w-10", none: "" },
  },
  defaultVariants: { variant: "outline", size: "md" },
});

export function Button({ className, variant, size, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button>) {
  return <button type={type} className={cn(button({ variant, size: variant === "link" ? "none" : size }), className)} {...props} />;
}

const control = "w-full min-w-0 rounded-md border border-rule bg-sheet px-3 text-base sm:text-sm placeholder:text-muted";
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cn(control, "h-10", className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(control, "py-2", className)} {...p} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(control, "h-10", className)} {...p} />;

export const Field = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <label className={cn("flex min-w-0 flex-col gap-1", className)}><span className="text-sm text-muted">{label}</span>{children}</label>
);
export const Check = ({ label, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-(--accent)" {...p} />{label}</label>
);
export const Chip = ({ active, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) => (
  <button type="button" aria-pressed={active} className={cn("rounded-full border px-3 py-1 text-sm", active ? "border-accent bg-accent text-on-accent" : "border-rule hover:border-accent")} {...p} />
);

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  return (
    <RD.Root open onOpenChange={(open) => !open && onClose()}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <RD.Content aria-describedby={undefined} className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-xl border border-rule bg-paper p-5 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[36rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
          <div className="mb-4 flex items-start justify-between gap-4">
            <RD.Title asChild><h2>{title}</h2></RD.Title>
            <RD.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X size={18} /></Button></RD.Close>
          </div>
          {children}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

export const PageHeader = ({ title, intro, actions }: { title: string; intro?: string; actions?: ReactNode }) => (
  <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-rule pb-5">
    <div><h1>{title}</h1>{intro && <p className="mt-2 max-w-xl text-muted">{intro}</p>}</div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>
);
export const Section = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="mb-12"><div className="mb-4 flex items-baseline justify-between gap-4"><h2>{title}</h2>{action}</div>{children}</section>
);
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="border border-dashed border-rule px-6 py-10 text-center"><h2 className="text-lg">{title}</h2><div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div></div>
);
export const Loading = () => (
  <div role="status" aria-label="Loading" className="animate-pulse space-y-4">
    <div className="h-8 w-1/3 rounded bg-rule/60" /><div className="h-40 rounded bg-rule/40" /><div className="h-4 w-2/3 rounded bg-rule/40" />
  </div>
);

/** Loading, offline and error states for anything backed by a query. */
export function Query<T>({ query, children }: { query: { data: T | undefined; error: unknown; refetch(): unknown; fetchStatus?: string }; children(data: T): ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error || query.fetchStatus === "paused") {
    return (
      <Empty title={navigator.onLine ? "This could not be loaded" : "Not saved on this device"}>
        <p>{navigator.onLine ? (query.error as Error)?.message : "Open this page once while online and it will be available offline."}</p>
        <Button className="mt-4" onClick={() => query.refetch()}>Try again</Button>
      </Empty>
    );
  }
  return <Loading />;
}
