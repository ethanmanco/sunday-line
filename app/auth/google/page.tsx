"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readReturn, takeTry } from "@/lib/google";
import { getSupabase, takeReturn } from "@/lib/supabase";

/** Where Google sends people back to (13.0). */
export default function GooglePage() {
  const router = useRouter();
  const ran = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ran.current) return; // a token works once
    ran.current = true;
    const back = readReturn(window.location.hash, takeTry(), Date.now());
    // The token doesn't stay in the address bar or the history.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    const sb = getSupabase();
    if (!sb) {
      setError("Accounts aren't switched on for this copy of the site yet.");
      return;
    }
    if ("problem" in back) {
      if (back.problem === "cancelled") router.replace("/signin");
      else setError("Google sign-in didn't finish. Try again, or use your email.");
      return;
    }
    const failed = () => setError("Google sign-in didn't work. Try again, or use your email.");
    (async () => {
      const { data, error } = await sb.auth.signInWithIdToken({ provider: "google", token: back.token, nonce: back.nonce });
      if (error || !data.user) return failed();
      const { data: profile } = await sb.from("profiles").select("id").eq("id", data.user.id).maybeSingle();
      router.replace(profile ? takeReturn() ?? "/" : "/me");
    })().catch(failed);
  }, [router]);

  return (
    <div className="page narrow">
      <h1>Signing you in</h1>
      {error ? (
        <p className="hint warn" role="alert">
          {error} <Link href="/signin">Back to sign in</Link>
        </p>
      ) : (
        <p>One moment...</p>
      )}
    </div>
  );
}
