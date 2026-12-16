"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function buttonClass(variant: ButtonVariant = "primary", className?: string) {
  const styles = {
    primary: "bg-accent text-on-accent hover:bg-accent/90 disabled:bg-accent/35",
    secondary: "border border-line bg-raised text-ink hover:border-muted/60 disabled:text-muted",
    ghost: "text-ink hover:bg-white/5",
    danger: "border border-danger/40 bg-card text-danger hover:bg-danger/10",
  }[variant];
  return cx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed",
    styles,
    className,
  );
}

export function Button({ variant = "primary", className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button type="button" {...rest} className={buttonClass(variant, className)}>
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "inline-grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Toggle chip. `color` tints the active state (member or group colour). */
export function Chip({ active, children, color, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; color?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...rest}
      className={cx(
        "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent",
        active ? "border-accent bg-accent/15 text-ink" : "border-line bg-card text-muted hover:text-ink",
        className,
      )}
      style={active && color ? { background: `color-mix(in srgb, ${color} 18%, #000)`, borderColor: color, color: "var(--color-ink)" } : undefined}
    >
      {children}
    </button>
  );
}

export const inputClass =
  "w-full min-h-11 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-base text-ink placeholder:text-faint outline-none focus:border-accent disabled:opacity-60";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={cx(inputClass, "resize-y", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputClass, "appearance-auto", props.className)} />;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={cx("flex items-start justify-between gap-4 py-2", disabled ? "opacity-60" : "cursor-pointer")}>
      <span>
        <span className="block text-sm font-bold">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" disabled={disabled} className="mt-1 h-5 w-5 shrink-0 accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx("mb-2 text-xs font-bold uppercase tracking-wider text-muted", className)}>{children}</h2>;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl border border-line bg-card", className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  );
}

/** `asPageTitle`: the empty state IS the page (e.g. "not found"), so its title becomes the page's one h1. */
export function EmptyState({ icon, title, body, action, asPageTitle }: { icon: ReactNode; title: string; body: string; action?: ReactNode; asPageTitle?: boolean }) {
  const Title = asPageTitle ? "h1" : "div";
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-line bg-card text-muted">{icon}</div>
      <Title className="text-base font-bold">{title}</Title>
      <p className="mt-1 max-w-xs text-sm text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Small coloured dot + optional label, used for legends. Colour is never the only cue: pair it with text. */
export function Dot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cx("inline-block h-2.5 w-2.5 shrink-0 rounded-full", className)} style={{ background: color }} />;
}

/** A progress ring (0..1). */
export function Ring({ value, size = 44, color = "var(--color-accent)", children }: { value: number; size?: number; color?: string; children?: ReactNode }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-line)" strokeWidth={5} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} />
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center text-xs font-bold">{children}</div>}
    </div>
  );
}
