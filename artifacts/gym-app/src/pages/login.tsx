import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";

const STAFF_STORAGE_KEY = "ishield_staff";

interface StaffMember {
  id: string;
  status: string;
}

interface MemberStats {
  active: number;
  total: number;
}

function useCountUp(target: number, duration = 1000) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target === 0) { setValue(0); return; }
    const steps = 40;
    const stepMs = duration / steps;
    let current = 0;
    const interval = setInterval(() => {
      current += 1;
      setValue(Math.round((current / steps) * target));
      if (current >= steps) clearInterval(interval);
    }, stepMs);
    return () => clearInterval(interval);
  }, [target, duration]);
  return value;
}

export default function Login() {
  const [, setLocation] = useLocation();
  const [targetMembers, setTargetMembers] = useState(0);
  const [targetStaff, setTargetStaff] = useState(0);

  const membersCount = useCountUp(targetMembers);
  const staffCount = useCountUp(targetStaff);

  useEffect(() => {
    /* Active members from API */
    fetch("/api/members/stats")
      .then((r) => r.json())
      .then((d: MemberStats) => setTargetMembers(d.active ?? 0))
      .catch(() => {});

    /* Active staff from localStorage (same source as Team tab) */
    try {
      const raw = localStorage.getItem(STAFF_STORAGE_KEY);
      if (raw) {
        const staff: StaffMember[] = JSON.parse(raw) as StaffMember[];
        const active = staff.filter((s) => s.status === "active").length;
        setTargetStaff(active);
      }
    } catch { /**/ }
  }, []);

  const handleLogin = () => {
    localStorage.setItem("ishield_auth", "1");
    setLocation("/dashboard");
  };

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center bg-background text-foreground overflow-hidden">
      {/* Background Image */}
      <div
        className="absolute inset-0 z-0 opacity-30 bg-cover bg-center"
        style={{ backgroundImage: 'url("https://lh3.googleusercontent.com/aida-public/AB6AXuBg0a4r9Guf59oIYKmXQsmdnujmXxb1DvTNczvGs36hfA1ue0w3dTuHU_Bb39nvjXOqZftBPQ31_w8Ca4L5ATIeSejbyRLobBbVxfgzG_RoPIu1prRwJu2F8N8CdBRykz7COsMGt9HZOIb3B5BiAx-y_QU4EYFgMaqi993L8X7ikI9xOHXX6GmI-HJhI2VKKqE5_revwTDT1Ly6ttjuCPj5PJNnb7n8UWiIyTBGgv_sO1ctXOudB_zaq7pT_sM34RgQqAsWciD9i19s")' }}
      />
      <div className="absolute inset-0 z-0 bg-gradient-to-t from-background via-background/80 to-transparent" />

      {/* Main Content */}
      <div className="z-10 flex flex-col items-center gap-12 w-full max-w-md px-6">
        <img
          src="/ishield-logo.jpeg"
          alt="iSHIELD Gym and Fitness Center"
          className="h-40 w-40 object-contain drop-shadow-[0_0_20px_rgba(0,255,255,0.4)] rounded-sm"
        />

        <div className="flex gap-12 text-center border border-primary/30 bg-card/50 backdrop-blur-md p-6 rounded-lg w-full">
          <div className="flex-1">
            <div className="text-4xl font-display font-bold text-primary">{membersCount}</div>
            <div className="text-xs tracking-widest text-muted-foreground uppercase mt-2">Active Members</div>
          </div>
          <div className="w-px bg-primary/20" />
          <div className="flex-1">
            <div className="text-4xl font-display font-bold text-secondary">{staffCount}</div>
            <div className="text-xs tracking-widest text-muted-foreground uppercase mt-2">Active Staff</div>
          </div>
        </div>

        <Button
          onClick={handleLogin}
          size="lg"
          className="w-full text-lg h-16 font-display font-bold tracking-[0.2em] bg-primary text-black hover:bg-primary/90 hover:shadow-[0_0_30px_rgba(0,255,255,0.6)] transition-all uppercase rounded-none border border-primary"
        >
          Initialize Access
        </Button>
      </div>

      {/* Footer */}
      <div className="absolute bottom-8 z-10 flex flex-col items-center gap-2 opacity-60 hover:opacity-100 transition-opacity">
        <span className="text-xs tracking-widest uppercase font-mono text-muted-foreground">Powered By</span>
        <img
          src="/mirrortech-logo.jpeg"
          alt="Mirror Tech I.T Solution"
          className="h-8 w-auto object-contain"
        />
      </div>
    </div>
  );
}
