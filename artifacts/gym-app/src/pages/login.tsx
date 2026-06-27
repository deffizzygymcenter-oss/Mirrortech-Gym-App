import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";

export default function Login() {
  const [, setLocation] = useLocation();
  const [membersCount, setMembersCount] = useState(0);
  const [staffCount, setStaffCount] = useState(0);

  useEffect(() => {
    // Animate stats
    const interval = setInterval(() => {
      setMembersCount((prev) => (prev < 3850 ? prev + 50 : 3850));
      setStaffCount((prev) => (prev < 22 ? prev + 1 : 22));
    }, 20);
    return () => clearInterval(interval);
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
          src="https://lh3.googleusercontent.com/aida-public/AB6AXuALpe2Yq1UMebnposH780LpGwnfT3G7yB_VuBm1qE27MWkBOmPa4xOTc3qeCxedmkuVnedl22LLHIFB3K0Rxh_WbfF5siA4W7N63t_HyhsOT2OAjFexp4zWic4JE5Apl77CFvIZYVX_pbfhH_ZyXwGmktCxk8UL_FssFgXP2qN_aN6ColdAIIqB44EfFH5TwlzF5BGrxE6IdiVJqtqPlr4nKCUTOL2FkMa2tsJH4goUuc9PzDjh42fPoldP8MOFLotgJD83W0icMNJ5" 
          alt="iSHIELD Logo" 
          className="h-24 drop-shadow-[0_0_15px_rgba(0,255,255,0.5)]"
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
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-sm bg-primary/80 flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-background" />
          </div>
          <span className="text-sm font-display font-bold tracking-[0.2em] uppercase text-primary/90">Mirror Tech</span>
        </div>
      </div>
    </div>
  );
}
