"use client";

import { cx } from "@/components/ui";

export interface EmojiOption {
  e: string;
  name: string;
}

export const LIST_EMOJIS: readonly EmojiOption[] = [
  { e: "📝", name: "Memo" },
  { e: "🛒", name: "Shopping cart" },
  { e: "✅", name: "Check mark" },
  { e: "🧹", name: "Broom" },
  { e: "🍽️", name: "Plate" },
  { e: "🥦", name: "Broccoli" },
  { e: "🎁", name: "Gift" },
  { e: "🧳", name: "Luggage" },
  { e: "📦", name: "Package" },
  { e: "🏠", name: "House" },
  { e: "💊", name: "Medicine" },
  { e: "📚", name: "Books" },
  { e: "🎉", name: "Party" },
  { e: "✈️", name: "Plane" },
  { e: "🐾", name: "Paw prints" },
  { e: "📌", name: "Pin" },
  { e: "💡", name: "Idea" },
  { e: "🔧", name: "Wrench" },
];

export const GOAL_EMOJIS: readonly EmojiOption[] = [
  { e: "💜", name: "Purple heart" },
  { e: "🍝", name: "Dinner" },
  { e: "🎲", name: "Game" },
  { e: "🎬", name: "Movie" },
  { e: "🥾", name: "Hike" },
  { e: "☕", name: "Coffee" },
  { e: "🍻", name: "Drinks" },
  { e: "🎮", name: "Video games" },
  { e: "🏸", name: "Sport" },
  { e: "🎨", name: "Art" },
  { e: "🎤", name: "Karaoke" },
  { e: "🧘", name: "Yoga" },
  { e: "🌙", name: "Night out" },
  { e: "🍿", name: "Popcorn" },
  { e: "🚴", name: "Cycling" },
  { e: "🏖️", name: "Beach" },
  { e: "📞", name: "Call" },
  { e: "🏔️", name: "Mountains" },
];

/** A small grid of emoji buttons (one selected). Each button is a 44 px target with a spoken name. */
export function EmojiPicker({ label, value, onChange, options }: { label: string; value: string; onChange: (emoji: string) => void; options: readonly EmojiOption[] }) {
  const shown = options.some((o) => o.e === value) || !value ? options : [{ e: value, name: "Current emoji" }, ...options];
  return (
    <fieldset>
      <legend className="mb-1.5 block text-sm font-bold">{label}</legend>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
        {shown.map((o) => {
          const active = o.e === value;
          return (
            <button
              key={o.e}
              type="button"
              aria-label={o.name}
              aria-pressed={active}
              title={o.name}
              onClick={() => onChange(o.e)}
              className={cx(
                "grid h-11 place-items-center rounded-xl border text-xl transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                active ? "border-accent bg-accent/15" : "border-line bg-raised hover:border-muted/60",
              )}
            >
              <span aria-hidden>{o.e}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
