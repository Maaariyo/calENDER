"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Loader } from "@/components/groups/bits";
import { GroupList } from "@/components/groups/GroupList";
import { useStore } from "@/lib/store";

/** /groups/ and /groups/?join=TOKEN (static export: the token comes from the query string). */
export default function GroupsPage() {
  return (
    <Suspense fallback={<Loader />}>
      <Groups />
    </Suspense>
  );
}

function Groups() {
  const params = useSearchParams();
  const { data } = useStore();
  if (!data) return <Loader />;
  const join = params.get("join")?.trim() || null;
  return <GroupList joinToken={join} />;
}
