"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Field, Input } from "@/components/ui";
import { DEMO_TOKENS } from "@/lib/repo/seed";
import { extractJoinToken } from "./helpers";

const FORM_ID = "join-link-form";

/** Paste an invite link (or just its code) to open the invitation. */
export function JoinLinkSheet({ demo, onClose }: { demo: boolean; onClose: () => void }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [tried, setTried] = useState(false);
  const token = extractJoinToken(value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!token) return;
    onClose();
    router.push(`/groups/?join=${encodeURIComponent(token)}`);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Join with a link"
      footer={
        <Button type="submit" form={FORM_ID} className="w-full">
          Open invitation
        </Button>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={submit} className="space-y-3 px-5 pb-5">
        <Field
          label="Invite link or code"
          hint={
            demo ? (
              <>
                This demo has one sample invitation: paste <b className="text-ink">{DEMO_TOKENS.bookClub}</b>. Real invite links need the connected version.
              </>
            ) : (
              "Paste the link someone sent you, or just the code at the end of it."
            )
          }
        >
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://…/groups/?join=…"
            autoFocus
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            maxLength={500}
          />
        </Field>
        {tried && !token && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {value.trim() ? "That doesn't look like an invite link. It should contain “join=” followed by a code." : "Paste an invite link or code first."}
          </p>
        )}
      </form>
    </Sheet>
  );
}
