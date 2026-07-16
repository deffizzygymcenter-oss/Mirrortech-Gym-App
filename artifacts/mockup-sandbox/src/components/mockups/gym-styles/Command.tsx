import React from "react";
import { 
  Users, 
  Activity, 
  Wallet, 
  AlertTriangle,
  LayoutDashboard,
  Shield,
  CreditCard,
  Settings,
  FileText,
  User,
  LogOut,
  ChevronRight,
  Plus
} from "lucide-react";

export function Command() {
  return (
    <div className="min-h-screen flex bg-black text-white font-sans uppercase tracking-wide">
      
      {/* Sidebar */}
      <aside className="w-[260px] flex-shrink-0 flex flex-col h-screen sticky top-0 border-r border-[#1a1a1a] bg-black z-10">
        <div className="p-8 flex items-center gap-3">
          <span className="text-[#F59E0B] text-2xl font-black tracking-tighter">⚡ DEFFIZZY</span>
        </div>
        
        <nav className="flex-1 px-4 flex flex-col gap-2 mt-4 text-sm font-bold">
          <a href="#" className="flex items-center gap-3 px-4 py-3 bg-[#F59E0B] text-black" style={{ boxShadow: '0 0 12px rgba(245,158,11,0.5)' }}>
            <LayoutDashboard size={18} />
            DASHBOARD
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#666] hover:text-[#888] transition-colors">
            <Users size={18} />
            MEMBERS
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#666] hover:text-[#888] transition-colors">
            <Shield size={18} />
            ACCESS CONTROL
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#666] hover:text-[#888] transition-colors">
            <CreditCard size={18} />
            FINANCE
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#666] hover:text-[#888] transition-colors">
            <Settings size={18} />
            SETTINGS
          </a>
          <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#666] hover:text-[#888] transition-colors">
            <FileText size={18} />
            REPORTS
          </a>
        </nav>
        
        <div className="p-6 border-t border-[#1a1a1a] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333] text-[#F59E0B]">
              <User size={18} />
            </div>
            <div>
              <div className="text-xs font-bold text-[#888]">ADMIN</div>
              <div className="text-xs text-[#555]">SYS_OP</div>
            </div>
          </div>
          <button className="text-[#555] hover:text-[#888] transition-colors flex items-center">
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0">
        
        {/* Header */}
        <header className="px-8 py-6 flex items-center justify-between border-b-2 border-[#F59E0B] bg-black/80 backdrop-blur sticky top-0 z-10">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold text-[#555] tracking-widest mb-1">
              <span>OVERVIEW</span>
              <ChevronRight size={12} />
              <span>DASHBOARD</span>
            </div>
            <h1 className="text-3xl font-black text-white tracking-tight">COMMAND CENTER</h1>
          </div>
          <button 
            className="flex items-center gap-2 px-6 py-3 bg-[#F59E0B] text-black font-black text-sm transition-transform hover:scale-105 active:scale-95"
            style={{ boxShadow: '0 0 16px rgba(245,158,11,0.6)' }}
          >
            <Plus size={18} strokeWidth={3} />
            NEW MEMBER
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="p-8 flex-1 flex flex-col gap-8 overflow-y-auto">
          
          {/* Stats Row */}
          <div className="grid grid-cols-4 gap-6">
            {/* Stat 1 */}
            <div 
              className="bg-[#0a0a0a] p-6 flex flex-col gap-2 relative overflow-hidden"
              style={{ 
                borderLeft: '4px solid #F59E0B', 
                boxShadow: '0 0 20px rgba(245,158,11,0.08)' 
              }}
            >
              <div className="flex items-start justify-between">
                <span className="text-xs font-bold text-[#666] tracking-widest">TOTAL MEMBERS</span>
                <Users size={16} className="text-[#F59E0B]" />
              </div>
              <div 
                className="text-5xl font-black mt-2"
                style={{ 
                  color: '#FACC15',
                  textShadow: '0 0 30px rgba(250,204,21,0.7), 0 0 60px rgba(250,204,21,0.3)'
                }}
              >
                247
              </div>
              <div className="text-xs text-[#555] font-bold mt-1">+12 THIS WEEK</div>
            </div>

            {/* Stat 2 */}
            <div 
              className="bg-[#0a0a0a] p-6 flex flex-col gap-2 relative overflow-hidden"
              style={{ 
                borderLeft: '4px solid #F59E0B', 
                boxShadow: '0 0 20px rgba(245,158,11,0.08)' 
              }}
            >
              <div className="flex items-start justify-between">
                <span className="text-xs font-bold text-[#666] tracking-widest">ACTIVE NOW</span>
                <Activity size={16} className="text-[#F59E0B]" />
              </div>
              <div 
                className="text-5xl font-black mt-2"
                style={{ 
                  color: '#FACC15',
                  textShadow: '0 0 30px rgba(250,204,21,0.7), 0 0 60px rgba(250,204,21,0.3)'
                }}
              >
                18
              </div>
              <div className="text-xs text-[#555] font-bold mt-1">CAPACITY 22%</div>
            </div>

            {/* Stat 3 */}
            <div 
              className="bg-[#0a0a0a] p-6 flex flex-col gap-2 relative overflow-hidden"
              style={{ 
                borderLeft: '4px solid #F59E0B', 
                boxShadow: '0 0 20px rgba(245,158,11,0.08)' 
              }}
            >
              <div className="flex items-start justify-between">
                <span className="text-xs font-bold text-[#666] tracking-widest">REVENUE (MTD)</span>
                <Wallet size={16} className="text-[#F59E0B]" />
              </div>
              <div 
                className="text-5xl font-black mt-2"
                style={{ 
                  color: '#FACC15',
                  textShadow: '0 0 30px rgba(250,204,21,0.7), 0 0 60px rgba(250,204,21,0.3)'
                }}
              >
                <span className="text-3xl mr-1">₦</span>48.2k
              </div>
              <div className="text-xs text-[#555] font-bold mt-1">UP 4.2% VS LAST MO</div>
            </div>

            {/* Stat 4 */}
            <div 
              className="bg-[#0a0a0a] p-6 flex flex-col gap-2 relative overflow-hidden"
              style={{ 
                borderLeft: '4px solid #F59E0B', 
                boxShadow: '0 0 20px rgba(245,158,11,0.08)' 
              }}
            >
              <div className="flex items-start justify-between">
                <span className="text-xs font-bold text-[#666] tracking-widest">EXPIRING SOON</span>
                <AlertTriangle size={16} className="text-[#F59E0B]" />
              </div>
              <div 
                className="text-5xl font-black mt-2"
                style={{ 
                  color: '#F59E0B',
                  textShadow: '0 0 30px rgba(245,158,11,0.5), 0 0 60px rgba(245,158,11,0.2)'
                }}
              >
                12
              </div>
              <div className="text-xs text-[#555] font-bold mt-1">IN NEXT 7 DAYS</div>
            </div>
          </div>

          <div className="grid grid-cols-10 gap-8">
            {/* Live Access Log (60%) */}
            <div className="col-span-6 flex flex-col gap-6">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-2 py-1 bg-[#1a1a1a] rounded-sm">
                  <div className="w-2 h-2 rounded-full bg-[#FACC15] animate-pulse shadow-[0_0_8px_rgba(250,204,21,0.8)]" />
                  <span className="text-[10px] font-bold text-[#FACC15] tracking-widest">LIVE</span>
                </div>
                <h2 className="text-sm font-bold text-[#888] tracking-widest">ACCESS LOG</h2>
              </div>

              <div className="flex flex-col gap-2">
                {/* Row 1 */}
                <div className="bg-[#0a0a0a] p-4 flex items-center justify-between border border-[#1a1a1a]">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center font-bold text-[#F59E0B] border border-[#333]">
                      JD
                    </div>
                    <div>
                      <div className="font-bold text-white">JOHN DOE</div>
                      <div className="text-xs text-[#555] font-bold mt-0.5">ID: 84920 • FRONT DOOR</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div 
                      className="px-3 py-1 text-xs font-black"
                      style={{
                        backgroundColor: 'rgba(250,204,21,0.12)',
                        border: '1px solid #FACC15',
                        color: '#FACC15',
                        textShadow: '0 0 8px rgba(250,204,21,0.8)',
                        boxShadow: '0 0 10px rgba(250,204,21,0.3)'
                      }}
                    >
                      GRANTED
                    </div>
                    <span className="text-xs text-[#555] font-bold w-16 text-right">08:42:15</span>
                  </div>
                </div>

                {/* Row 2 */}
                <div className="bg-[#0a0a0a] p-4 flex items-center justify-between border border-[#1a1a1a]">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center font-bold text-[#F59E0B] border border-[#333]">
                      SA
                    </div>
                    <div>
                      <div className="font-bold text-white">SARAH ADAMS</div>
                      <div className="text-xs text-[#555] font-bold mt-0.5">ID: 41221 • LOCKER RM</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div 
                      className="px-3 py-1 text-xs font-black"
                      style={{
                        backgroundColor: 'rgba(250,204,21,0.12)',
                        border: '1px solid #FACC15',
                        color: '#FACC15',
                        textShadow: '0 0 8px rgba(250,204,21,0.8)',
                        boxShadow: '0 0 10px rgba(250,204,21,0.3)'
                      }}
                    >
                      GRANTED
                    </div>
                    <span className="text-xs text-[#555] font-bold w-16 text-right">08:40:02</span>
                  </div>
                </div>

                {/* Row 3 - DENIED */}
                <div className="bg-[#0a0a0a] p-4 flex items-center justify-between border border-[#1a1a1a]">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center font-bold text-[#EF4444] border border-[#333]">
                      ?
                    </div>
                    <div>
                      <div className="font-bold text-white">UNKNOWN ID</div>
                      <div className="text-xs text-[#555] font-bold mt-0.5">ID: INVALID • FRONT DOOR</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div 
                      className="px-3 py-1 text-xs font-black"
                      style={{
                        backgroundColor: 'rgba(239,68,68,0.12)',
                        border: '1px solid #EF4444',
                        color: '#EF4444',
                        textShadow: '0 0 8px rgba(239,68,68,0.8)',
                        boxShadow: '0 0 10px rgba(239,68,68,0.3)'
                      }}
                    >
                      DENIED
                    </div>
                    <span className="text-xs text-[#555] font-bold w-16 text-right">08:38:44</span>
                  </div>
                </div>

                {/* Row 4 */}
                <div className="bg-[#0a0a0a] p-4 flex items-center justify-between border border-[#1a1a1a]">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center font-bold text-[#F59E0B] border border-[#333]">
                      MK
                    </div>
                    <div>
                      <div className="font-bold text-white">MIKE KENNEDY</div>
                      <div className="text-xs text-[#555] font-bold mt-0.5">ID: 99201 • FRONT DOOR</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div 
                      className="px-3 py-1 text-xs font-black"
                      style={{
                        backgroundColor: 'rgba(250,204,21,0.12)',
                        border: '1px solid #FACC15',
                        color: '#FACC15',
                        textShadow: '0 0 8px rgba(250,204,21,0.8)',
                        boxShadow: '0 0 10px rgba(250,204,21,0.3)'
                      }}
                    >
                      GRANTED
                    </div>
                    <span className="text-xs text-[#555] font-bold w-16 text-right">08:35:10</span>
                  </div>
                </div>
                
                {/* Row 5 */}
                <div className="bg-[#0a0a0a] p-4 flex items-center justify-between border border-[#1a1a1a]">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center font-bold text-[#F59E0B] border border-[#333]">
                      LJ
                    </div>
                    <div>
                      <div className="font-bold text-white">LISA JONES</div>
                      <div className="text-xs text-[#555] font-bold mt-0.5">ID: 11029 • WOMEN LCKR</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div 
                      className="px-3 py-1 text-xs font-black"
                      style={{
                        backgroundColor: 'rgba(250,204,21,0.12)',
                        border: '1px solid #FACC15',
                        color: '#FACC15',
                        textShadow: '0 0 8px rgba(250,204,21,0.8)',
                        boxShadow: '0 0 10px rgba(250,204,21,0.3)'
                      }}
                    >
                      GRANTED
                    </div>
                    <span className="text-xs text-[#555] font-bold w-16 text-right">08:31:05</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Peak Hours Chart (40%) */}
            <div className="col-span-4 flex flex-col gap-6">
              <h2 className="text-sm font-bold text-[#888] tracking-widest mt-1">PEAK HOURS</h2>
              <div className="bg-[#0a0a0a] border border-[#1a1a1a] p-6 flex-1 flex flex-col justify-end min-h-[300px]">
                {/* bars: each column is full-height flex-col-reverse so bar grows from bottom */}
                <div className="flex items-end gap-2 w-full" style={{ height: 180 }}>
                  {[
                    { label: '08H', h: 54,  color: '#1a1a1a', glow: false },
                    { label: '10H', h: 81,  color: '#333',    glow: false },
                    { label: '12H', h: 126, color: '#F59E0B', glow: false, opacity: 0.5 },
                    { label: '14H', h: 153, color: '#F59E0B', glow: false, opacity: 0.8 },
                    { label: '16H', h: 160, color: '#FACC15', glow: true  },
                    { label: '18H', h: 108, color: '#F59E0B', glow: false, opacity: 0.6 },
                    { label: '20H', h: 72,  color: '#333',    glow: false },
                    { label: '22H', h: 36,  color: '#1a1a1a', glow: false },
                  ].map(({ label, h, color, glow, opacity }) => (
                    <div key={label} className="flex-1 flex flex-col items-center gap-1" style={{ height: '100%', justifyContent: 'flex-end' }}>
                      <div
                        className="w-full rounded-t-sm"
                        style={{
                          height: h,
                          backgroundColor: color,
                          opacity: opacity ?? 1,
                          boxShadow: glow ? '0 0 14px rgba(250,204,21,0.7), 0 0 28px rgba(250,204,21,0.3)' : 'none',
                        }}
                      />
                      <span
                        className="text-[9px] font-bold mt-1"
                        style={{
                          color: glow ? '#FACC15' : '#555',
                          textShadow: glow ? '0 0 8px rgba(250,204,21,0.9)' : 'none',
                        }}
                      >{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          
        </div>

        {/* Bottom Action Bar */}
        <div className="border-t-2 border-[#1a1a1a] bg-[#050505] p-6 flex gap-6 shrink-0 mt-auto sticky bottom-0 z-10">
          <button 
            className="flex-1 py-4 px-6 bg-[#F59E0B] text-black font-black text-sm tracking-widest transition-transform hover:scale-[1.02] active:scale-[0.98]"
            style={{ boxShadow: '0 0 16px rgba(245,158,11,0.3)' }}
          >
            CHECK-IN MEMBER
          </button>
          <button 
            className="flex-1 py-4 px-6 border border-[#F59E0B] text-[#F59E0B] font-black text-sm tracking-widest bg-transparent transition-all hover:bg-[#F59E0B]/10"
            style={{ boxShadow: 'inset 0 0 12px rgba(245,158,11,0.1)' }}
          >
            PROCESS PAYMENT
          </button>
          <button 
            className="flex-1 py-4 px-6 border border-[#333] text-[#666] font-black text-sm tracking-widest bg-transparent transition-colors hover:text-[#888] hover:border-[#444]"
          >
            GENERATE REPORT
          </button>
        </div>

      </main>
    </div>
  );
}
