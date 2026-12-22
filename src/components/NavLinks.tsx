"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Building2, Users, ShieldCheck, ScrollText } from "lucide-react";

const icons = { dashboard: LayoutDashboard, projects: Building2, team: Users, roles: ShieldCheck, audit: ScrollText } as const;
export type NavItem = { href: string; label: string; icon: keyof typeof icons };

export function SidebarNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon }) => {
        const Icon = icons[icon];
        const active = path === href || path.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-navy-700 text-white" : "text-navy-300 hover:bg-navy-800 hover:text-white"}`}>
            <Icon size={17} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto border-b border-navy-800 bg-navy-900 px-3 py-2 lg:hidden">
      {items.map(({ href, label }) => {
        const active = path === href || path.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-navy-700 text-white" : "text-navy-300"}`}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
