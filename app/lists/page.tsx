"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ListDetail } from "@/components/lists/ListDetail";
import { ListsIndex } from "@/components/lists/ListsIndex";
import { useStore } from "@/lib/store";

/** /lists/ (index, respects the group scope) and /lists/?id=LIST_ID (one list). */
export default function ListsPage() {
  return (
    <Suspense fallback={null}>
      <ListsRoute />
    </Suspense>
  );
}

function ListsRoute() {
  const params = useSearchParams();
  const { data } = useStore();
  const id = params.get("id");
  if (!data) return null;
  return <div className="mx-auto w-full max-w-3xl px-4 py-4 md:px-8 md:py-6">{id ? <ListDetail id={id} /> : <ListsIndex />}</div>;
}
