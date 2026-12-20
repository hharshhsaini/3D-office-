export type NavItem = { href: string; label: string; icon: NavIcon; match?: "exact" | "prefix" };
export type NavIcon =
  | "dashboard"
  | "daily"
  | "history"
  | "office"
  | "tasks"
  | "seat"
  | "directory"
  | "projects"
  | "profile"
  | "overview"
  | "people"
  | "departments"
  | "avatars"
  | "settings";

export const WORKSPACE_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  // report history and the task list hang off the daily report and the dashboard
  { href: "/daily", label: "Daily report", icon: "daily" },
  { href: "/seat", label: "My seat", icon: "seat" },
  { href: "/directory", label: "Team", icon: "directory" },
  { href: "/projects", label: "Projects", icon: "projects" },
  { href: "/profile", label: "Profile", icon: "profile" },
];

// the 3D office is the founders' view; /office itself also refuses non-admins on the server
export const ADMIN_NAV: NavItem[] = [
  { href: "/office", label: "3D Office", icon: "office" },
  { href: "/admin", label: "Founder dashboard", icon: "overview", match: "exact" },
  { href: "/admin/people", label: "People & access", icon: "people" },
  { href: "/admin/departments", label: "Departments", icon: "departments" },
  { href: "/admin/avatars", label: "Avatar registry", icon: "avatars" },
  { href: "/admin/settings", label: "Settings", icon: "settings" },
];
