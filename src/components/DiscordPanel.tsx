import { call, toaster } from "@decky/api";
import { DialogButton, Focusable, NavEntryPositionPreferences, Router, TextField } from "@decky/ui";
import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import {
  FaChevronLeft, FaChevronRight, FaHashtag, FaVolumeUp, FaMicrophoneAlt, FaMicrophoneAltSlash,
  FaHeadphones, FaExternalLinkAlt, FaPaperPlane, FaDiscord, FaEllipsisH, FaGamepad,
  FaDesktop, FaVolumeMute, FaPhone, FaPhoneSlash, FaUserFriends, FaMinus, FaPlus, FaPlay, FaAt,
} from "react-icons/fa";
import { useDeckcordState } from "../hooks/useDeckcordState";

type Guild = { id: string; name: string; icon: string | null };
type Member = { id: string; name: string; avatar: string | null };
type TextChannel = { id: string; name: string; recipient?: string | null; dm?: boolean };
type VoiceChannel = { id: string; name: string; users: Member[] };
type Section = { id: string; name: string; text: TextChannel[]; voice: VoiceChannel[] };
type Channels = { text: TextChannel[]; voice: VoiceChannel[]; sections?: Section[] };
type Settings = { noise: boolean; echo: boolean; autoSens: boolean; alwaysOn: boolean };
type Message = { id: string; author: string; content: string; time: string };
type Friend = { id: string; name: string; avatar: string | null; status: string; game: string | null };
type DM = { id: string; name: string; avatar: string | null; recipient: string | null; group: boolean };
type Friends = { friends: Friend[]; dms: DM[] };
type View = { level: "servers" } | { level: "friends" } | { level: "channels"; guild: Guild } | { level: "text"; guild: Guild } | { level: "chat"; guild: Guild; channel: TextChannel } | { level: "settings"; back: View };
// Pseudo guild for DMs, so the chat view can be reused.
const DM_GUILD: Guild = { id: "@me", name: "Direct messages", icon: null };
const QUICK_REPLIES = ["brb", "gg", "on my way", "joining in 5", "can't talk, on controller"];
const STATUS_COLOR: Record<string, string> = { online: "#23a55a", idle: "#f0b232", dnd: "#f23f43", streaming: "#593695" };

const ACCENT = "#5865f2";
const FOCUS = "#1f6feb";
const TEXT = "#f2f3f5";
const SUB = "#c4c9d4";
const ICON = "#dbdee1";
const MUTED_ICON = "#b5bac1";
const RED = "#da373c";

const row: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  width: "100%",
  minWidth: 0,
  minHeight: "56px",
  padding: "10px 10px",
  color: TEXT,
  borderRadius: "12px",
  textAlign: "left",
  justifyContent: "flex-start",
  background: "transparent",
  border: "none",
  margin: 0,
};
const ellipsis: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };
const label: CSSProperties = { fontSize: "13px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", color: SUB, margin: "14px 10px 6px", ...ellipsis };
const ico = (color = ICON, size = "18px"): CSSProperties => ({ color, fontSize: size, flexShrink: 0 });
const squircle = (size: number): CSSProperties => ({ width: size, height: size, borderRadius: size * 0.32, flexShrink: 0, objectFit: "cover" });

const Avatar = ({ src, name, size = 28 }: { src: string | null; name: string; size?: number }) =>
  src ? (
    <img src={src} style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, objectFit: "cover" }} />
  ) : (
    <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, background: ACCENT, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.42, fontWeight: 700 }}>
      {name.slice(0, 1).toUpperCase()}
    </div>
  );

const AvatarStack = ({ users }: { users: Member[] }) => (
  <div style={{ display: "flex", alignItems: "center", marginLeft: "auto", flexShrink: 0 }}>
    {users.slice(0, 4).map((u, i) => (
      <div key={u.id} style={{ marginLeft: i ? "-8px" : 0, border: "2px solid #1a1d24", borderRadius: "50%" }}>
        <Avatar src={u.avatar} name={u.name} size={22} />
      </div>
    ))}
    {users.length > 4 && <span style={{ fontSize: "13px", color: SUB, marginLeft: "4px" }}>+{users.length - 4}</span>}
  </div>
);

const Row = ({ icon, title, subtitle, trailing, onClick, active, preferred }: { icon: ReactNode; title: string; subtitle?: ReactNode; trailing?: ReactNode; onClick: () => void; active?: boolean; preferred?: boolean }) => (
  <DialogButton className={preferred ? "dc-row dc-pref" : "dc-row"} style={row} onClick={onClick} preferredFocus={preferred}>
    {icon}
    <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
      <span className="dc-marq" style={{ ...ellipsis, fontSize: "17px", fontWeight: 500, lineHeight: 1.25 }}><span className="dc-mi">{title}</span></span>
      {active && <span className="dc-live" style={{ alignSelf: "flex-start", marginTop: "3px", padding: "1px 7px", borderRadius: "6px", fontSize: "11px", fontWeight: 800, letterSpacing: "0.04em", background: "#23a55a", color: "#fff" }}>● CONNECTED</span>}
      {subtitle && <span className="dc-sub dc-marq" style={{ ...ellipsis, fontSize: "14px", color: SUB, lineHeight: 1.3 }}><span className="dc-mi">{subtitle}</span></span>}
    </div>
    {trailing}
  </DialogButton>
);

const cardStyle: CSSProperties = { background: "#202227", borderRadius: "18px", padding: "14px 6px 8px", color: TEXT, boxShadow: "0 8px 24px rgba(0,0,0,0.45)", marginBottom: "10px" };

const Card = ({ title, icon, children }: { title?: ReactNode; icon?: ReactNode; children: ReactNode }) => (
  <div style={cardStyle}>
    {title && (
      <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "0 10px 8px" }}>
        {icon}
        <span style={{ ...ellipsis, fontSize: "18px", fontWeight: 600 }}>{title}</span>
      </div>
    )}
    {children}
  </div>
);

const Divider = () => <div style={{ height: "1px", background: "rgba(255,255,255,0.1)", margin: "2px 10px" }} />;

const DiscordBadge = () => (
  <div style={{ width: "34px", height: "34px", borderRadius: "9px", background: "#fff", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "20px", flexShrink: 0 }}>
    <FaDiscord />
  </div>
);

const Toggle = ({ on }: { on: boolean }) => (
  <div style={{ width: "44px", height: "24px", borderRadius: "12px", background: on ? "#23a55a" : "rgba(255,255,255,0.3)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.25)", position: "relative", flexShrink: 0, transition: "background 120ms" }}>
    <div style={{ position: "absolute", top: "3px", left: on ? "23px" : "3px", width: "18px", height: "18px", borderRadius: "50%", background: "#fff", transition: "left 120ms" }} />
  </div>
);

const PTT_BUTTON = 33;
let pttUnregister: (() => void) | null = null;

type VoiceMember = { id: string; me: boolean; name: string; username: string; avatar: string | null; muted: boolean; deafened: boolean; speaking: boolean; game: string | null; live?: boolean; volume?: number; localMuted?: boolean };
type WatchedStream = { id: string; name: string; volume: number; muted: boolean };
type IncomingCall = { id: string; name: string; avatar: string | null };
type Voice = {
  connected: boolean; channel?: string; guild?: string; guild_icon?: string | null; members?: VoiceMember[];
  watching?: string[]; streams?: WatchedStream[]; selfLive?: boolean; canGoLive?: boolean; incoming?: IncomingCall[];
};
type Ok = { ok?: boolean; error?: string };

const IconButton = ({ onClick, children, active }: { onClick: () => void; children: ReactNode; active?: boolean }) => (
  <DialogButton
    className={active ? "dc-icon dc-on" : "dc-icon"}
    onClick={onClick}
    style={{ minWidth: 0, width: "52px", height: "48px", padding: 0, borderRadius: "12px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "22px", background: active ? "rgba(237,66,69,0.2)" : "rgba(255,255,255,0.08)", color: active ? "#ff6b6e" : "#fff" }}
  >
    {children}
  </DialogButton>
);

const SmallPill = ({ onClick, children, bg, grow }: { onClick: () => void; children: ReactNode; bg?: string; grow?: boolean }) => (
  <DialogButton
    className="dc-pill"
    onClick={onClick}
    style={{ minWidth: 0, width: grow ? "auto" : undefined, flex: grow ? 1 : undefined, height: "40px", padding: "0 12px", borderRadius: "20px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", fontSize: "15px", fontWeight: 700, background: bg ?? "rgba(255,255,255,0.12)", color: "#fff", border: "none" }}
  >
    {children}
  </DialogButton>
);

const clampVol = (v: number) => Math.max(0, Math.min(200, Math.round(v / 10) * 10));

// Volume -/+ (0-200 %, steps of 10) and a local mute toggle. Used for watched streams and call members.
const VolumeControls = ({ volume, muted, onVolume, onMute, lead }: { volume: number; muted: boolean; onVolume: (v: number) => void; onMute: () => void; lead?: ReactNode }) => (
  <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: "8px", padding: "6px 4px" }}>
    {lead}
    <SmallPill onClick={() => onVolume(clampVol(volume - 10))}><FaMinus /></SmallPill>
    <span style={{ minWidth: "52px", textAlign: "center", fontSize: "15px", fontWeight: 700, color: muted ? "#ff6b6e" : TEXT }}>{muted ? "Muted" : `${Math.round(volume)}%`}</span>
    <SmallPill onClick={() => onVolume(clampVol(volume + 10))}><FaPlus /></SmallPill>
    <SmallPill onClick={onMute} bg={muted ? RED : undefined}>{muted ? <FaVolumeMute /> : <FaVolumeUp />}</SmallPill>
  </Focusable>
);

const IncomingCalls = ({ calls }: { calls: IncomingCall[] }) => (
  <>
    {calls.map((c) => (
      <div key={c.id} style={{ ...cardStyle, padding: "12px 12px 10px", boxShadow: "0 0 0 2px #23a55a, 0 8px 24px rgba(0,0,0,0.45)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
          <Avatar src={c.avatar} name={c.name} size={36} />
          <div style={{ minWidth: 0 }}>
            <div style={{ ...ellipsis, fontSize: "17px", fontWeight: 700 }}>{c.name}</div>
            <div style={{ fontSize: "13px", color: SUB }}>Incoming call…</div>
          </div>
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: "10px" }}>
          <SmallPill grow bg="#23a55a" onClick={() => call("lite_answer", c.id, true)}><FaPhone /> Accept</SmallPill>
          <SmallPill grow bg={RED} onClick={() => call("lite_answer", c.id, false)}><FaPhoneSlash /> Decline</SmallPill>
        </Focusable>
      </div>
    ))}
  </>
);

const goLive = async (start: boolean) => {
  if (start) toaster.toast({ title: "Discord", body: "Starting your stream…" });
  const r = await call<[boolean], Ok>("lite_golive", start).catch((e) => ({ ok: false, error: String(e) }) as Ok);
  if (r && r.ok === false) toaster.toast({ title: "Go Live failed", body: r.error || "Unknown error" });
};

const VoiceCard = ({ voice, me, onMore, compact }: { voice: Voice; me: any; onMore: () => void; compact?: boolean }) => {
  const [openMember, setOpenMember] = useState<string | null>(null);
  if (!voice.connected) return null;
  const members = voice.members || [];
  const self = members.find((m) => m.me);
  const muted = self ? self.muted : !!me?.is_muted;
  const deafened = self ? self.deafened : !!me?.is_deafened;
  return (
    <div style={{ background: "#202227", color: TEXT, borderRadius: "18px", padding: "16px 12px 8px", boxShadow: "0 8px 24px rgba(0,0,0,0.45)", marginBottom: "8px" }}>
      {!compact && (
        <>
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <div style={{ width: "34px", height: "34px", borderRadius: "9px", background: "#fff", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "20px" }}>
          <FaDiscord />
        </div>
        <span style={{ ...ellipsis, fontSize: "18px", fontWeight: 600 }}>Discord Voice Chat</span>
      </div>

      <div style={{ ...label, margin: "14px 0 8px" }}>Joined</div>
        </>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: "10px", paddingBottom: "10px", borderBottom: "1px solid rgba(255,255,255,0.15)" }}>
        {voice.guild_icon ? <img src={voice.guild_icon} style={squircle(34)} /> : <div style={{ ...squircle(34), background: ACCENT, display: "flex", alignItems: "center", justifyContent: "center" }}><FaDiscord /></div>}
        <div style={{ minWidth: 0 }}>
          <div style={{ ...ellipsis, fontSize: "18px", fontWeight: 600 }}>{voice.channel}</div>
          <div style={{ ...ellipsis, fontSize: "14px", color: SUB }}>{voice.guild}</div>
        </div>
      </div>

      <Focusable style={{ display: "flex", justifyContent: "center", gap: "12px", margin: "14px 0 10px" }} flow-children="horizontal">
        <IconButton active={muted} onClick={() => call("toggle_mute")}>{muted ? <FaMicrophoneAltSlash /> : <FaMicrophoneAlt />}</IconButton>
        <IconButton active={deafened} onClick={() => call("toggle_deafen")}><FaHeadphones /></IconButton>
        {voice.canGoLive !== false && <IconButton active={!!voice.selfLive} onClick={() => goLive(!voice.selfLive)}><FaDesktop /></IconButton>}
        <IconButton onClick={onMore}><FaEllipsisH /></IconButton>
      </Focusable>

      <div style={{ display: "flex", justifyContent: "center" }}>
        <DialogButton
          className="dc-pill"
          onClick={() => call("lite_join", "")}
          style={{ width: "86%", minWidth: 0, height: "50px", borderRadius: "25px", background: RED, color: "#fff", fontSize: "18px", fontWeight: 700, border: "none" }}
        >
          Leave
        </DialogButton>
      </div>

      {!compact && <div style={{ ...label, margin: "12px 0 2px" }}>Members: {members.length}</div>}
      {voice.selfLive && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: "10px" }}>
          <SmallPill bg={RED} onClick={() => goLive(false)}><FaDesktop /> Stop streaming</SmallPill>
        </div>
      )}
      {!compact && (voice.watching?.length ?? 0) > 0 && (
        <div style={{ marginTop: "10px", padding: "8px 6px", borderRadius: "12px", background: "rgba(255,255,255,0.06)" }}>
          {(voice.streams ?? []).map((st) => (
            <div key={st.id}>
              <div style={{ ...ellipsis, fontSize: "14px", color: SUB, padding: "0 4px" }}><FaPlay style={{ marginRight: "6px", fontSize: "11px" }} />Watching {st.name} · stream volume</div>
              <VolumeControls volume={st.volume} muted={st.muted}
                onVolume={(v) => call("lite_volume", st.id, v, "stream")}
                onMute={() => call("lite_localmute", st.id, "stream")} />
            </div>
          ))}
          <DialogButton className="dc-pill" style={{ marginTop: "4px", width: "100%", minWidth: 0, background: "rgba(255,255,255,0.12)", color: "#fff", fontWeight: 700 }}
            onClick={() => call("lite_unwatch")}>Stop watching</DialogButton>
        </div>
      )}
      {!compact && members.map((m, i) => (
        <div key={m.id} style={{ borderTop: i ? "1px solid rgba(255,255,255,0.1)" : "none" }}>
        <Focusable className={!m.me ? "dc-row" : undefined} noFocusRing
          onActivate={!m.me ? () => setOpenMember(openMember === m.id ? null : m.id) : undefined}
          style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 4px", borderRadius: "8px" }}>
          <div style={{ borderRadius: "50%", padding: "2px", boxShadow: m.speaking ? "0 0 0 2px #4c8dff, 0 0 10px rgba(76,141,255,0.7)" : "none", transition: "box-shadow 120ms" }}>
            <Avatar src={m.avatar} name={m.name} size={32} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ ...ellipsis, fontSize: "17px", fontWeight: 500 }}>{m.name}</div>
            {m.game && <div style={{ ...ellipsis, fontSize: "13px", color: SUB }}><FaGamepad style={{ marginRight: "6px" }} />{m.game}</div>}
          </div>
          {m.live && <span className="dc-live" style={{ background: "#da373c", color: "#fff", fontSize: "11px", fontWeight: 800, borderRadius: "4px", padding: "2px 6px", flexShrink: 0 }}>{m.me ? "LIVE" : "▶ WATCH"}</span>}
          {!m.me && m.localMuted && <FaVolumeMute style={{ color: "#ff6b6e", flexShrink: 0 }} />}
          {m.deafened ? <FaHeadphones style={{ color: "#ff6b6e", flexShrink: 0 }} /> : m.muted ? <FaMicrophoneAltSlash style={{ color: "#ff6b6e", flexShrink: 0 }} /> : null}
        </Focusable>
        {!m.me && openMember === m.id && (
          <VolumeControls volume={m.volume ?? 100} muted={!!m.localMuted}
            onVolume={(v) => call("lite_volume", m.id, v, "default")}
            onMute={() => call("lite_localmute", m.id, "default")}
            lead={m.live ? <SmallPill bg={RED} onClick={async () => { await call("lite_watch", m.id); Router.Navigate("/discord"); setTimeout(() => (window as any).DFL?.Router?.WindowStore?.GamepadUIMainWindowInstance?.MenuStore?.CloseSideMenus?.(), 150); }}><FaPlay /> Watch</SmallPill> : undefined} />
        )}
        </div>
      ))}
    </div>
  );
};

const FOCUS_CSS = `
.dc-row { transition: background 90ms, box-shadow 90ms; }
.dc-row.gpfocus, .dc-row:focus { background: ${FOCUS} !important; color: #fff !important; box-shadow: 0 0 0 3px #9ecbff, 0 0 18px rgba(31,111,235,0.75) !important; }
.dc-row.gpfocus span, .dc-row.gpfocus svg, .dc-row:focus span, .dc-row:focus svg { color: #fff !important; opacity: 1 !important; }
.dc-row.gpfocus .dc-sub, .dc-row:focus .dc-sub { color: #e6efff !important; }
.dc-row.gpfocus .dc-live, .dc-row:focus .dc-live { background: #fff !important; color: #15803d !important; }
.dc-icon.gpfocus, .dc-icon:focus { background: ${FOCUS} !important; color: #fff !important; box-shadow: 0 0 0 3px #9ecbff, 0 0 16px rgba(31,111,235,0.75) !important; }
.dc-icon.dc-on.gpfocus, .dc-icon.dc-on:focus { background: ${RED} !important; box-shadow: 0 0 0 3px #fff, 0 0 16px rgba(218,55,60,0.75) !important; }
.dc-pill.gpfocus, .dc-pill:focus { box-shadow: 0 0 0 3px #fff, 0 0 18px rgba(255,255,255,0.45) !important; filter: brightness(1.12); }
.dc-send.gpfocus, .dc-send:focus { box-shadow: 0 0 0 3px #fff !important; }
.dc-mi { display: inline-block; }
.dc-marq.dc-run { text-overflow: clip !important; }
.dc-marq.dc-run .dc-mi { animation: dc-marquee var(--dc-dur, 6s) ease-in-out 0.8s infinite alternate; }
@keyframes dc-marquee { 0%, 15% { transform: translateX(0); } 85%, 100% { transform: translateX(var(--dc-shift, 0px)); } }
`;

export const DiscordPanel = ({ onExit, autoFocus }: { onExit?: () => void; autoFocus?: boolean } = {}) => {
  const state = useDeckcordState();
  const [view, setView] = useState<View>({ level: "servers" });
  // In a call, the panel shows just the call; "Change channel" opens the server/channel lists.
  const [browsing, setBrowsing] = useState(false);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<Channels | null>(null);
  const [friends, setFriends] = useState<Friends | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const [voice, setVoice] = useState<Voice>({ connected: false });
  const rootRef = useRef<HTMLDivElement>(null);
  // Focus a row, then scroll so the top of the panel (voice controls) stays visible when it fits on screen.
  const focusKeepTop = (el: HTMLElement | null) => {
    if (!el) return;
    el.focus();
    setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const fitsBelowTop = el.getBoundingClientRect().bottom - root.getBoundingClientRect().top < window.innerHeight - 80;
      if (fitsBelowTop) root.scrollIntoView({ block: "start" });
    }, 80);
  };
  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => focusKeepTop(rootRef.current?.querySelector(".dc-row, .dc-icon, .dc-pill") as HTMLElement | null), 60);
    return () => clearTimeout(t);
  }, [autoFocus, view.level, browsing, voice.connected]);
  // Quick Access mode: after drilling in/out, land on the first server / first channel instead of the back row.
  const prevLevel = useRef(view.level);
  useEffect(() => {
    if (autoFocus || prevLevel.current === view.level) return;
    if ((view.level === "channels" || view.level === "text") && !channels) return;
    if (view.level === "friends" && !friends) return;
    prevLevel.current = view.level;
    const t = setTimeout(() => focusKeepTop(rootRef.current?.querySelector(".dc-pref") as HTMLElement | null), 60);
    return () => clearTimeout(t);
  }, [autoFocus, view.level, !!channels, !!friends]);
  const [ptt, setPtt] = useState(!!pttUnregister);
  const togglePtt = () => {
    const next = !ptt;
    setPtt(next);
    call("enable_ptt", next);
    if (next) {
      pttUnregister = SteamClient.Input.RegisterForControllerInputMessages((events: any) => {
        for (const ev of events) if (ev.nA == PTT_BUTTON) call("set_ptt", ev.bS);
      }).unregister;
      toaster.toast({ title: "Push to talk", body: "Hold R5 to talk" });
    } else {
      pttUnregister?.();
      pttUnregister = null;
    }
  };

  useEffect(() => {
    let alive = true;
    const tick = () => call<[], Voice>("lite_voice").then((v) => alive && v && setVoice(v)).catch(() => {});
    tick();
    const t = setInterval(tick, 400);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    call<[], Guild[]>("lite_guilds").then((g) => Array.isArray(g) && setGuilds(g));
  }, [state?.logged_in]);

  const guildId = "guild" in view ? view.guild.id : null;
  useEffect(() => {
    if (!guildId) return;
    setChannels(null);
    const load = () => call<[string], Channels>("lite_channels", guildId).then((c) => c?.text && setChannels(c));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [guildId]);

  useEffect(() => {
    if (view.level !== "friends") return;
    const load = () => call<[], Friends>("lite_friends").then((f) => f && Array.isArray(f.friends) && setFriends(f)).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [view.level]);

  // Incoming DM/group call: toast once per call when it starts ringing (the panel also shows Accept/Decline).
  const rung = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = new Set((voice.incoming ?? []).map((c) => c.id));
    for (const c of voice.incoming ?? []) if (!rung.current.has(c.id)) toaster.toast({ title: "Incoming Discord call", body: `${c.name} is calling` });
    rung.current = ids;
  }, [(voice.incoming ?? []).map((c) => c.id).join()]);

  const openDM = async (f: Friend) => {
    const r = await call<[string], { id?: string }>("lite_dm", f.id).catch(() => null);
    if (r?.id) setView({ level: "chat", guild: DM_GUILD, channel: { id: r.id, name: f.name, recipient: f.id, dm: true } });
    else toaster.toast({ title: "Discord", body: `Couldn't open a DM with ${f.name}` });
  };
  const callDM = async (c: TextChannel) => {
    await call("lite_call", c.id);
    setBrowsing(false);
    setView({ level: "servers" });
    toaster.toast({ title: "Discord", body: `Calling ${c.name}…` });
  };
  const sendQuick = async (text: string) => {
    if (view.level !== "chat") return;
    await call("lite_send", view.channel.id, text);
    toaster.toast({ title: `Sent to ${view.channel.dm ? "@" : "#"}${view.channel.name}`, body: text });
    const m = await call<[string], Message[]>("lite_messages", view.channel.id);
    if (Array.isArray(m)) setMessages(m.slice(-15));
  };

  const chatId = view.level === "chat" ? view.channel.id : null;
  useEffect(() => {
    if (!chatId) return;
    setMessages([]);
    const load = () => call<[string], Message[]>("lite_messages", chatId).then((m) => Array.isArray(m) && setMessages(m.slice(-15)));
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [chatId]);

  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [messages.length]);

  const up = () => {
    if (view.level === "chat") setView(view.guild.id === DM_GUILD.id ? { level: "friends" } : { level: "text", guild: view.guild });
    else if (view.level === "friends") setView({ level: "servers" });
    else if (view.level === "text") setView({ level: "channels", guild: view.guild });
    else if (view.level === "channels") setView({ level: "servers" });
    else if (view.level === "settings") setView(view.back);
  };
  const [settings, setSettings] = useState<Settings | null>(null);
  const openSettings = () => {
    if (view.level === "settings") return;
    setView({ level: "settings", back: view });
  };
  useEffect(() => {
    if (view.level !== "settings") return;
    const load = () => call<[], Settings>("lite_settings").then((x) => x && typeof x.noise === "boolean" && setSettings(x));
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [view.level]);
  // Mic test: live level from the default mic (same device Discord gets), plus whether Discord itself
  // currently sees you speaking.
  const [micTest, setMicTest] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  useEffect(() => {
    if (!micTest || view.level !== "settings") return;
    let stream: MediaStream | null = null, ctx: AudioContext | null = null, timer: any = null, stopped = false;
    navigator.mediaDevices.getUserMedia({ audio: true }).then((st) => {
      if (stopped) { st.getTracks().forEach((t) => t.stop()); return; }
      stream = st; ctx = new AudioContext();
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      ctx.createMediaStreamSource(st).connect(an);
      const buf = new Float32Array(an.fftSize);
      timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let pk = 0; for (const v of buf) pk = Math.max(pk, Math.abs(v));
        setMicLevel(Math.min(1, pk * 2.5));
      }, 80);
    }).catch(() => setMicLevel(-1));
    return () => { stopped = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); ctx?.close(); setMicLevel(0); };
  }, [micTest, view.level]);
  const selfSpeaking = !!voice.members?.find((m) => m.me)?.speaking;
  const setSetting = async (name: keyof Settings, value: boolean) => {
    setSettings((x) => (x ? { ...x, [name]: value } : x));
    await call("lite_setting", name, value);
  };
  const sections: Section[] = channels?.sections ?? (channels ? [{ id: "all", name: "", text: channels.text, voice: channels.voice }] : []);
  const textCount = channels?.text.length ?? 0;
  const voiceSections = sections.filter((x) => x.voice.length);
  const textSections = sections.filter((x) => x.text.length);

  const inCall = voice.connected && !browsing && view.level !== "settings";
  const join = async (c: VoiceChannel, guild: Guild) => {
    await call("lite_join", c.id);
    setBrowsing(false);
    setView({ level: "servers" });
    toaster.toast({ title: "Discord", body: `Joined ${c.name} · ${guild.name}` });
  };

  const send = async () => {
    if (view.level !== "chat" || !draft.trim()) return;
    const content = draft;
    setDraft("");
    await call("lite_send", view.channel.id, content);
    const m = await call<[string], Message[]>("lite_messages", view.channel.id);
    if (Array.isArray(m)) setMessages(m.slice(-15));
  };

  
  // On every focus change: scroll long text in the focused row, and scroll the menu up as far as
  // possible (so the voice controls at the top stay visible) while keeping the focused item on screen.
  const onFocusIn = () => {
    setTimeout(() => {
      const root = rootRef.current;
      const el = document.activeElement as HTMLElement | null;
      if (!root || !el || !root.contains(el)) return;
      root.querySelectorAll(".dc-run").forEach((m) => m.classList.remove("dc-run"));
      el.querySelectorAll<HTMLElement>(".dc-marq").forEach((m) => {
        const d = m.scrollWidth - m.clientWidth;
        if (d > 2) {
          m.style.setProperty("--dc-shift", `-${d + 6}px`);
          m.style.setProperty("--dc-dur", `${Math.max(3, d / 30)}s`);
          m.classList.add("dc-run");
        }
      });
      let sp: HTMLElement | null = root.parentElement;
      while (sp && !/(auto|scroll)/.test(getComputedStyle(sp).overflowY)) sp = sp.parentElement;
      if (!sp) return;
      const spr = sp.getBoundingClientRect(), rr = root.getBoundingClientRect(), er = el.getBoundingClientRect();
      const up = Math.min(spr.top - rr.top, spr.bottom - er.bottom - 8);
      if (up > 0) sp.scrollTop -= up;
    }, 220);
  };

  return (
    <div ref={rootRef} onFocus={onFocusIn} style={{ zoom: 0.92 }}>
    <Focusable
      style={{ display: "flex", flexDirection: "column", padding: "4px 0 12px" }}
      flow-children="vertical"
      navEntryPreferPosition={NavEntryPositionPreferences.PREFERRED_CHILD}
      onCancelButton={view.level !== "servers" ? (e: any) => { up(); e?.stopPropagation?.(); } : voice.connected && browsing ? (e: any) => { setBrowsing(false); e?.stopPropagation?.(); } : onExit ? (e: any) => { onExit(); e?.stopPropagation?.(); } : undefined}
      onCancelActionDescription={view.level !== "servers" || (voice.connected && browsing) || onExit ? "Back" : undefined}
    >
      <style>{FOCUS_CSS}</style>
      <IncomingCalls calls={voice.incoming ?? []} />
      <VoiceCard voice={voice} me={state?.me} onMore={openSettings} compact={!inCall} />

      {inCall && (
        <Card>
          <Row icon={<FaVolumeUp style={ico(ICON, "18px")} />} title="Change channel" subtitle="Browse servers and channels" trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />} onClick={() => { setBrowsing(true); setView({ level: "servers" }); }} />
          {onExit && <><Divider /><Row icon={<FaChevronLeft style={ico()} />} title="Back to menu" onClick={onExit} /></>}
        </Card>
      )}

      {!inCall && view.level === "servers" && (
        <Card title="Discord" icon={<DiscordBadge />}>
          {voice.connected && browsing ? <Row icon={<FaChevronLeft style={ico()} />} title="Back to call" onClick={() => setBrowsing(false)} /> : onExit && <Row icon={<FaChevronLeft style={ico()} />} title="Back to menu" onClick={onExit} />}
          <Row icon={<FaUserFriends style={ico(ICON, "19px")} />} title="Friends" subtitle="Online friends and DMs" trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />} onClick={() => setView({ level: "friends" })} />
          <div style={label}>{voice.connected ? "Switch channel" : "Servers"}</div>
          {guilds.map((g, i) => (
            <div key={g.id}>
              {i > 0 && <Divider />}
              <Row
                icon={g.icon ? <img src={g.icon} style={squircle(38)} /> : <div style={{ ...squircle(38), background: ACCENT, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{g.name.slice(0, 2)}</div>}
                title={g.name}
                active={voice.connected && voice.guild === g.name}
                preferred={i === 0}
                trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />}
                onClick={() => setView({ level: "channels", guild: g })}
              />
            </div>
          ))}
        </Card>
      )}

      {!inCall && view.level === "friends" && (
        <Card>
          <Row icon={<FaChevronLeft style={ico()} />} title="Friends" subtitle="Back to servers" onClick={up} />
          {!friends && <div style={{ color: SUB, fontSize: "15px", padding: "12px" }}>Loading…</div>}
          {friends && (
            <>
              <div style={label}>Online · {friends.friends.length}</div>
              {friends.friends.length === 0 && <div style={{ color: SUB, fontSize: "15px", padding: "4px 12px 8px" }}>No friends online</div>}
              {friends.friends.map((f, i) => (
                <div key={f.id}>
                  {i > 0 && <Divider />}
                  <Row
                    icon={
                      <div style={{ position: "relative", flexShrink: 0 }}>
                        <Avatar src={f.avatar} name={f.name} size={34} />
                        <div style={{ position: "absolute", right: -2, bottom: -2, width: 12, height: 12, borderRadius: "50%", background: STATUS_COLOR[f.status] ?? "#80848e", border: "2px solid #202227" }} />
                      </div>
                    }
                    title={f.name}
                    subtitle={f.game ? <><FaGamepad style={{ marginRight: "6px" }} />{f.game}</> : f.status === "dnd" ? "Do not disturb" : f.status === "idle" ? "Idle" : "Online"}
                    preferred={i === 0}
                    trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />}
                    onClick={() => openDM(f)}
                  />
                </div>
              ))}
              <div style={label}>Direct messages</div>
              {friends.dms.map((d, i) => (
                <div key={d.id}>
                  {i > 0 && <Divider />}
                  <Row
                    icon={d.avatar ? <Avatar src={d.avatar} name={d.name} size={34} /> : d.group ? <FaUserFriends style={ico(ICON, "20px")} /> : <FaAt style={ico(ICON, "18px")} />}
                    title={d.name}
                    subtitle={d.group ? "Group DM" : undefined}
                    preferred={friends.friends.length === 0 && i === 0}
                    trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />}
                    onClick={() => setView({ level: "chat", guild: DM_GUILD, channel: { id: d.id, name: d.name, recipient: d.recipient, dm: true } })}
                  />
                </div>
              ))}
            </>
          )}
        </Card>
      )}

      {!inCall && view.level === "channels" && (
        <Card>
          <Row
            icon={<FaChevronLeft style={ico()} />}
            title={view.guild.name}
            subtitle="Back to servers"
            onClick={up}
          />
          {!channels && <div style={{ color: SUB, fontSize: "15px", padding: "12px" }}>Loading…</div>}
          {channels && voiceSections.length === 0 && <div style={{ color: SUB, fontSize: "15px", padding: "12px" }}>No voice channels</div>}
          {voiceSections.map((sec, si) => (
            <div key={sec.id}>
              <div style={label}>{sec.name || "Voice"}{si === 0 ? " · press to join" : ""}</div>
              {sec.voice.map((c, i) => (
                <div key={c.id}>
                  {i > 0 && <Divider />}
                  <Row
                    icon={<FaVolumeUp style={ico(ICON, "19px")} />}
                    title={c.name}
                    subtitle={c.users.length ? c.users.map((u) => u.name).join(", ") : "Empty"}
                    active={voice.connected && voice.channel === c.name && voice.guild === view.guild.name}
                    preferred={si === 0 && i === 0}
                    trailing={<AvatarStack users={c.users} />}
                    onClick={() => join(c, view.guild)}
                  />
                </div>
              ))}
            </div>
          ))}
          {textCount > 0 && (
            <>
              <div style={label}>Text</div>
              <Row
                icon={<FaHashtag style={ico(MUTED_ICON)} />}
                title="Text channels"
                subtitle={`${textCount} channel${textCount === 1 ? "" : "s"}`}
                preferred={voiceSections.length === 0}
                trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />}
                onClick={() => setView({ level: "text", guild: view.guild })}
              />
            </>
          )}
        </Card>
      )}

      {!inCall && view.level === "text" && (
        <Card>
          <Row icon={<FaChevronLeft style={ico()} />} title={view.guild.name} subtitle="Back to voice channels" onClick={up} />
          {!channels && <div style={{ color: SUB, fontSize: "15px", padding: "12px" }}>Loading…</div>}
          {textSections.map((sec, si) => (
            <div key={sec.id}>
              <div style={label}>{sec.name || "Text channels"}</div>
              {sec.text.map((c, i) => (
                <div key={c.id}>
                  {i > 0 && <Divider />}
                  <Row
                    icon={<FaHashtag style={ico(MUTED_ICON)} />}
                    preferred={si === 0 && i === 0}
                    title={c.name}
                    trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />}
                    onClick={() => setView({ level: "chat", guild: view.guild, channel: c })}
                  />
                </div>
              ))}
            </div>
          ))}
        </Card>
      )}

      {view.level === "settings" && (
        <Card title="Voice settings" icon={<DiscordBadge />}>
          <Row icon={<FaChevronLeft style={ico()} />} title="Back" onClick={up} />
          <Divider />
          <Row icon={<FaMicrophoneAlt style={ico()} />} title="Test mic" subtitle={micTest ? "Talk — the bar should move" : "Check your mic level"} trailing={<Toggle on={micTest} />} onClick={() => setMicTest(!micTest)} />
          {micTest && (
            <div style={{ padding: "4px 14px 10px" }}>
              <div style={{ height: "12px", borderRadius: "6px", background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.max(0, micLevel) * 100}%`, background: micLevel > 0.08 ? "#23a55a" : "#80848e", transition: "width 80ms linear" }} />
              </div>
              <div style={{ fontSize: "13px", color: SUB, marginTop: "6px" }}>
                {micLevel < 0 ? "No microphone found" : !voice.connected ? "Join a voice channel to check Discord too" : selfSpeaking ? "✓ Discord hears you" : "Discord: not hearing you yet"}
              </div>
            </div>
          )}
          <Divider />
          <Row icon={<FaMicrophoneAlt style={ico()} />} title="Push to talk" subtitle="Hold R5 to talk" trailing={<Toggle on={ptt} />} onClick={togglePtt} preferred />
          <Divider />
          <Row icon={<FaVolumeUp style={ico(ICON, "18px")} />} title="Always send mic" subtitle="Off: only when you speak" trailing={<Toggle on={!!settings?.alwaysOn} />} onClick={() => settings && setSetting("alwaysOn", !settings.alwaysOn)} />
          <Divider />
          <Row icon={<FaHeadphones style={ico(ICON, "18px")} />} title="Noise suppression" subtitle="Krisp background noise filter" trailing={<Toggle on={!!settings?.noise} />} onClick={() => settings && setSetting("noise", !settings.noise)} />
          <Divider />
          <Row icon={<FaHeadphones style={ico(ICON, "18px")} />} title="Echo cancellation" trailing={<Toggle on={!!settings?.echo} />} onClick={() => settings && setSetting("echo", !settings.echo)} />
          <Divider />
          <Row icon={<FaExternalLinkAlt style={ico(ICON, "16px")} />} title="Open full Discord" subtitle="Images, reactions, all settings" onClick={() => Router.Navigate("/discord")} />
        </Card>
      )}

      {!inCall && view.level === "chat" && (
        <Card>
          <Row icon={<FaChevronLeft style={ico()} />} title={view.channel.dm ? `@${view.channel.name}` : `#${view.channel.name}`} subtitle={view.channel.dm ? "Back to friends" : view.guild.name} onClick={up} />
          {view.channel.dm && (
            <div style={{ display: "flex", justifyContent: "center", padding: "4px 0 6px" }}>
              <SmallPill bg="#23a55a" onClick={() => callDM(view.channel)}><FaPhone /> Call</SmallPill>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "10px 12px", maxHeight: "50vh", overflowY: "auto" }}>
            {messages.length === 0 && <div style={{ color: SUB, fontSize: "15px" }}>Loading…</div>}
            {messages.map((m) => (
              <div key={m.id} style={{ fontSize: "15px", lineHeight: 1.4, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "baseline", minWidth: 0 }}>
                  <span style={{ ...ellipsis, fontWeight: 700, color: "#fff" }}>{m.author}</span>
                  <span style={{ color: "#a3a9b3", fontSize: "12px", marginLeft: "8px", flexShrink: 0 }}>{m.time}</span>
                </div>
                <div style={{ wordBreak: "break-word", whiteSpace: "pre-wrap", color: "#dbdee1" }}>{m.content}</div>
              </div>
            ))}
            <div ref={end} />
          </div>
          <div style={{ ...label, margin: "4px 10px 2px" }}>Quick replies</div>
          {[0, 2, 4].map((start) => (
            <Focusable key={start} flow-children="horizontal" style={{ display: "flex", gap: "8px", padding: "4px 8px" }}>
              {QUICK_REPLIES.slice(start, start + 2).map((q) => (
                <SmallPill key={q} grow onClick={() => sendQuick(q)}>{q}</SmallPill>
              ))}
            </Focusable>
          ))}
          <div style={{ padding: "0 8px" }}>
            <TextField value={draft} onChange={(e: any) => setDraft(e.target.value)} label={`Message ${view.channel.dm ? "@" : "#"}${view.channel.name}`} />
          </div>
          <div style={{ display: "flex", justifyContent: "center", padding: "10px 0 4px" }}>
            <DialogButton className="dc-pill" style={{ width: "86%", minWidth: 0, height: "48px", borderRadius: "24px", background: FOCUS, color: "#fff", fontSize: "17px", fontWeight: 700, border: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }} onClick={send}>
              <FaPaperPlane /> Send
            </DialogButton>
          </div>
        </Card>
      )}

      {view.level !== "settings" && (
        <Card>
          <Row icon={<FaEllipsisH style={ico()} />} title="Voice settings" subtitle="Push to talk, mic, noise" trailing={<FaChevronRight style={ico(MUTED_ICON, "15px")} />} onClick={openSettings} />
        </Card>
      )}
    </Focusable>
    </div>
  );
};
