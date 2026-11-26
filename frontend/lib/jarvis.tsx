"use client";

/**
 * The assistant as a presence, not a panel. One engine for the whole app:
 *  - wake word: the browser's speech recogniser listens for the assistant's name
 *    (only when switched on, and only while the tab is visible);
 *  - the command after the name is recorded from the microphone and sent as
 *    audio, so Tamil and mixed speech work; silence ends it;
 *  - the turn streams back step by step (/api/ai/chat/stream); each step names
 *    the screen it concerns and the app moves there, so the work is visible;
 *  - the reply is spoken; changes wait as cards for the person's Confirm.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, type AiCard, type AiPlanStep } from "@/lib/api";
import type { OrbPhase } from "@/components/Orb";

export type TimelineItem =
  | { kind: "you"; text: string; voice?: boolean }
  | { kind: "step"; text: string; view?: string | null; problem?: boolean }
  | { kind: "reply"; text: string; choices: string[] }
  | { kind: "error"; text: string };

type Jarvis = {
  name: string;
  available: boolean;
  loaded: boolean;
  phase: OrbPhase;
  caption: string;
  items: TimelineItem[];
  plan: AiPlanStep[] | null;
  cards: AiCard[];
  wake: boolean;
  wakeSupported: boolean;
  muted: boolean;
  follow: boolean;
  levels: () => Float32Array | null;
  ask: (text: string) => void;
  listen: () => void;
  stop: () => void;
  confirm: (card: AiCard) => void;
  cancel: (card: AiCard) => void;
  confirmAll: () => void;
  setWake: (on: boolean) => void;
  setMuted: (on: boolean) => void;
  setFollow: (on: boolean) => void;
  reset: () => void;
};

const Ctx = createContext<Jarvis | null>(null);
export const useJarvis = () => useContext(Ctx);

const BANDS = 32;
const SILENCE_MS = 1300;      // pause that ends a command
const NO_SPEECH_MS = 6000;    // give up if nothing is said after the name
const MAX_COMMAND_MS = 30000;
const VIEW_GAP_MS = 1100;     // don't flick between screens faster than this

function splitChoices(text: string) {
  const lines = text.trimEnd().split("\n");
  const m = (lines[lines.length - 1] || "").match(/^\s*choices?\s*:\s*(.+)$/i);
  if (!m) return { text, choices: [] as string[] };
  return { text: lines.slice(0, -1).join("\n").trimEnd(), choices: m[1].split("|").map((c) => c.trim()).filter(Boolean).slice(0, 6) };
}

// The reply opens with the request in quotes when it came by voice; show that as what was said.
function splitHeard(text: string): { heard: string | null; rest: string } {
  const m = text.match(/^\s*[“"]([^”"\n]{2,160})[”"]\s*\n+/);
  return m ? { heard: m[1], rest: text.slice(m[0].length) } : { heard: null, rest: text };
}

function speakable(text: string) {
  return text.replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/gm, "").replace(/₹/g, "rupees ").slice(0, 600);
}

function nameHeard(transcript: string, name: string) {
  const words = transcript.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  const target = name.toLowerCase();
  return words.some((w) => w === target || (target.length > 3 && editDistance(w, target) <= 1));
}

function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function encodeWav(samples: Float32Array, rate: number) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function downsample(input: Float32Array, from: number, to: number) {
  if (from === to) return input;
  const ratio = from / to, out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const s = Math.floor(i * ratio), e = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = s; j < e; j++) sum += input[j];
    out[i] = sum / Math.max(1, e - s);
  }
  return out;
}

export function JarvisProvider({ children, me }: { children: React.ReactNode; me: any }) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<{ available: boolean; name: string; private: boolean } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [phase, setPhase] = useState<OrbPhase>("idle");
  const [caption, setCaption] = useState("");
  const [items, setItems] = useState<TimelineItem[]>([]);
  const [plan, setPlan] = useState<AiPlanStep[] | null>(null);
  const [cards, setCards] = useState<AiCard[]>([]);
  const [wake, setWakeState] = useState(false);
  const [muted, setMutedState] = useState(false);
  const [follow, setFollowState] = useState(true);

  const name = status?.name || "Nova";
  const conversation = useRef<string | null>(null);
  const events = useRef<string[]>([]);
  const busy = useRef(false);
  const phaseRef = useRef<OrbPhase>("idle");
  phaseRef.current = phase;

  // ---- audio plumbing (one mic stream, created on first use) ----
  const audio = useRef<{ ctx: AudioContext; stream: MediaStream; analyser: AnalyserNode; source: MediaStreamAudioSourceNode } | null>(null);
  const freq = useRef(new Uint8Array(BANDS * 2));
  const bands = useRef(new Float32Array(BANDS));
  const speakEnv = useRef({ level: 0, target: 0 });

  const ensureAudio = useCallback(async () => {
    if (audio.current) {
      if (audio.current.ctx.state === "suspended") await audio.current.ctx.resume();
      return audio.current;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = new AC();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = BANDS * 4;
    analyser.smoothingTimeConstant = 0.7;
    source.connect(analyser);
    audio.current = { ctx, stream, analyser, source };
    return audio.current;
  }, []);

  const levels = useCallback(() => {
    const ph = phaseRef.current;
    if (ph === "listening" && audio.current) {
      audio.current.analyser.getByteFrequencyData(freq.current);
      for (let i = 0; i < BANDS; i++) bands.current[i] = Math.pow(freq.current[i + 1] / 255, 1.4);
      return bands.current;
    }
    if (ph === "speaking") {
      const env = speakEnv.current;
      env.level += (env.target - env.level) * 0.25;
      env.target *= 0.92;
      const t = performance.now() / 1000;
      for (let i = 0; i < BANDS; i++) bands.current[i] = env.level * (0.55 + 0.45 * Math.abs(Math.sin(i * 0.7 + t * 9)));
      return bands.current;
    }
    return null;
  }, []);

  const chime = useCallback((up = true) => {
    try {
      const ctx = audio.current?.ctx;
      if (!ctx) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(up ? 660 : 880, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(up ? 990 : 520, ctx.currentTime + 0.18);
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.27);
    } catch {}
  }, []);

  // ---- speaking ----
  const voice = useRef<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const pick = () => {
      const vs = window.speechSynthesis.getVoices();
      voice.current = vs.find((v) => /en-GB/i.test(v.lang) && /male|ryan|george|daniel/i.test(v.name))
        || vs.find((v) => /en-GB/i.test(v.lang)) || vs.find((v) => /en-IN/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }, []);

  const speak = useCallback((text: string) => new Promise<void>((resolve) => {
    if (muted || !window.speechSynthesis || !text.trim()) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    if (voice.current) u.voice = voice.current;
    u.rate = 1.03;
    u.pitch = 0.95;
    u.onboundary = () => { speakEnv.current.target = 0.55 + Math.random() * 0.4; };
    u.onstart = () => { setPhase("speaking"); speakEnv.current.target = 0.6; };
    u.onend = u.onerror = () => { resolve(); };
    window.speechSynthesis.speak(u);
  }), [muted]);

  // ---- following screens ----
  const viewQueue = useRef<string[]>([]);
  const lastView = useRef({ at: 0, path: "" });
  const flushViews = useCallback(() => {
    const next = viewQueue.current.shift();
    if (!next) return;
    const wait = Math.max(0, lastView.current.at + VIEW_GAP_MS - Date.now());
    setTimeout(() => {
      if (next !== lastView.current.path) router.push(next);
      lastView.current = { at: Date.now(), path: next };
      flushViews();
    }, wait);
  }, [router]);
  const showView = useCallback((view?: string | null) => {
    if (!view || !follow) return;
    if (viewQueue.current[viewQueue.current.length - 1] === view || lastView.current.path === view) return;
    viewQueue.current.push(view);
    if (viewQueue.current.length === 1) flushViews();
  }, [follow, flushViews]);

  // ---- running a turn ----
  const run = useCallback(async (body: { text?: string; audio?: string }, shown: TimelineItem) => {
    if (busy.current) return;
    busy.current = true;
    setItems((cur) => [...cur.slice(-40), shown]);
    setPlan(null);
    setPhase("thinking");
    setCaption("");
    const sentEvents = events.current;
    events.current = [];
    let reply = "";
    try {
      const token = localStorage.getItem("dental_os_token");
      const res = await fetch("/api/ai/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text: body.text || "", audio: body.audio, audio_mime: body.audio ? "audio/wav" : undefined,
          page: window.location.pathname, conversation_id: conversation.current, events: sentEvents }),
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err.detail === "string" ? err.detail : "The assistant couldn't answer right now.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === "start") conversation.current = e.conversation_id;
          else if (e.type === "step") {
            setItems((cur) => [...cur, { kind: "step", text: e.label, view: e.view, problem: e.problem }]);
            showView(e.view);
          } else if (e.type === "plan") setPlan(e.plan);
          else if (e.type === "card") {
            setCards((cur) => [...cur, e.card]);
            showView(e.view);
          } else if (e.type === "reply") reply = e.text;
          else if (e.type === "error") throw new Error(e.message);
        }
      }
      const { heard, rest } = splitHeard(reply);
      if (heard) setItems((cur) => cur.map((it) => (it === shown ? { kind: "you", text: heard, voice: true } : it)));
      const { text, choices } = splitChoices(rest);
      setItems((cur) => [...cur, { kind: "reply", text, choices }]);
      setCaption(text);
      window.dispatchEvent(new CustomEvent("dos:changed"));
      await speak(text);
      setPhase("idle");
    } catch (e: any) {
      events.current = [...sentEvents, ...events.current];
      setItems((cur) => [...cur, { kind: "error", text: e.message || "Something went wrong." }]);
      setPhase("error");
      setTimeout(() => setPhase((p) => (p === "error" ? "idle" : p)), 2500);
    } finally {
      busy.current = false;
    }
  }, [showView, speak]);

  const ask = useCallback((text: string) => {
    if (!text.trim()) return;
    window.speechSynthesis?.cancel();
    run({ text }, { kind: "you", text: text.trim() });
  }, [run]);

  // ---- recording a spoken command ----
  const capture = useRef<{ stop: (send: boolean) => void } | null>(null);
  const listen = useCallback(async () => {
    if (busy.current || capture.current) return;
    window.speechSynthesis?.cancel();
    let a;
    try {
      a = await ensureAudio();
    } catch {
      setItems((cur) => [...cur, { kind: "error", text: "The microphone isn't available. Allow microphone access for this site." }]);
      return;
    }
    recognition.current?.abort?.();  // free the mic from the wake-word listener while recording
    chime(true);
    setPhase("listening");
    setCaption("Listening…");
    const node = a.ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let spoke = false, lastLoud = performance.now();
    const started = performance.now();
    let finished = false;
    const finish = (send: boolean) => {
      if (finished) return;
      finished = true;
      node.disconnect();
      a!.source.disconnect(node);
      capture.current = null;
      const total = chunks.reduce((n, c) => n + c.length, 0);
      if (!send || !spoke || total < a!.ctx.sampleRate * 0.5) {
        chime(false);
        setPhase("idle");
        setCaption("");
        return;
      }
      const merged = new Float32Array(total);
      let o = 0;
      for (const c of chunks) { merged.set(c, o); o += c.length; }
      const b64 = encodeWav(downsample(merged, a!.ctx.sampleRate, 16000), 16000);
      run({ audio: b64 }, { kind: "you", text: "Voice request", voice: true });
    };
    node.onaudioprocess = (e) => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0));
      chunks.push(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const now = performance.now();
      if (rms > 0.02) { spoke = true; lastLoud = now; }
      if (spoke && now - lastLoud > SILENCE_MS) finish(true);
      else if (!spoke && now - started > NO_SPEECH_MS) finish(false);
      else if (now - started > MAX_COMMAND_MS) finish(true);
    };
    a.source.connect(node);
    node.connect(a.ctx.destination);
    capture.current = { stop: finish };
  }, [ensureAudio, chime, run]);

  const stop = useCallback(() => {
    capture.current?.stop(true);
    window.speechSynthesis?.cancel();
  }, []);

  // ---- wake word ----
  const recognition = useRef<any>(null);
  const SR = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
  const wakeSupported = !!SR;

  useEffect(() => {
    if (!wake || !SR || !status?.available) return;
    let stopped = false;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-IN";
    rec.onresult = (e: any) => {
      if (busy.current || capture.current || phaseRef.current === "speaking") return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (nameHeard(e.results[i][0].transcript, name)) {
          listen();
          return;
        }
      }
    };
    rec.onend = () => {
      if (!stopped && !document.hidden) setTimeout(() => { try { rec.start(); } catch {} }, 400);
    };
    rec.onerror = (e: any) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { stopped = true; setWakeState(false); }
    };
    recognition.current = rec;
    try { rec.start(); } catch {}
    const onVis = () => { if (!document.hidden) { try { rec.start(); } catch {} } };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVis);
      try { rec.abort(); } catch {}
      recognition.current = null;
    };
  }, [wake, SR, status?.available, name, listen]);

  // ---- cards ----
  const updateCard = (id: string, patch: Partial<AiCard>) => setCards((cur) => cur.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const confirm = useCallback(async (card: AiCard) => {
    updateCard(card.id, { status: "working" });
    try {
      const res = await api.aiConfirm(card.id);
      for (const dep of res.also || []) {
        updateCard(dep.id, { status: dep.status as AiCard["status"], message: dep.message, link: dep.link });
        events.current.push(`Earlier card: ${dep.message}`);
      }
      updateCard(card.id, { status: res.status as AiCard["status"], message: res.message, link: res.link });
      events.current.push(`${card.title}: ${res.message}`);
      if (res.status === "done") {
        window.dispatchEvent(new CustomEvent("dos:changed"));
        if (res.link && follow) router.push(res.link);
      }
    } catch (e: any) {
      updateCard(card.id, { status: "failed", message: e.message });
    }
  }, [follow, router]);
  const cancel = useCallback((card: AiCard) => {
    updateCard(card.id, { status: "cancelled", message: "Cancelled. Nothing was changed." });
    events.current.push(`${card.title}: cancelled by the person`);
    api.aiCancel(card.id).catch(() => {});
  }, []);
  const confirmAll = useCallback(async () => {
    for (const c of cards.filter((x) => x.status === "pending")) await confirm(c);
  }, [cards, confirm]);

  // ---- settings and lifecycle ----
  useEffect(() => {
    if (me && me.role !== "patient") api.aiStatus().then((s: any) => setStatus(s)).catch(() => setStatus(null)).finally(() => setLoaded(true));
  }, [me]);
  useEffect(() => {
    try {
      setWakeState(localStorage.getItem("dos_wake") === "1");
      setMutedState(localStorage.getItem("dos_mute") === "1");
      setFollowState(localStorage.getItem("dos_follow") !== "0");
    } catch {}
  }, []);
  const setWake = useCallback(async (on: boolean) => {
    if (on) { try { await ensureAudio(); } catch { return; } }
    setWakeState(on);
    try { localStorage.setItem("dos_wake", on ? "1" : "0"); } catch {}
  }, [ensureAudio]);
  const setMuted = useCallback((on: boolean) => {
    setMutedState(on);
    if (on) window.speechSynthesis?.cancel();
    try { localStorage.setItem("dos_mute", on ? "1" : "0"); } catch {}
  }, []);
  const setFollow = useCallback((on: boolean) => {
    setFollowState(on);
    try { localStorage.setItem("dos_follow", on ? "1" : "0"); } catch {}
  }, []);
  const reset = useCallback(() => {
    conversation.current = null;
    events.current = [];
    setItems([]);
    setCards([]);
    setPlan(null);
    setCaption("");
    window.speechSynthesis?.cancel();
    setPhase("idle");
  }, []);

  // Ctrl+J: talk to the assistant from anywhere.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j" && status?.available) {
        e.preventDefault();
        listen();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listen, status?.available]);
  useEffect(() => { lastView.current.path = pathname; }, [pathname]);

  const value = useMemo<Jarvis>(() => ({
    name, available: !!status?.available, loaded, phase, caption, items, plan, cards, wake, wakeSupported, muted, follow,
    levels, ask, listen, stop, confirm, cancel, confirmAll, setWake, setMuted, setFollow, reset,
  }), [name, status?.available, loaded, phase, caption, items, plan, cards, wake, wakeSupported, muted, follow,
    levels, ask, listen, stop, confirm, cancel, confirmAll, setWake, setMuted, setFollow, reset]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
