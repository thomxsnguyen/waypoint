import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import Link from "next/link";

export function Header({ account }: { account?: ReactNode }) {
  return (
    <header className="topbar">
      <Brand href="/trips" />
      <div className="topbar-right">
        <nav aria-label="Main navigation" className="workspace-controls">
          <Link href="/">Home</Link>
          <Link href="/trips">My Trips</Link>
          <Link href="/trips/explore">Explore</Link>
          <Link href="/trips/saved">Saved places</Link>
        </nav>
        {account}
      </div>
    </header>
  );
}
