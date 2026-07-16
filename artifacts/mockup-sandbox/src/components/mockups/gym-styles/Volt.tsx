import React from "react";
import { 
  LayoutDashboard, 
  Users, 
  Key, 
  Wallet, 
  Settings, 
  Plus, 
  RefreshCw, 
  Download, 
  Bell,
  Search,
  MoreVertical
} from "lucide-react";

export function Volt() {
  const navItems = [
    { icon: LayoutDashboard, label: "Dashboard", active: true },
    { icon: Users, label: "Members", active: false },
    { icon: Key, label: "Access Control", active: false },
    { icon: Wallet, label: "Finance", active: false },
    { icon: Settings, label: "Settings", active: false },
  ];

  const stats = [
    { label: "Total Members", value: "247", color: "text-[#EAB308]" },
    { label: "Active Today", value: "18", color: "text-white" },
    { label: "Revenue", value: "₦48,200", color: "text-[#EAB308]" },
    { label: "Expiring Soon", value: "12", color: "text-amber-500" },
  ];

  const recentMembers = [
    { name: "John Doe", id: "MEM-001", plan: "Pro Monthly", joined: "Oct 12, 2023", status: "Active" },
    { name: "Sarah Smith", id: "MEM-002", plan: "Basic Annual", joined: "Nov 05, 2023", status: "Active" },
    { name: "Michael Johnson", id: "MEM-003", plan: "Pro Monthly", joined: "Sep 20, 2023", status: "Expired" },
    { name: "Emily Davis", id: "MEM-004", plan: "Student Pass", joined: "Jan 15, 2024", status: "Active" },
    { name: "David Wilson", id: "MEM-005", plan: "Pro Annual", joined: "Aug 10, 2023", status: "Expired" },
  ];

  return (
    <div className="min-h-screen bg-[#000000] text-white font-sans flex overflow-hidden">
      {/* Sidebar */}
      <aside className="w-[240px] fixed inset-y-0 left-0 border-r border-[#1a1a1a] bg-[#000000] flex flex-col">
        <div className="h-20 flex items-center px-6">
          <div className="text-[#EAB308] font-black tracking-tight text-2xl flex items-center gap-2">
            <div className="w-8 h-8 bg-[#EAB308] rounded flex items-center justify-center text-black font-bold">
              D
            </div>
            Deffizzy
          </div>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1">
          {navItems.map((item, idx) => {
            const Icon = item.icon;
            return (
              <a
                key={idx}
                href="#"
                className={`flex items-center gap-3 px-4 py-3 rounded-md transition-colors text-sm font-medium ${
                  item.active
                    ? "bg-[#EAB308] text-black"
                    : "text-[#555555] hover:text-white hover:bg-[#0a0a0a]"
                }`}
              >
                <Icon size={18} />
                {item.label}
              </a>
            );
          })}
        </nav>

        <div className="p-6 border-t border-[#1a1a1a]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1a1a1a] flex items-center justify-center border border-[#333]">
              <span className="text-sm font-medium text-white">AD</span>
            </div>
            <div>
              <p className="text-sm font-medium text-white">Admin User</p>
              <p className="text-xs text-[#555]">admin@deffizzy.com</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="ml-[240px] flex-1 h-screen overflow-y-auto">
        <div className="max-w-6xl mx-auto p-8">
          {/* Header */}
          <header className="flex items-end justify-between mb-10">
            <div>
              <p className="text-[#555] text-sm mb-1 font-medium tracking-wide">
                TUESDAY, OCT 24
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-white">
                Dashboard
              </h1>
            </div>
            <div className="flex items-center gap-4">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555]" />
                <input 
                  type="text" 
                  placeholder="Search members..." 
                  className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-md py-2 pl-9 pr-4 text-sm text-white focus:outline-none focus:border-[#EAB308] transition-colors w-64"
                />
              </div>
              <button className="bg-[#EAB308] text-black px-4 py-2 rounded-md font-medium text-sm flex items-center gap-2 hover:bg-[#dca506] transition-colors">
                <Plus size={16} />
                Add Member
              </button>
            </div>
          </header>

          {/* Quick Actions */}
          <div className="flex items-center gap-3 mb-8">
            <button className="border border-[#EAB308] text-[#EAB308] px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 hover:bg-[#EAB308] hover:text-black transition-colors">
              <RefreshCw size={16} />
              Sync Device
            </button>
            <button className="border border-[#EAB308] text-[#EAB308] px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 hover:bg-[#EAB308] hover:text-black transition-colors">
              <Download size={16} />
              Export CSV
            </button>
            <button className="border border-[#EAB308] text-[#EAB308] px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 hover:bg-[#EAB308] hover:text-black transition-colors">
              <Bell size={16} />
              Send Reminders
            </button>
          </div>

          {/* Stats Row */}
          <div className="grid grid-cols-4 gap-6 mb-10">
            {stats.map((stat, idx) => (
              <div 
                key={idx} 
                className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl p-6"
              >
                <h3 className="text-[#555] text-sm font-medium mb-2">{stat.label}</h3>
                <p className={`text-4xl font-bold tracking-tight ${stat.color}`}>
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          {/* Recent Members */}
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold tracking-tight text-white">Recent Members</h2>
              <a href="#" className="text-[#EAB308] text-sm hover:underline">View All</a>
            </div>
            
            <div className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1a1a1a]">
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider">Member</th>
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider">ID</th>
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider">Plan</th>
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider">Joined</th>
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider">Status</th>
                    <th className="px-6 py-4 text-xs font-medium text-[#555] uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {recentMembers.map((member, idx) => (
                    <tr 
                      key={idx} 
                      className={`border-b border-[#1a1a1a] last:border-0 ${idx % 2 === 0 ? 'bg-[#000000]' : 'bg-[#0a0a0a]'}`}
                    >
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-white">
                        {member.name}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-[#888]">
                        {member.id}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-[#888]">
                        {member.plan}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-[#888]">
                        {member.joined}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {member.status === "Active" ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#EAB308]/10 text-[#EAB308] border border-[#EAB308]/20">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#1a1a1a] text-[#888] border border-[#333]">
                            Expired
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <button className="text-[#555] hover:text-white transition-colors">
                          <MoreVertical size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
