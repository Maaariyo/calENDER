"use client";

import { Check, CloudOff, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, cx } from "@/components/ui";
import { colorName, GROUP_EMOJIS, sameColor } from "./helpers";

export function Loader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="grid h-64 place-items-center" role="status" aria-label={label}>
      <LoaderCircle className="animate-spin text-muted" aria-hidden />
    </div>
  );
}

/** Small text pill ("You", "Owner", "No account"). Always text, so it never relies on colour. */
export function Badge({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "accent" }) {
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold",
        tone === "accent" ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-raised text-muted",
      )}
    >
      {children}
    </span>
  );
}

/** The group's emoji on a tile tinted with the group colour. */
export function GroupTile({ emoji, color, size = 48 }: { emoji: string; color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-xl border"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.5),
        background: `color-mix(in srgb, ${color} 20%, #000)`,
        borderColor: `color-mix(in srgb, ${color} 55%, #000)`,
      }}
    >
      {emoji || "👥"}
    </span>
  );
}

export function OfflineNote({ since }: { since?: string }) {
  if (!since) return null;
  return (
    <p className="flex items-start gap-2 rounded-xl border border-warn/40 bg-card px-3 py-2 text-sm text-warn" role="status">
      <CloudOff size={16} className="mt-0.5 shrink-0" aria-hidden />
      Offline: showing your last copy. Changes need a connection.
    </p>
  );
}

/** A grid of the 24 group emojis (plus the current one if it isn't among them). */
export function EmojiPicker({ value, onChange, label = "Emoji", disabled }: { value: string; onChange: (emoji: string) => void; label?: string; disabled?: boolean }) {
  const options = !value || GROUP_EMOJIS.some((o) => o.emoji === value) ? GROUP_EMOJIS : [{ emoji: value, label: "Current emoji" }, ...GROUP_EMOJIS];
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 block text-sm font-bold">{label}</legend>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
        {options.map((o) => {
          const on = value === o.emoji;
          return (
            <button
              key={o.emoji}
              type="button"
              aria-pressed={on}
              aria-label={o.label}
              title={o.label}
              onClick={() => onChange(o.emoji)}
              className={cx(
                "grid h-11 place-items-center rounded-xl border text-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-50",
                on ? "border-accent bg-accent/15" : "border-line bg-raised hover:border-muted/60",
              )}
            >
              <span aria-hidden>{o.emoji}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Round colour swatches; the chosen one shows a check and every swatch has a colour name. */
export function ColorPicker({
  colors,
  value,
  onChange,
  label,
  hint,
  disabled,
}: {
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
  label: string;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 block text-sm font-bold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {colors.map((c) => {
          const on = sameColor(c, value);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              aria-label={colorName(c)}
              title={colorName(c)}
              onClick={() => onChange(c)}
              className={cx(
                "grid h-11 w-11 place-items-center rounded-full border-2 transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50",
                on ? "scale-105 border-ink" : "border-transparent",
              )}
              style={{ background: c }}
            >
              {on && <Check size={20} strokeWidth={3} className="text-on-ink" aria-hidden />}
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}

/**
 * A yes/no question in a sheet. `onConfirm` runs the action and resolves true on success, which closes the sheet;
 * on failure the sheet stays open (the store already showed the error).
 */
export function ConfirmSheet({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await onConfirm();
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={busy ? () => undefined : onClose}
      title={title}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? "danger" : "primary"} className="flex-1" disabled={busy} onClick={() => void go()}>
            {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 px-5 pb-5 text-sm leading-relaxed text-muted">{body}</div>
    </Sheet>
  );
}

/** A question to ask before a change that is hard to undo (see ConfirmSheet). */
export interface Confirm {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Runs the change; resolves true on success. */
  action: () => Promise<boolean>;
}
