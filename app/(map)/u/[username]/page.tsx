import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProfileView from "@/components/profile/ProfileView";
import { supabaseRest, USERNAME_PATTERN } from "@/lib/supabase";

type Params = { params: Promise<{ username: string }> };

interface PublicProfile {
  username: string;
  display_name: string;
  bio: string | null;
  is_private: boolean;
}

// Reads with the public key only, so it can never see more than a signed-out visitor.
// Null if there's no such profile, undefined if it couldn't be looked up (the
// page still opens, and loads the profile in the browser). One lookup a visit.
const findProfile = cache(async (username: string): Promise<PublicProfile | null | undefined> => {
  if (!supabaseRest) return undefined;
  if (!USERNAME_PATTERN.test(username)) return null;
  try {
    const res = await fetch(
      `${supabaseRest.url}/rest/v1/profiles?select=username,display_name,bio,is_private&username=eq.${username}`,
      { headers: { apikey: supabaseRest.key }, cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return undefined;
    const rows = (await res.json()) as PublicProfile[];
    return rows[0] ?? null;
  } catch {
    return undefined;
  }
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { username } = await params;
  const p = await findProfile(username.toLowerCase());
  if (!p) return { title: "Profile" };
  const title = `${p.display_name} (@${p.username})`;
  const description = p.is_private ? "A private Sunday Line profile." : p.bio || `${p.display_name} on Sunday Line.`;
  return {
    title,
    description,
    alternates: { canonical: `/u/${p.username}` },
    openGraph: { title, description, url: `/u/${p.username}`, type: "profile" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function ProfilePage({ params }: Params) {
  const username = (await params).username.toLowerCase();
  if ((await findProfile(username)) === null) notFound();
  return <ProfileView username={username} />;
}
