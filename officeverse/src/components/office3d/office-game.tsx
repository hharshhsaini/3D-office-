"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Canvas } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import {
  Building2,
  ChevronDown,
  CircleHelp,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  MapPin,
  Menu,
  PersonStanding,
  RotateCw,
  Search,
  Settings2,
  TriangleAlert,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { formatDateTime, formatDay } from "@/lib/dates";
import { buildCollisionWorld, parseCollisionFile, type SolidBox } from "@/lib/office3d/collision";
import { parseOfficeLayout } from "@/lib/office3d/layout";
import type { AvatarPlacement, OfficeLayout, OfficeSceneConfig, RosterEntry } from "@/lib/office3d/types";
import { AvatarLayer } from "./avatar-layer";
import { FounderProfilePanel } from "./founder-profile-panel";
import type { CharacterStatus } from "./playable-character";
import { FixedCamera, PlayerController, type Teleport } from "./player-controller";
import { OfficeEffects, OfficeEnvironment, RendererToneMapping } from "./scene-look";
import { SceneSource, type DoorBlocker, type PlayerPosition, type SceneStatus } from "./scene-source";
import { usePointerLock } from "./use-pointer-lock";

export type OfficeGameProps = {
  config: OfficeSceneConfig;
  avatars: AvatarPlacement[];
  roster: RosterEntry[];
  focusId: string | null;
  viewer: { name: string; photoUrl: string | null };
  today: string;
  timezone: string;
  /** sign-ups waiting for a founder to approve them */
  pendingApprovals?: number;
  /** development comparisons: a fixed camera (position, look direction, vertical fov) instead of the game */
  fixedView?: { position: [number, number, number]; direction: [number, number, number]; fov: number } | null;
};

/** The founder's 3D office: walk around, find people, open their profile and today's work. */
export default function OfficeGame({ config, avatars, roster, focusId, viewer, today, timezone, pendingApprovals = 0, fixedView }: OfficeGameProps) {
  const router = useRouter();
  // new seats, reports and sign-ups show up without a reload: the server page is re-read every
  // 30 s while the tab is visible, and when the founder comes back to it (the scene stays loaded)
  useEffect(() => {
    if (fixedView) return;
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, fixedView]);
  const [sceneStatus, setSceneStatus] = useState<SceneStatus>("loading");
  const [layout, setLayout] = useState<OfficeLayout | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  // furniture measured from the model; null until loaded, [] if there is no such file
  const [furniture, setFurniture] = useState<SolidBox[] | null>(null);
  const [selected, setSelected] = useState<string | null>(focusId);
  const [nearby, setNearby] = useState<string | null>(null);
  // opened with ?focus=<employee>: start next to them
  const [teleport, setTeleport] = useState<Teleport | null>(() => {
    const a = focusId ? avatars.find((x) => x.employeeId === focusId) : null;
    return a ? standBehind(a, 0) : null;
  });
  const [rosterOpen, setRosterOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [quality, setQuality] = useState<Quality>(readQuality);
  const [baked, setBaked] = useState(false);
  const [character, setCharacter] = useState<CharacterStatus>("loading");
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // L: lock the pointer to the view and steer the camera with the mouse (released while a profile is open)
  const pointer = usePointerLock(canvas, !selected && !fixedView);
  const playerPosition = useRef<PlayerPosition>({ x: config.spawn.x, z: config.spawn.z });
  const doors = useRef<DoorBlocker[]>([]);
  const trackDoors = useCallback((d: DoorBlocker[]) => {
    doors.current = d;
  }, []);
  const trackPlayer = useCallback((x: number, z: number) => {
    playerPosition.current.x = x;
    playerPosition.current.z = z;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(config.layoutUrl, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((json) => setLayout(parseOfficeLayout(json)))
      .catch((e: Error) => e.name !== "AbortError" && setLayoutError(e.message));
    return () => controller.abort();
  }, [config.layoutUrl]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(config.collisionUrl, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((json) => setFurniture(parseCollisionFile(json)))
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        // without it the layout's own furniture rectangles still stop the body
        console.warn(`Office furniture collision (${config.collisionUrl}): ${e.message}. Using the layout's colliders only.`);
        setFurniture([]);
      });
    return () => controller.abort();
  }, [config.collisionUrl]);

  const collision = useMemo(() => (layout && furniture ? buildCollisionWorld(layout.colliders, furniture, layout.ceilingHeight) : null), [layout, furniture]);

  const avatarById = useMemo(() => new Map(avatars.map((a) => [a.employeeId, a])), [avatars]);
  const nameOf = useCallback((id: string) => roster.find((r) => r.id === id)?.name ?? avatarById.get(id)?.label.name ?? "this person", [roster, avatarById]);

  const goTo = useCallback(
    (id: string) => {
      const a = avatarById.get(id);
      if (a) setTeleport(standBehind(a, Date.now()));
    },
    [avatarById],
  );

  const close = useCallback(() => setSelected(null), []);
  const onStatus = useCallback((s: SceneStatus) => setSceneStatus(s), []);

  // E opens the profile of whoever the founder is standing next to
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (e.code === "KeyE" && nearby && !selected) setSelected(nearby);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nearby, selected]);

  const submittedToday = roster.filter((r) => r.today === "submitted").length;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#0b0e12] text-ink-100">
      <Canvas
        camera={{ fov: 62, near: 0.05, far: 140, position: [10, 4, 22] }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => setCanvas(gl.domElement)}
      >
        {/* the sky seen through the windows, as office.blend's world colour */}
        <color attach="background" args={["#dbe7f3"]} />
        {baked ? (
          // the office carries its own Cycles light; the environment lights the people and the
          // small things that aren't baked (chairs, plants, monitors)
          <OfficeEnvironment intensity={0.45} />
        ) : (
          <>
            <OfficeEnvironment />
            <hemisphereLight args={["#fff8ee", "#3a3f46", 0.4]} />
            <ambientLight intensity={0.1} />
            {/* daylight from the west windows, and a weaker fill from the east */}
            <directionalLight position={[-8, 12, 9]} intensity={0.9} />
            <directionalLight position={[16, 9, 2]} intensity={0.3} />
          </>
        )}
        {quality === "high" ? <OfficeEffects baked={baked} /> : <RendererToneMapping baked={baked} />}
        <SceneSource
          url={config.sceneUrl}
          onStatus={onStatus}
          player={playerPosition}
          onDoors={trackDoors}
          lightmapUrl={config.lightmapUrl}
          onLightmap={setBaked}
          reflections={quality === "high"}
        />
        <AvatarLayer avatars={avatars} selectedId={selected} nearbyId={nearby} onSelect={setSelected} />
        {fixedView ? <FixedCamera view={fixedView} /> : null}
        <PlayerController
          driveCamera={!fixedView}
          config={config}
          layout={layout}
          collision={collision}
          avatars={avatars}
          paused={Boolean(selected)}
          teleport={teleport}
          onNearby={setNearby}
          onMove={trackPlayer}
          onCharacter={setCharacter}
          doors={doors}
        />
      </Canvas>

      {sceneStatus === "loading" ? <LoadingOverlay /> : null}

      {/* top-left: where you are */}
      <div className="pointer-events-none absolute left-4 top-4 z-10 flex max-w-[calc(100%-8rem)] flex-col gap-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-ink-700/80 bg-ink-950/80 px-3 py-2 backdrop-blur">
          <Building2 className="size-4 text-accent" aria-hidden />
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Spacewire office</p>
            <p className="text-xs text-ink-400">
              {formatDay(today)} · {submittedToday}/{roster.length} reports submitted
            </p>
          </div>
        </div>
        {pendingApprovals > 0 ? (
          <Link
            href="/admin/people"
            className="pointer-events-auto flex items-center gap-2 self-start rounded-xl border border-warn/40 bg-ink-950/85 px-3 py-2 text-xs text-warn backdrop-blur hover:border-warn"
          >
            <UserCheck className="size-4" aria-hidden />
            {pendingApprovals === 1 ? "1 sign-up is" : `${pendingApprovals} sign-ups are`} waiting for your approval
          </Link>
        ) : null}
        {sceneStatus === "loaded" && character !== "ready" ? (
          <div
            className={cn(
              "pointer-events-auto flex items-start gap-2 rounded-xl border bg-ink-950/90 p-3 text-xs",
              character === "loading" ? "border-ink-700/80 text-ink-300" : "border-bad/30 text-bad",
            )}
          >
            {character === "loading" ? <LoaderCircle className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden /> : <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
            <span>
              {character === "loading"
                ? "Loading your character…"
                : character === "failed"
                  ? `Your character (${config.founderModelUrl}) could not be loaded.`
                  : "Your character has no animation clips (Idle / Walk / Run), so it can't walk naturally."}
            </span>
          </div>
        ) : null}
        {sceneStatus === "failed" || layoutError ? (
          <div className="pointer-events-auto flex items-start gap-2 rounded-xl border border-bad/30 bg-ink-950/90 p-3 text-xs text-bad">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              {sceneStatus === "failed" ? `The office model (${config.sceneUrl}) could not be loaded. ` : ""}
              {layoutError ? `Office layout (${config.layoutUrl}): ${layoutError}. Walls and furniture are not solid.` : ""}
            </span>
          </div>
        ) : null}
      </div>

      {/* top-right: team + founder tools */}
      <div className="absolute right-4 top-4 z-20 flex items-start gap-2">
        <button
          type="button"
          onClick={() => setRosterOpen((v) => !v)}
          className="flex items-center gap-2 rounded-xl border border-ink-700/80 bg-ink-950/80 px-3 py-2 text-sm backdrop-blur hover:border-accent/50"
          aria-expanded={rosterOpen}
        >
          <Users className="size-4 text-accent" aria-hidden /> Team <span className="text-ink-500">{roster.length}</span>
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded-xl border border-ink-700/80 bg-ink-950/80 p-2.5 backdrop-blur hover:border-accent/50"
            aria-expanded={menuOpen}
            title="Founder tools"
          >
            <Menu className="size-4" aria-hidden />
            <span className="sr-only">Founder tools</span>
          </button>
          {menuOpen ? (
            <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-ink-700 bg-ink-950/95 py-1 text-sm shadow-2xl backdrop-blur">
              <p className="flex items-center gap-2 px-3 py-2 text-xs text-ink-500">
                <Avatar src={viewer.photoUrl} name={viewer.name} size="xs" /> {viewer.name || "Founder"}
              </p>
              <MenuLink href="/admin" icon={<LayoutDashboard className="size-4" />}>Founder dashboard</MenuLink>
              <MenuLink href="/admin/people" icon={<Users className="size-4" />}>
                People & access{pendingApprovals ? ` · ${pendingApprovals} waiting` : ""}
              </MenuLink>
              <MenuLink href="/admin/avatars" icon={<PersonStanding className="size-4" />}>Place employees (avatars)</MenuLink>
              <MenuLink href="/admin/settings" icon={<Settings2 className="size-4" />}>Settings</MenuLink>
              <MenuLink href="/dashboard" icon={<LayoutDashboard className="size-4" />}>My workspace</MenuLink>
              <form action={signOut} className="border-t border-ink-800">
                <button type="submit" className="flex w-full items-center gap-2 px-3 py-2 text-left text-ink-300 hover:bg-ink-800 hover:text-ink-50">
                  <LogOut className="size-4" aria-hidden /> Sign out
                </button>
              </form>
            </div>
          ) : null}
        </div>
      </div>

      {rosterOpen ? (
        <Roster
          roster={roster}
          placed={avatarById}
          layout={layout}
          timezone={timezone}
          onClose={() => setRosterOpen(false)}
          onRefresh={() => router.refresh()}
          onPick={(id) => {
            if (avatarById.has(id)) goTo(id);
            setSelected(id);
          }}
          onArea={(view) => setTeleport({ ...view, key: Date.now() })}
        />
      ) : null}

      {/* bottom-left: controls */}
      <div className="absolute bottom-4 left-4 z-10">
        {helpOpen ? (
          <div className="w-64 rounded-xl border border-ink-700/80 bg-ink-950/85 p-3 text-xs text-ink-300 backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500">Controls</p>
              <button type="button" onClick={() => setHelpOpen(false)} className="rounded p-0.5 text-ink-500 hover:text-ink-200" title="Hide controls">
                <X className="size-3.5" aria-hidden />
                <span className="sr-only">Hide controls</span>
              </button>
            </div>
            <ul className="space-y-1">
              <Control keys={["W", "A", "S", "D"]}>walk (or arrow keys)</Control>
              <Control keys={["Shift"]}>run</Control>
              <Control keys={["L"]}>lock the mouse to look around (L or Esc to free it)</Control>
              <Control keys={["Drag"]}>look around without the lock</Control>
              <Control keys={["Scroll"]}>zoom</Control>
              <Control keys={["E"]}>open the profile of someone nearby</Control>
              <Control keys={["Esc"]}>close a profile</Control>
            </ul>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-ink-500">Graphics</span>
              <span className="flex overflow-hidden rounded-md border border-ink-700">
                {(["high", "fast"] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuality(q);
                      saveQuality(q);
                    }}
                    className={cn("px-2 py-0.5 text-[11px] capitalize", quality === q ? "bg-accent text-ink-950" : "text-ink-300 hover:bg-ink-800")}
                    aria-pressed={quality === q}
                  >
                    {q}
                  </button>
                ))}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-ink-500">
              {avatars.length ? `${avatars.length} of ${roster.length} employees are at their seats.` : "Nobody has picked a seat yet."} Employees choose
              their own seat on{" "}
              <Link href="/seat" className="text-accent hover:underline">
                My seat
              </Link>
              ; the office updates by itself.
            </p>
          </div>
        ) : (
          <button type="button" onClick={() => setHelpOpen(true)} className="rounded-xl border border-ink-700/80 bg-ink-950/80 p-2.5 backdrop-blur" title="Show controls">
            <CircleHelp className="size-4" aria-hidden />
            <span className="sr-only">Show controls</span>
          </button>
        )}
      </div>

      {/* mouse lock: hint and state, bottom-right */}
      {!fixedView ? (
        <div className="absolute bottom-4 right-4 z-10 flex flex-col items-end gap-2">
          {pointer.error ? (
            <p role="status" className="max-w-72 rounded-xl border border-warn/30 bg-ink-950/90 px-3 py-2 text-xs text-warn backdrop-blur">
              {pointer.error}
            </p>
          ) : null}
          <button
            type="button"
            onClick={pointer.toggle}
            disabled={Boolean(selected)}
            aria-pressed={pointer.locked}
            className={cn(
              "flex items-center gap-2 rounded-xl border bg-ink-950/80 px-3 py-2 text-xs backdrop-blur transition-colors disabled:opacity-50",
              pointer.locked ? "border-accent/60 text-ink-50" : "border-ink-700/80 text-ink-300 hover:border-accent/50",
            )}
          >
            <kbd className="rounded border border-ink-600 bg-ink-800 px-1.5 font-mono text-[10px] text-ink-100">L</kbd>
            <span>- Toggle Mouse Lock</span>
            <span className={cn("flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px]", pointer.locked ? "bg-accent/15 text-accent" : "bg-ink-800 text-ink-500")}>
              <LockKeyhole className="size-3" aria-hidden />
              {pointer.locked ? "On" : "Off"}
            </span>
          </button>
        </div>
      ) : null}

      {/* aiming dot while the mouse steers the camera */}
      {pointer.locked ? <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70 ring-1 ring-black/40" aria-hidden /> : null}

      {/* interaction prompt */}
      {nearby && !selected ? (
        <div className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-accent/40 bg-ink-950/90 py-1.5 pl-1.5 pr-4 text-sm shadow-lg shadow-black/40 backdrop-blur">
            <kbd className="rounded-full bg-accent px-2.5 py-1 font-mono text-xs font-semibold text-ink-950">E</kbd>
            <button type="button" onClick={() => setSelected(nearby)} className="hover:text-accent">
              View {nameOf(nearby)}&apos;s profile
            </button>
          </div>
        </div>
      ) : null}

      {selected ? <FounderProfilePanel employeeId={selected} onClose={close} /> : null}
    </div>
  );
}

type Quality = "high" | "fast";
const QUALITY_KEY = "officeverse.office.quality";

/** "high" adds ambient occlusion and glow; "fast" is for slower laptops. Remembered per browser. */
function readQuality(): Quality {
  try {
    return window.localStorage.getItem(QUALITY_KEY) === "fast" ? "fast" : "high";
  } catch {
    return "high";
  }
}

function saveQuality(q: Quality) {
  try {
    window.localStorage.setItem(QUALITY_KEY, q);
  } catch {
    // private mode: the choice just isn't remembered
  }
}

/** Just behind a placed employee, looking the way they face (people stand facing their desk). */
function standBehind(a: AvatarPlacement, key: number): Teleport {
  const yaw = (a.rotationDeg[1] * Math.PI) / 180;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { x: a.position[0] - fx * 1.3, z: a.position[2] - fz * 1.3, yawDeg: (Math.atan2(-fx, -fz) * 180) / Math.PI, key };
}

function LoadingOverlay() {
  const { progress } = useProgress();
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#0b0e12]">
      <LoaderCircle className="size-6 animate-spin text-accent" aria-hidden />
      <p className="mt-3 text-sm text-ink-300">Loading the office… {Math.round(progress)}%</p>
      <div className="mt-3 h-1 w-56 overflow-hidden rounded-full bg-ink-800">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

function MenuLink({ href, icon, children }: { href: "/admin" | "/admin/people" | "/admin/avatars" | "/admin/settings" | "/dashboard"; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-2 px-3 py-2 text-ink-300 hover:bg-ink-800 hover:text-ink-50">
      <span className="text-ink-500">{icon}</span>
      {children}
    </Link>
  );
}

function Control({ keys, children }: { keys: string[]; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span className="flex gap-0.5">
        {keys.map((k) => (
          <kbd key={k} className="min-w-5 rounded border border-ink-600 bg-ink-800 px-1 text-center font-mono text-[10px] text-ink-200">
            {k}
          </kbd>
        ))}
      </span>
      <span>{children}</span>
    </li>
  );
}

const TODAY_STATE: Record<RosterEntry["today"], { label: string; className: string }> = {
  submitted: { label: "Submitted", className: "border-ok/30 bg-ok/10 text-ok" },
  draft: { label: "Not submitted · draft", className: "border-warn/30 bg-warn/10 text-warn" },
  missing: { label: "Not submitted", className: "border-bad/30 bg-bad/10 text-bad" },
};

function Roster({
  roster,
  placed,
  layout,
  timezone,
  onClose,
  onRefresh,
  onPick,
  onArea,
}: {
  roster: RosterEntry[];
  placed: Map<string, AvatarPlacement>;
  layout: OfficeLayout | null;
  timezone: string;
  onClose: () => void;
  onRefresh: () => void;
  onPick: (id: string) => void;
  onArea: (view: { x: number; z: number; yawDeg: number }) => void;
}) {
  const [query, setQuery] = useState("");
  const [areasOpen, setAreasOpen] = useState(false);
  const q = query.trim().toLowerCase();
  const list = q ? roster.filter((r) => [r.name, r.title, r.department].some((v) => v?.toLowerCase().includes(q))) : roster;

  return (
    <aside className="absolute bottom-20 right-4 top-16 z-20 flex w-80 flex-col overflow-hidden rounded-2xl border border-ink-700 bg-ink-950/92 shadow-2xl backdrop-blur" aria-label="Team">
      <div className="flex items-center justify-between border-b border-ink-800 px-4 py-3">
        <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-accent">Team today</p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onRefresh} className="rounded-md p-1.5 text-ink-400 hover:bg-ink-800 hover:text-ink-100" title="Refresh report status">
            <RotateCw className="size-3.5" aria-hidden />
            <span className="sr-only">Refresh</span>
          </button>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-ink-400 hover:bg-ink-800 hover:text-ink-100" title="Close">
            <X className="size-3.5" aria-hidden />
            <span className="sr-only">Close team list</span>
          </button>
        </div>
      </div>
      <label className="mx-3 mt-3 flex items-center gap-2 rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-1.5">
        <Search className="size-3.5 text-ink-500" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find someone" className="w-full bg-transparent text-sm outline-none placeholder:text-ink-600" />
      </label>
      <ul className="mt-2 flex-1 overflow-y-auto px-2 pb-2">
        {list.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onPick(r.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-ink-800/70">
              <Avatar src={r.photoUrl} name={r.name} size="sm" ring={r.color} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink-100">{r.name}</span>
                <span className="block truncate text-[11px] text-ink-500">
                  {[r.title, r.department].filter(Boolean).join(" · ") || "No title yet"}
                  {placed.has(r.id) ? "" : " · not placed in office"}
                </span>
              </span>
              <span
                className={cn("shrink-0 rounded-full border px-1.5 py-0.5 text-[10px]", TODAY_STATE[r.today].className)}
                title={r.submittedAt ? `Submitted ${formatDateTime(r.submittedAt, timezone)}` : undefined}
              >
                {TODAY_STATE[r.today].label}
              </span>
            </button>
          </li>
        ))}
        {!list.length ? <li className="px-3 py-6 text-center text-sm text-ink-500">{roster.length ? "No match." : "No active employees yet."}</li> : null}
      </ul>
      {layout?.viewpoints.length ? (
        <div className="border-t border-ink-800">
          <button type="button" onClick={() => setAreasOpen((v) => !v)} className="flex w-full items-center justify-between px-4 py-2.5 text-xs text-ink-300 hover:text-ink-100" aria-expanded={areasOpen}>
            <span className="flex items-center gap-2">
              <MapPin className="size-3.5 text-accent" aria-hidden /> Go to an area
            </span>
            <ChevronDown className={cn("size-3.5 transition-transform", areasOpen && "rotate-180")} aria-hidden />
          </button>
          {areasOpen ? (
            <div className="flex flex-wrap gap-1.5 px-3 pb-3">
              {layout.viewpoints.map((v) => (
                <button key={v.label} type="button" onClick={() => onArea(v.view)} className="rounded-full border border-ink-700 bg-ink-900 px-2.5 py-1 text-[11px] text-ink-300 hover:border-accent/50 hover:text-ink-50">
                  {v.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
