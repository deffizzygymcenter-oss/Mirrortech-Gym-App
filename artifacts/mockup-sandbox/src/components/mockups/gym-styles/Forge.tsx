import React from 'react';
import { Activity, Users, CreditCard, AlertTriangle, LayoutDashboard, Settings, UserPlus, LogOut, ChevronRight, Menu } from 'lucide-react';

export function Forge() {
  return (
    <div className="min-h-screen bg-[#000000] text-white font-sans flex overflow-hidden">
      {/* Sidebar */}
      <aside className="w-[260px] bg-[#000000] border-r border-[#333333] flex-col justify-between hidden md:flex">
        <div>
          <div className="h-20 flex items-center px-6 border-b-2 border-[#F59E0B]">
            <h1 className="text-3xl font-black tracking-widest text-[#F59E0B] uppercase">Deffizzy</h1>
          </div>
          <nav className="mt-8 px-4 space-y-2">
            <a href="#" className="flex items-center gap-3 px-4 py-3 bg-[#F59E0B] text-black font-bold uppercase tracking-wider rounded-sm">
              <LayoutDashboard size={20} className="stroke-[3px]" />
              Dashboard
            </a>
            <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#888888] hover:text-[#F59E0B] font-bold uppercase tracking-wider rounded-sm transition-colors">
              <Users size={20} className="stroke-[2.5px]" />
              Members
            </a>
            <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#888888] hover:text-[#F59E0B] font-bold uppercase tracking-wider rounded-sm transition-colors">
              <Activity size={20} className="stroke-[2.5px]" />
              Attendance
            </a>
            <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#888888] hover:text-[#F59E0B] font-bold uppercase tracking-wider rounded-sm transition-colors">
              <CreditCard size={20} className="stroke-[2.5px]" />
              Billing
            </a>
            <a href="#" className="flex items-center gap-3 px-4 py-3 text-[#888888] hover:text-[#F59E0B] font-bold uppercase tracking-wider rounded-sm transition-colors">
              <Settings size={20} className="stroke-[2.5px]" />
              Settings
            </a>
          </nav>
        </div>
        <div className="p-4">
          <button className="flex items-center gap-3 px-4 py-3 w-full text-[#888888] hover:text-white font-bold uppercase tracking-wider transition-colors border-2 border-transparent hover:border-[#888888]">
            <LogOut size={20} className="stroke-[2.5px]" />
            Log Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-screen overflow-y-auto">
        {/* Header */}
        <header className="h-20 flex items-center justify-between px-6 md:px-10 border-b border-[#333333] shrink-0">
          <div className="flex items-center gap-4">
            <button className="md:hidden text-[#F59E0B]">
              <Menu size={28} className="stroke-[3px]" />
            </button>
            <div className="border-l-4 border-[#F59E0B] pl-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[#888888] uppercase tracking-widest mb-1">
                <span>Overview</span>
                <ChevronRight size={14} className="stroke-[3px] text-[#F59E0B]" />
                <span className="text-white">Dashboard</span>
              </div>
              <h2 className="text-2xl font-black uppercase tracking-wide">Command Center</h2>
            </div>
          </div>
          <button className="hidden sm:flex items-center gap-2 bg-[#F59E0B] text-black px-6 py-3 font-black uppercase tracking-widest hover:bg-yellow-400 transition-colors">
            <UserPlus size={20} className="stroke-[3px]" />
            New Member
          </button>
        </header>

        {/* Content Body */}
        <div className="flex-1 p-6 md:p-10 space-y-10">
          
          {/* Stats Row */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { label: "Total Members", value: "247", icon: Users },
              { label: "Active Today", value: "18", icon: Activity },
              { label: "Revenue (MTD)", value: "₦48,200", icon: CreditCard },
              { label: "Expiring", value: "12", icon: AlertTriangle },
            ].map((stat, i) => (
              <div key={i} className={`bg-black border-l-[4px] border-[#F59E0B] p-6 flex flex-col justify-between ${stat.alert ? 'border-[#EF4444]' : ''}`}>
                <div className="flex justify-between items-start mb-4">
                  <h3 className="text-xs font-bold text-[#888888] uppercase tracking-widest w-2/3">{stat.label}</h3>
                  <stat.icon size={24} className={stat.alert ? 'text-[#EF4444]' : 'text-[#F59E0B]'} strokeWidth={2.5} />
                </div>
                <div className={`text-4xl lg:text-5xl font-black ${stat.alert ? 'text-[#EF4444]' : 'text-[#F59E0B]'}`}>
                  {stat.value}
                </div>
              </div>
            ))}
          </section>

          {/* Member List */}
          <section>
            <div className="flex items-center justify-between mb-6 border-b-2 border-[#F59E0B] pb-2">
              <h3 className="text-xl font-black uppercase tracking-widest text-white">Recent Activity</h3>
              <button className="text-xs font-bold text-[#F59E0B] uppercase tracking-widest hover:text-white transition-colors">View All</button>
            </div>
            
            <div className="flex flex-col gap-3">
              {[
                { name: "Marcus Johnson", id: "MEM-0892", plan: "Pro Annual", status: "Active", time: "10 mins ago", active: true },
                { name: "Sarah Williams", id: "MEM-0914", plan: "Basic Monthly", status: "Active", time: "45 mins ago" },
                { name: "David Chen", id: "MEM-0733", plan: "Student", status: "Expiring", time: "2 hours ago", expiring: true },
                { name: "Elena Rodriguez", id: "MEM-1042", plan: "Pro Annual", status: "Active", time: "5 hours ago" },
              ].map((member, i) => (
                <div key={i} className={`flex items-center justify-between p-4 bg-[#0a0a0a] transition-all cursor-pointer ${member.active ? 'border-l-4 border-l-[#F59E0B] bg-[#111111]' : 'border-l-4 border-l-transparent hover:border-l-[#F59E0B] hover:bg-[#111111]'}`}>
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 bg-black flex items-center justify-center font-black text-lg ring-1 ring-[#333333] ${member.active ? 'text-[#F59E0B]' : 'text-[#888888]'}`}>
                      {member.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div>
                      <div className="font-bold text-white uppercase tracking-wider">{member.name}</div>
                      <div className="text-xs font-bold text-[#888888] uppercase tracking-widest">{member.id} • {member.plan}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="hidden md:block text-xs font-bold text-[#666666] uppercase tracking-widest">{member.time}</div>
                    {member.expiring ? (
                      <div className="bg-[#EF4444] text-black px-3 py-1 text-xs font-black uppercase tracking-widest">
                        Expiring
                      </div>
                    ) : (
                      <div className="bg-[#F59E0B] text-black px-3 py-1 text-xs font-black uppercase tracking-widest">
                        Active
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Bottom Actions */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-6 pb-12">
            <button className="flex items-center justify-center gap-2 border-2 border-[#F59E0B] text-[#F59E0B] py-4 font-black uppercase tracking-widest hover:bg-[#F59E0B] hover:text-black transition-colors">
              Check-In Member
            </button>
            <button className="flex items-center justify-center gap-2 border-2 border-[#F59E0B] text-[#F59E0B] py-4 font-black uppercase tracking-widest hover:bg-[#F59E0B] hover:text-black transition-colors">
              Process Payment
            </button>
            <button className="flex items-center justify-center gap-2 border-2 border-[#F59E0B] text-[#F59E0B] py-4 font-black uppercase tracking-widest hover:bg-[#F59E0B] hover:text-black transition-colors">
              Generate Report
            </button>
          </section>

        </div>
      </main>
    </div>
  );
}
