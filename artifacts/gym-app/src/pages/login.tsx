import { useState, useEffect, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { Eye, EyeOff, Loader2 } from "lucide-react";

export default function Login() {
  const { login, user, loading } = useAuth();
  const [, setLocation] = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [memberCount, setMemberCount] = useState(0);
  const [staffCount, setStaffCount] = useState(0);

  /* Redirect if already logged in */
  useEffect(() => {
    if (!loading && user) setLocation("/dashboard");
  }, [loading, user, setLocation]);

  /* Live stats — same sources as dashboard */
  useEffect(() => {
    const intervals: ReturnType<typeof setInterval>[] = [];

    fetch("/api/members/stats")
      .then((r) => r.json())
      .then((d: { active?: number }) => {
        const target = d.active ?? 0;
        if (target === 0) return;
        let cur = 0;
        const steps = 40;
        const id = setInterval(() => {
          cur++;
          setMemberCount(Math.round((cur / steps) * target));
          if (cur >= steps) clearInterval(id);
        }, 25);
        intervals.push(id);
      })
      .catch(() => {});

    try {
      const raw = localStorage.getItem("ishield_staff");
      if (raw) {
        const staff = JSON.parse(raw) as { status: string }[];
        const active = staff.filter((s) => s.status === "active").length;
        let cur = 0;
        const steps = 40;
        const id = setInterval(() => {
          cur++;
          setStaffCount(Math.round((cur / steps) * active));
          if (cur >= steps) clearInterval(id);
        }, 25);
        intervals.push(id);
      }
    } catch { /**/ }

    return () => intervals.forEach(clearInterval);
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      setLocation("/dashboard");
    } catch (err) {
      setError((err as Error).message || "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center bg-background text-foreground overflow-hidden">
      {/* Background */}
      <div
        className="absolute inset-0 z-0 opacity-30 bg-cover bg-center"
        style={{ backgroundImage: 'url("https://lh3.googleusercontent.com/aida-public/AB6AXuBg0a4r9Guf59oIYKmXQsmdnujmXxb1DvTNczvGs36hfA1ue0w3dTuHU_Bb39nvjXOqZftBPQ31_w8Ca4L5ATIeSejbyRLobBbVxfgzG_RoPIu1prRwJu2F8N8CdBRykz7COsMGt9HZOIb3B5BiAx-y_QU4EYFgMaqi993L8X7ikI9xOHXX6GmI-HJhI2VKKqE5_revwTDT1Ly6ttjuCPj5PJNnb7n8UWiIyTBGgv_sO1ctXOudB_zaq7pT_sM34RgQqAsWciD9i19s")' }}
      />
      <div className="absolute inset-0 z-0 bg-gradient-to-t from-background via-background/80 to-transparent" />

      {/* Content */}
      <div className="z-10 flex flex-col items-center gap-8 w-full max-w-sm px-6">
        <img
          src="https://i.imgur.com/1XVdmzb.jpeg"
          alt="iSHIELD Gym and Fitness Center"
          className="h-36 w-36 object-contain drop-shadow-[0_0_20px_rgba(0,255,255,0.4)] rounded-sm"
        />

        {/* Stats */}
        <div className="flex gap-8 text-center border border-primary/30 bg-card/50 backdrop-blur-md p-4 rounded-lg w-full">
          <div className="flex-1">
            <div className="text-3xl font-display font-bold text-primary">{memberCount}</div>
            <div className="text-[10px] tracking-widest text-muted-foreground uppercase mt-1">Active Members</div>
          </div>
          <div className="w-px bg-primary/20" />
          <div className="flex-1">
            <div className="text-3xl font-display font-bold text-secondary">{staffCount}</div>
            <div className="text-[10px] tracking-widest text-muted-foreground uppercase mt-1">Active Staff</div>
          </div>
        </div>

        {/* Login form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="w-full space-y-3">
          <div className="space-y-1">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full bg-card/60 backdrop-blur-sm border border-border focus:border-primary text-foreground font-mono text-sm px-3 py-2.5 rounded-sm outline-none transition-colors placeholder:text-muted-foreground/40"
              placeholder="username"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Password
            </label>
            <div className="relative">
              <input
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                className="w-full bg-card/60 backdrop-blur-sm border border-border focus:border-primary text-foreground font-mono text-sm px-3 py-2.5 pr-10 rounded-sm outline-none transition-colors placeholder:text-muted-foreground/40"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                tabIndex={-1}
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="font-mono text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-sm px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 bg-primary text-black font-display font-bold tracking-[0.2em] text-sm uppercase hover:bg-primary/90 hover:shadow-[0_0_30px_rgba(0,255,255,0.4)] transition-all disabled:opacity-60 disabled:cursor-not-allowed rounded-none border border-primary flex items-center justify-center gap-2 mt-2"
          >
            {submitting ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Authenticating…</>
            ) : (
              "Initialize Access"
            )}
          </button>
        </form>

        <p className="font-mono text-[10px] text-muted-foreground/40 text-center">
          Default credentials: <span className="text-muted-foreground/60">admin / admin123</span>
        </p>
      </div>

      {/* Footer */}
      <div className="absolute bottom-6 z-10 flex flex-col items-center gap-2 opacity-50 hover:opacity-100 transition-opacity">
        <span className="text-[10px] tracking-widest uppercase font-mono text-muted-foreground">Powered By</span>
        <img src="https://i.imgur.com/SKz2KVC.jpeg" alt="Mirror Tech I.T Solution" className="h-7 w-auto object-contain" />
      </div>
    </div>
  );
}
