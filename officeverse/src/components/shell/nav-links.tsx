"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Armchair,
  Box,
  ClipboardList,
  FolderKanban,
  Gauge,
  History,
  LayoutDashboard,
  ListTodo,
  Network,
  PersonStanding,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { NavIcon, NavItem } from "./nav-config";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  daily: ClipboardList,
  history: History,
  tasks: ListTodo,
  seat: Armchair,
  office: Box,
  directory: Users,
  projects: FolderKanban,
  profile: UserRound,
  overview: Gauge,
  people: ShieldCheck,
  departments: Network,
  avatars: PersonStanding,
  settings: Settings,
};

function isActive(pathname: string, item: NavItem) {
  if (item.match === "exact") return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function NavLinks({ items, orientation = "vertical" }: { items: NavItem[]; orientation?: "vertical" | "horizontal" }) {
  const pathname = usePathname();
  return (
    <ul className={orientation === "vertical" ? "space-y-0.5" : "flex gap-1"}>
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = isActive(pathname, item);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                orientation === "horizontal" && "whitespace-nowrap",
                active ? "bg-ink-800 text-ink-100" : "text-ink-400 hover:bg-ink-850 hover:text-ink-100",
              )}
            >
              <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-ink-500")} aria-hidden />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
