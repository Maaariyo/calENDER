"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Loader } from "@/components/groups/bits";
import { GroupView } from "@/components/groups/GroupView";
import { useStore } from "@/lib/store";

/** /group/?id=GROUP_ID (static export: no dynamic segments, so the id is a query string). */
export default function GroupPage() {
  return (
    <Suspense fallback={<Loader />}>
      <GroupRoute />
    </Suspense>
  );
}

function GroupRoute() {
  const params = useSearchParams();
  const { data } = useStore();
  if (!data) return <Loader />;
  return <GroupView id={params.get("id") ?? ""} />;
}
