import type { Metadata } from "next";
import GroupView from "@/components/groups/GroupView";
import { supabaseRest } from "@/lib/supabase";

type Params = { params: Promise<{ id: string }> };

// Public key only: private groups are invisible here, so their names never
// reach a share preview. Null for a private group and for no group at all: the
// database answers both the same, and so must this page. Undefined if it
// couldn't be looked up.
async function findPublicGroup(id: string): Promise<{ name: string; description: string | null; home_area: string | null } | null | undefined> {
  if (!supabaseRest) return undefined;
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
  try {
    const res = await fetch(
      `${supabaseRest.url}/rest/v1/groups?select=name,description,home_area&short_id=eq.${id}`,
      { headers: { apikey: supabaseRest.key }, cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return undefined;
    return ((await res.json()) as { name: string; description: string | null; home_area: string | null }[])[0] ?? null;
  } catch {
    return undefined;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const g = await findPublicGroup(id);
  // A failed lookup doesn't ask search engines to drop the page: it may be a public group.
  if (!g) return g === null ? { title: "Group", robots: { index: false } } : { title: "Group" };
  const description = g.description?.slice(0, 200) || `A car and bike group${g.home_area ? ` in ${g.home_area}` : ""} on Sunday Line.`;
  return {
    title: g.name,
    description,
    alternates: { canonical: `/g/${id}` },
    openGraph: { title: g.name, description, url: `/g/${id}` },
    twitter: { card: "summary_large_image", title: g.name, description },
  };
}

export default async function GroupPage({ params }: Params) {
  const { id } = await params;
  return <GroupView shortId={id} />;
}
