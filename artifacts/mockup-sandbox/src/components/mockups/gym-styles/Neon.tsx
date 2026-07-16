import React from 'react';
import { 
  Zap, 
  Users, 
  Activity, 
  CreditCard, 
  AlertCircle, 
  Search, 
  Bell, 
  Menu,
  ChevronRight,
  TrendingUp,
  UserCheck
} from 'lucide-react';

export function Neon() {
  const yellow = "#FACC15";
  const yellowGlow = "0 0 12px rgba(250,204,21,0.4)";
  const red = "#EF4444";
  const redGlow = "0 0 12px rgba(239,68,68,0.5)";

  const cardStyle = {
    backgroundColor: "#050505",
    border: "1px solid rgba(250,204,21,0.15)",
    boxShadow: "0 0 20px rgba(250,204,21,0.03)",
  };

  const activeSidebarItemStyle = {
    backgroundColor: "rgba(250,204,21,0.06)",
    borderLeft: `2px solid ${yellow}`,
    color: yellow,
    boxShadow: "inset 10px 0 20px -10px rgba(250,204,21,0.2)",
  };

  const badgeStyle = {
    backgroundColor: "rgba(250,204,21,0.1)",
    border: `1px solid ${yellow}`,
    color: yellow,
    textShadow: `0 0 8px rgba(250,204,21,0.5)`,
  };

  const buttonStyle = {
    backgroundColor: "transparent",
    border: `1px solid ${yellow}`,
    color: yellow,
    boxShadow: yellowGlow,
    textShadow: `0 0 8px rgba(250,204,21,0.5)`,
  };

  const hrStyle = {
    borderColor: "rgba(250,204,21,0.1)"
  };

  return (
    <div className="min-h-screen flex bg-black text-white font-sans selection:bg-yellow-400 selection:text-black">
      {/* Sidebar */}
      <aside className="w-[220px] bg-black border-r border-yellow-400/10 flex flex-col shrink-0">
        <div className="p-6 flex items-center gap-3">
          <div className="relative">
            <Zap size={24} color={yellow} style={{ filter: `drop-shadow(0 0 8px ${yellow})` }} />
            <div className="absolute inset-0 blur-md bg-yellow-400/30 rounded-full"></div>
          </div>
          <span className="font-bold text-xl tracking-wider" style={{ color: yellow, textShadow: `0 0 10px rgba(250,204,21,0.5)` }}>
            DEFFIZZY
          </span>
        </div>

        <nav className="flex-1 mt-6 px-2 space-y-1">
          <a href="#" className="flex items-center gap-3 px-4 py-3 rounded-r-lg" style={activeSidebarItemStyle}>
            <Activity size={18} />
            <span className="font-medium tracking-wide text-sm">Dashboard</span>
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-zinc-500 hover:text-yellow-400/70 transition-colors">
            <Users size={18} />
            <span className="font-light tracking-wide text-sm">Members</span>
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-zinc-500 hover:text-yellow-400/70 transition-colors">
            <CreditCard size={18} />
            <span className="font-light tracking-wide text-sm">Billing</span>
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-zinc-500 hover:text-yellow-400/70 transition-colors">
            <AlertCircle size={18} />
            <span className="font-light tracking-wide text-sm">Incidents</span>
          </a>
        </nav>

        <div className="p-6 border-t border-yellow-400/10">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded border border-yellow-400/30 flex items-center justify-center bg-yellow-400/5">
              <span className="text-yellow-400 text-xs font-bold">AD</span>
            </div>
            <div>
              <div className="text-xs font-medium text-zinc-300">Admin</div>
              <div className="text-[10px] text-zinc-600 font-mono">SYS-01</div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Ambient background glow */}
        <div className="absolute top-0 left-1/4 w-[500px] h-[500px] bg-yellow-400/5 rounded-full blur-[120px] pointer-events-none"></div>

        {/* Topbar */}
        <header className="h-20 px-8 flex items-center justify-between shrink-0 relative z-10">
          <div className="flex items-center gap-4 w-96">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-yellow-400/50" size={16} />
              <input 
                type="text" 
                placeholder="Search member, ID, or invoice..." 
                className="w-full bg-black border border-yellow-400/30 rounded-none py-2 pl-10 pr-4 text-sm text-yellow-400 placeholder-yellow-400/30 focus:outline-none focus:border-yellow-400 transition-all font-light"
                style={{ boxShadow: "inset 0 0 10px rgba(250,204,21,0.05)" }}
              />
            </div>
          </div>

          <div className="flex items-center gap-6">
            <button className="relative text-yellow-400/70 hover:text-yellow-400 transition-colors">
              <Bell size={20} />
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-yellow-400" style={{ boxShadow: yellowGlow }}></span>
            </button>
            <button className="px-5 py-2 text-sm font-medium tracking-wide transition-all hover:bg-yellow-400/10" style={buttonStyle}>
              REGISTER MEMBER
            </button>
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 overflow-auto p-8 pt-4 relative z-10">
          {/* Stats Row */}
          <div className="grid grid-cols-4 gap-6 mb-8">
            {/* Stat: Members */}
            <div className="rounded-xl p-6 relative overflow-hidden group" style={cardStyle}>
              <div className="absolute top-0 right-0 w-24 h-24 bg-yellow-400/5 rounded-bl-full transition-transform group-hover:scale-110"></div>
              <div className="flex justify-between items-start mb-4">
                <span className="text-zinc-500 text-xs font-light tracking-widest uppercase">Total Members</span>
                <Users size={16} className="text-yellow-400/50" />
              </div>
              <div className="text-4xl font-bold tracking-tight" style={{ color: yellow, textShadow: `0 0 20px rgba(250,204,21,0.5)` }}>
                247
              </div>
              <div className="mt-2 text-xs text-yellow-400/60 font-mono flex items-center gap-1">
                <TrendingUp size={12} />
                <span>+12 this week</span>
              </div>
            </div>

            {/* Stat: Online */}
            <div className="rounded-xl p-6 relative overflow-hidden group" style={cardStyle}>
              <div className="absolute top-0 right-0 w-24 h-24 bg-yellow-400/5 rounded-bl-full transition-transform group-hover:scale-110"></div>
              <div className="flex justify-between items-start mb-4">
                <span className="text-zinc-500 text-xs font-light tracking-widest uppercase">Active Now</span>
                <UserCheck size={16} className="text-yellow-400/50" />
              </div>
              <div className="text-4xl font-bold tracking-tight" style={{ color: yellow, textShadow: `0 0 20px rgba(250,204,21,0.5)` }}>
                18
              </div>
              <div className="mt-2 text-xs text-yellow-400/60 font-mono">
                At Main Facility
              </div>
            </div>

            {/* Stat: Revenue */}
            <div className="rounded-xl p-6 relative overflow-hidden group" style={cardStyle}>
              <div className="absolute top-0 right-0 w-24 h-24 bg-yellow-400/5 rounded-bl-full transition-transform group-hover:scale-110"></div>
              <div className="flex justify-between items-start mb-4">
                <span className="text-zinc-500 text-xs font-light tracking-widest uppercase">Today's Rev</span>
                <CreditCard size={16} className="text-yellow-400/50" />
              </div>
              <div className="text-4xl font-bold tracking-tight" style={{ color: yellow, textShadow: `0 0 20px rgba(250,204,21,0.5)` }}>
                ₦48k
              </div>
              <div className="mt-2 text-xs text-yellow-400/60 font-mono flex items-center gap-1">
                <TrendingUp size={12} />
                <span>+4% vs yesterday</span>
              </div>
            </div>

            {/* Stat: Alerts */}
            <div className="rounded-xl p-6 relative overflow-hidden group border-red-500/30" style={{ ...cardStyle, border: "1px solid rgba(239,68,68,0.3)" }}>
              <div className="absolute top-0 right-0 w-24 h-24 bg-red-500/5 rounded-bl-full transition-transform group-hover:scale-110"></div>
              <div className="flex justify-between items-start mb-4">
                <span className="text-zinc-500 text-xs font-light tracking-widest uppercase">Alerts</span>
                <AlertCircle size={16} className="text-red-500/50" />
              </div>
              <div className="text-4xl font-bold tracking-tight" style={{ color: red, textShadow: `0 0 20px rgba(239,68,68,0.5)` }}>
                3
              </div>
              <div className="mt-2 text-xs text-red-500/60 font-mono">
                Failed payments
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-6">
            {/* Activity Feed */}
            <div className="col-span-2 rounded-xl p-6" style={cardStyle}>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-sm font-medium tracking-widest text-zinc-400 uppercase">Live Access Log</h2>
                <button className="text-xs text-yellow-400 hover:text-yellow-300 font-mono">VIEW ALL &gt;</button>
              </div>

              <div className="space-y-4">
                {[
                  { name: "Sarah Jenkins", id: "MEM-4829", time: "14:22:05", status: "GRANTED", door: "Front Entrance" },
                  { name: "Michael Chen", id: "MEM-9921", time: "14:18:32", status: "GRANTED", door: "Front Entrance" },
                  { name: "Unknown ID", id: "---", time: "14:15:11", status: "DENIED", door: "Staff Room A", error: true },
                  { name: "David Okafor", id: "MEM-2210", time: "14:02:44", status: "GRANTED", door: "Front Entrance" },
                  { name: "Elena Rostova", id: "MEM-5531", time: "13:58:19", status: "GRANTED", door: "Women's Locker" }
                ].map((log, i) => (
                  <div key={i} className="flex items-center justify-between group">
                    <div className="flex items-center gap-4">
                      <div className={`w-2 h-2 rounded-full ${log.error ? 'bg-red-500' : 'bg-yellow-400'}`} style={{ boxShadow: log.error ? redGlow : yellowGlow }}></div>
                      <div>
                        <div className="text-sm text-zinc-200 font-medium">{log.name}</div>
                        <div className="text-[10px] text-zinc-500 font-mono">{log.id} • {log.door}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      {log.error ? (
                         <span className="text-[10px] font-bold tracking-widest px-2 py-1 rounded" style={{ backgroundColor: "rgba(239,68,68,0.1)", border: `1px solid ${red}`, color: red, textShadow: `0 0 8px rgba(239,68,68,0.5)` }}>
                           {log.status}
                         </span>
                      ) : (
                        <span className="text-[10px] font-bold tracking-widest px-2 py-1 rounded" style={badgeStyle}>
                          {log.status}
                        </span>
                      )}
                      <span className={`text-xs font-mono w-20 text-right ${log.error ? 'text-red-500/70' : 'text-yellow-400/70'}`}>
                        {log.time}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mini Chart */}
            <div className="col-span-1 rounded-xl p-6 flex flex-col" style={cardStyle}>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-sm font-medium tracking-widest text-zinc-400 uppercase">Peak Hours</h2>
              </div>
              
              <div className="flex-1 flex items-end gap-2 pb-4 pt-8">
                {[40, 60, 30, 80, 100, 70, 50].map((height, i) => (
                  <div key={i} className="flex-1 flex flex-col justify-end items-center gap-2 group">
                    <div 
                      className="w-full border border-yellow-400/50 bg-yellow-400/10 rounded-t-sm transition-all group-hover:bg-yellow-400/30"
                      style={{ 
                        height: `${height}%`,
                        boxShadow: i === 4 ? yellowGlow : 'none',
                        borderColor: i === 4 ? yellow : 'rgba(250,204,21,0.5)'
                      }}
                    ></div>
                    <span className="text-[10px] text-zinc-600 font-mono group-hover:text-yellow-400 transition-colors">
                      {i * 2 + 8}h
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
