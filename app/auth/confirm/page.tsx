"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { codeAskedHere, getSupabase, takeReturn } from "@/lib/supabase";

// The kinds of link this site sends: sign in, and confirm a new account.
const LINK_TYPES: EmailOtpType[] = ["email", "magiclink", "signup"];

function Confirm() {
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // A link opened in a browser that didn't ask for one waits for a tap (plan 19).
  const [ask, setAsk] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    const tokenHash = params.get("token_hash");
    const type = (params.get("type") ?? "email") as EmailOtpType;
    if (tokenHash && !LINK_TYPES.includes(type)) {
      setError("This link isn't one this site sends.");
      return;
    }
    // Supabase's default email links sign in through the address bar (after the #).
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access = hash.get("access_token");
    const refresh = hash.get("refresh_token");
    if ((tokenHash || (access && refresh)) && !confirmed && !codeAskedHere()) {
      setAsk(true);
      return;
    }
    const sb = getSupabase();
    if (!sb) {
      setError("Accounts aren't switched on for this copy of the site yet.");
      return;
    }
    const go = async (userId: string) => {
      const { data: profile } = await sb.from("profiles").select("id").eq("id", userId).maybeSingle();
      router.replace(profile ? takeReturn() ?? "/" : "/me");
    };
    if (!tokenHash) {
      if (!access || !refresh) {
        setError("This sign-in link has expired or was already used. Ask for a new code.");
        return;
      }
      history.replaceState(null, "", window.location.pathname + window.location.search);
      sb.auth.setSession({ access_token: access, refresh_token: refresh }).then(({ data, error }) => {
        if (error || !data.user) setError("This sign-in link has expired or was already used. Ask for a new code.");
        else go(data.user.id);
      });
      return;
    }
    sb.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ data, error }) => {
      if (error || !data.user) {
        setError("This sign-in link has expired or was already used. Ask for a new code.");
        return;
      }
      go(data.user.id);
    });
  }, [params, router, confirmed]);

  if (ask && !confirmed) {
    return (
      <div className="page narrow">
        <h1>Finish signing in?</h1>
        <p>
          This link signs this browser in to the account it was emailed to. Continue only if you asked for a sign-in
          email just now. If someone sent you this link, don&apos;t: it would sign you in to their account.
        </p>
        <p>
          <button type="button" className="button" onClick={() => { setAsk(false); setConfirmed(true); }}>Continue</button>{" "}
          <Link href="/" className="button ghost">Not me</Link>
        </p>
      </div>
    );
  }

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

export default function ConfirmPage() {
  return (
    <Suspense fallback={<div className="page narrow"><p>One moment...</p></div>}>
      <Confirm />
    </Suspense>
  );
}
