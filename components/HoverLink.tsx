"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A link that loads its page early only once the mouse or a finger is on it
 * (plan 182). Next.js loads every link on screen, which was 11 of the 61
 * requests a first visit makes, for pages most people never open.
 */
export default function HoverLink({ onPointerEnter, ...props }: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [near, setNear] = useState(false);
  return (
    <Link
      {...props}
      prefetch={near ? null : false}
      onPointerEnter={(e) => {
        setNear(true);
        onPointerEnter?.(e);
      }}
    />
  );
}
