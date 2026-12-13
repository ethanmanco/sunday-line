import Link from "next/link";

/** A username nobody has: the same words the page itself shows, with a real "not found" for search engines. */
export default function NoProfile() {
  return (
    <div className="page narrow">
      <h1>No one here</h1>
      <p>There&apos;s no profile at this address. <Link href="/">Back to the roads</Link></p>
    </div>
  );
}
