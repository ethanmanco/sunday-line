"use client";

import { openFeedback, type FeedbackKind } from "@/lib/feedback";
import { accountsEnabled } from "@/lib/supabase";

/** Opens the feedback form (plan 162), for pages that are built on the server. */
export default function FeedbackButton({ kind, className = "button ghost", children }: { kind?: FeedbackKind; className?: string; children: React.ReactNode }) {
  if (!accountsEnabled) return null;
  return <button type="button" className={className} onClick={() => openFeedback(kind)}>{children}</button>;
}
