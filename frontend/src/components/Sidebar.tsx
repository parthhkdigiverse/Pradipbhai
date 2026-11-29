import { useState, useEffect } from 'react';
import { 
  LayoutDashboard, 
  Briefcase,
  Users,
  Handshake,
  Megaphone,
  MessageSquare,
  LineChart,
  Shield,
  ChevronDown,
  Search,
  X,
  Settings,
  FileText
} from 'lucide-react';

import { useData } from '../context/DataContext';

export function Sidebar({
  currentPage,
  setCurrentPage,
  isCollapsed,
  setIsCollapsed,
  isMobileOpen = false,
  setIsMobileOpen,
}: {
  currentPage: string;
  setCurrentPage: (page: string) => void;
  isCollapsed?: boolean;
  setIsCollapsed?: (val: boolean | ((prev: boolean) => boolean)) => void;
  isMobileOpen?: boolean;
  setIsMobileOpen?: (val: boolean | ((prev: boolean) => boolean)) => void;
}) {
  const { currentUserRole, hasTabPermission, unreadChatCount } = useData();

  const [isHovered, setIsHovered] = useState(false);
  const effectiveIsCollapsed = Boolean(isCollapsed && !isHovered && !isMobileOpen);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileOpen?.(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen, setIsMobileOpen]);

  const navigateTo = (pageKey: string) => {
    setCurrentPage(pageKey);
    setIsMobileOpen?.(false);
  };
  
  // State for collapsible menus
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({
    dashboard: false,
    jobs: false,
    employees: false,
    sales: false,
    social: false,
    finance: false,
    security: false,
  });

  const toggleMenu = (menu: string) => {
    setOpenMenus(prev => {
      // Create a state where all are closed
      const newState: Record<string, boolean> = {
        dashboard: false,
        jobs: false,
        employees: false,
        sales: false,
        social: false,
        finance: false,
        security: false,
      };
      
      // If the clicked menu wasn't already open, open it
      if (!prev[menu]) {
        newState[menu] = true;
      }
      
      return newState;
    });
  };

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  
  const allItems: { name: string; group: string; key: string; keywords?: string }[] = [
    { name: 'Dashboard', group: 'Main', key: 'dashboard' },
    { name: 'Projects', group: 'Production', key: 'projects' },
    { name: 'Jobs', group: 'Production', key: 'jobs' },
    { name: 'Product', group: 'Production', key: 'catalog', keywords: 'catalog products' },
    { name: 'Vendors', group: 'Production', key: 'vendors' },
    { name: 'Staff', group: 'HR', key: 'staff' },
    { name: 'Attendance', group: 'HR', key: 'attendance' },
    { name: 'Work Logs', group: 'HR', key: 'worklogs' },
    { name: 'Daily Progress', group: 'HR', key: 'daily-progress' },
    { name: 'Employee of the Month', group: 'HR', key: 'employee-of-month' },
    { name: 'Payroll', group: 'HR', key: 'payroll' },
    { name: 'Leaves', group: 'HR', key: 'leaves' },
    { name: 'Holidays', group: 'HR', key: 'holidays' },
    { name: 'Clients', group: 'Sales', key: 'clients' },
    { name: 'Leads', group: 'Sales', key: 'leads' },
    { name: 'Invoices', group: 'Finance', key: 'invoices' },
    { name: 'Social Media', group: 'Main', key: 'social' },
    { name: 'Chat', group: 'Main', key: 'chat' },
    { name: 'Reports', group: 'Main', key: 'reports' },
    { name: 'Roles & Permissions', group: 'Security', key: 'permissions', keywords: 'security permissions' },
    { name: 'Restrictions', group: 'Security', key: 'restrictions', keywords: 'security ip geo time' },
    { name: 'Settings', group: 'Main', key: 'settings' },
    { name: 'Profile', group: 'Account', key: 'profile' },
  ];

  const q = searchQuery.trim().toLowerCase();
  const suggestions = q
    ? allItems.filter((item) => {
        const allowed = item.key === 'profile' || hasTabPermission(currentUserRole, item.key);
        if (!allowed) return false;
        return (
          item.name.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          Boolean(item.keywords && item.keywords.toLowerCase().includes(q))
        );
      })
    : [];

  return (
    <>
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-40 md:hidden animate-in fade-in duration-150"
          onClick={() => setIsMobileOpen?.(false)}
          aria-hidden="true"
        />
      )}
      <aside
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`flex-shrink-0 glass-panel border-r border-white/40 flex flex-col h-screen fixed top-0 left-0 overflow-y-auto z-50 custom-scrollbar shadow-[4px_0_24px_rgba(0,0,0,0.02)] transition-all duration-300 w-64 ${
          effectiveIsCollapsed ? 'md:w-20' : 'md:w-64'
        } ${isMobileOpen ? 'translate-x-0 bg-white/95' : '-translate-x-full md:translate-x-0'}`}
      >
        {/* Logo */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-white/40 flex-shrink-0 sticky top-0 backdrop-blur-xl bg-white/40 z-10 overflow-hidden">
          {effectiveIsCollapsed ? (
            <div className="w-full flex items-center justify-center">
              <img 
                src="/alpha-icon.png" 
                alt="Alpha Creative" 
                className="w-8 h-8 object-contain transition-transform duration-300 hover:scale-110" 
              />
            </div>
          ) : (
            <div className="flex items-center px-2 py-1">
              <img 
                src="/alpha-logo.png" 
                alt="Alpha Creative Hub" 
                className="h-10 w-auto max-w-[180px] object-contain transition-all duration-300" 
              />
            </div>
          )}
          {isMobileOpen && (
            <button
              type="button"
              onClick={() => setIsMobileOpen?.(false)}
              className="md:hidden p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/60 rounded-lg transition-colors"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

      <div className="p-4 flex-1 flex flex-col overflow-y-auto custom-scrollbar">
        
        {/* Search Bar */}
        <div className="mb-6 relative z-50">
          {effectiveIsCollapsed ? (
            <div className="w-full flex justify-center py-2 text-gray-500 cursor-pointer hover:text-gray-900 transition-colors" onClick={() => setIsCollapsed?.(false)} title="Search">
              <Search className="w-5 h-5" />
            </div>
          ) : (
            <>
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input 
                type="text" 
                placeholder="Search..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-10 py-2 glass-input rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-500"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-800 transition-colors focus:outline-none"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              
              {searchQuery && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white/90 backdrop-blur-xl shadow-lg rounded-xl overflow-hidden py-1 z-[100] border border-gray-200">
                  {suggestions.length > 0 ? (
                    suggestions.map((item) => (
                      <button
                        key={item.key}
                        onClick={() => {
                          navigateTo(item.key);
                          setSearchQuery('');
                        }}
                        className="flex flex-col px-3 py-2 hover:bg-gray-100 transition-colors text-left w-full"
                      >
                        <span className="text-sm font-medium text-gray-800">{item.name}</span>
                        <span className="text-[10px] text-gray-500">{item.group}</span>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-sm text-gray-500">No matches found</div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="space-y-1">
          
          {/* Dashboard */}
          {hasTabPermission(currentUserRole, 'dashboard') && (
            <button 
              onClick={() => navigateTo('dashboard')}
              title={effectiveIsCollapsed ? 'Dashboard' : undefined}
              className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'} rounded-xl text-sm transition-all ${
                currentPage === 'dashboard' ? 'bg-white/60 text-primary font-semibold shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-white/80' : 'text-gray-600 hover:bg-white/40 hover:text-gray-900'
              }`}
            >
              <LayoutDashboard className="w-5 h-5 flex-shrink-0" />
              <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Dashboard</span>
            </button>
          )}

          {/* Job & Production Management */}
          {(hasTabPermission(currentUserRole, 'projects') || hasTabPermission(currentUserRole, 'jobs') || hasTabPermission(currentUserRole, 'catalog') || hasTabPermission(currentUserRole, 'vendors')) && (
            <div>
              <button 
                onClick={() => {
                  if (effectiveIsCollapsed) {
                    setIsCollapsed?.(false);
                    setOpenMenus(prev => ({ ...prev, jobs: true }));
                  } else {
                    toggleMenu('jobs');
                  }
                }}
                title={effectiveIsCollapsed ? 'Production' : undefined}
                className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'} rounded-xl text-sm text-gray-600 hover:bg-white/40 hover:text-gray-900 transition-all mt-2`}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Briefcase className="w-5 h-5 flex-shrink-0" />
                  <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Production</span>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-all duration-300 ${openMenus.jobs ? 'rotate-180' : ''} ${effectiveIsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[16px] opacity-100'}`} />
              </button>
              <div className={`pl-9 space-y-1 mt-1 overflow-hidden transition-all duration-300 ${!effectiveIsCollapsed && openMenus.jobs ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
                  {hasTabPermission(currentUserRole, 'projects') && (
                    <button onClick={() => navigateTo('projects')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'projects' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Projects
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'jobs') && (
                    <button onClick={() => navigateTo('jobs')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'jobs' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Jobs
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'catalog') && (
                    <button onClick={() => navigateTo('catalog')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'catalog' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Product
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'vendors') && (
                    <button onClick={() => navigateTo('vendors')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'vendors' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Vendors
                    </button>
                  )}
                </div>
            </div>
          )}

          {/* HR Management */}
          {(hasTabPermission(currentUserRole, 'staff') || hasTabPermission(currentUserRole, 'attendance') || hasTabPermission(currentUserRole, 'worklogs') || hasTabPermission(currentUserRole, 'daily-progress') || hasTabPermission(currentUserRole, 'employee-of-month') || hasTabPermission(currentUserRole, 'payroll') || hasTabPermission(currentUserRole, 'leaves') || hasTabPermission(currentUserRole, 'holidays')) && (
            <div>
              <button 
                onClick={() => {
                  if (effectiveIsCollapsed) {
                    setIsCollapsed?.(false);
                    setOpenMenus(prev => ({ ...prev, hr: true }));
                  } else {
                    toggleMenu('hr');
                  }
                }}
                title={effectiveIsCollapsed ? 'HR' : undefined}
                className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'} rounded-xl text-sm text-gray-600 hover:bg-white/40 hover:text-gray-900 transition-all mt-2`}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Users className="w-5 h-5 flex-shrink-0" />
                  <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>HR</span>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-all duration-300 ${openMenus.hr ? 'rotate-180' : ''} ${effectiveIsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[16px] opacity-100'}`} />
              </button>
              <div className={`pl-9 space-y-1 mt-1 overflow-hidden transition-all duration-300 ${!effectiveIsCollapsed && openMenus.hr ? 'max-h-[500px] opacity-100' : 'max-h-0 opacity-0'}`}>
                  {hasTabPermission(currentUserRole, 'staff') && (
                    <button onClick={() => navigateTo('staff')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'staff' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Staff
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'attendance') && (
                    <button onClick={() => navigateTo('attendance')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'attendance' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Attendance
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'worklogs') && (
                    <button onClick={() => navigateTo('worklogs')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'worklogs' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Work Logs
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'daily-progress') && (
                    <button onClick={() => navigateTo('daily-progress')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'daily-progress' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Daily Progress
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'employee-of-month') && (
                    <button onClick={() => navigateTo('employee-of-month')} className={`w-full text-left flex items-center justify-between px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'employee-of-month' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      <span className="truncate">Employee of the Month</span>
                      <span className="text-xs">🏆</span>
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'payroll') && (
                    <button onClick={() => navigateTo('payroll')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'payroll' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Payroll
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'leaves') && (
                    <button onClick={() => navigateTo('leaves')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'leaves' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Leaves
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'holidays') && (
                    <button onClick={() => navigateTo('holidays')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'holidays' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Holidays
                    </button>
                  )}
                </div>
            </div>
          )}

          {/* Sales & Client Management */}
          {(hasTabPermission(currentUserRole, 'clients') || hasTabPermission(currentUserRole, 'leads')) && (
            <div>
              <button 
                onClick={() => {
                  if (effectiveIsCollapsed) {
                    setIsCollapsed?.(false);
                    setOpenMenus(prev => ({ ...prev, sales: true }));
                  } else {
                    toggleMenu('sales');
                  }
                }}
                title={effectiveIsCollapsed ? 'Sales' : undefined}
                className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'} rounded-xl text-sm text-gray-600 hover:bg-white/40 hover:text-gray-900 transition-all mt-2`}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Handshake className="w-5 h-5 flex-shrink-0" />
                  <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Sales</span>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-all duration-300 ${openMenus.sales ? 'rotate-180' : ''} ${effectiveIsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[16px] opacity-100'}`} />
              </button>
              <div className={`pl-9 space-y-1 mt-1 overflow-hidden transition-all duration-300 ${!effectiveIsCollapsed && openMenus.sales ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
                  {hasTabPermission(currentUserRole, 'clients') && (
                    <button onClick={() => navigateTo('clients')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'clients' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Clients
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'leads') && (
                    <button onClick={() => navigateTo('leads')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'leads' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Leads
                    </button>
                  )}
                </div>
            </div>
          )}

          {/* Social Media Management */}
          {hasTabPermission(currentUserRole, 'social') && (
            <button onClick={() => navigateTo('social')} title={effectiveIsCollapsed ? 'Social Media' : undefined} className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'} rounded-xl text-sm transition-all mt-2 ${currentPage === 'social' ? 'bg-white/60 text-primary font-semibold shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-white/80' : 'text-gray-600 hover:bg-white/40 hover:text-gray-900'}`}>
              <Megaphone className="w-5 h-5 flex-shrink-0" />
              <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Social Media</span>
            </button>
          )}

          {/* Finance Management */}
          {hasTabPermission(currentUserRole, 'invoices') && (
            <div>
              <button 
                onClick={() => {
                  if (effectiveIsCollapsed) {
                    setIsCollapsed?.(false);
                    setOpenMenus(prev => ({ ...prev, finance: true }));
                  } else {
                    toggleMenu('finance');
                  }
                }}
                title={effectiveIsCollapsed ? 'Finance' : undefined}
                className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'} rounded-xl text-sm text-gray-600 hover:bg-white/40 hover:text-gray-900 transition-all mt-2`}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <FileText className="w-5 h-5 flex-shrink-0" />
                  <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Finance</span>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-all duration-300 ${openMenus.finance ? 'rotate-180' : ''} ${effectiveIsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[16px] opacity-100'}`} />
              </button>
              <div className={`pl-9 space-y-1 mt-1 overflow-hidden transition-all duration-300 ${!effectiveIsCollapsed && openMenus.finance ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
                  <button onClick={() => navigateTo('invoices')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'invoices' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                    Invoices
                  </button>
                </div>
            </div>
          )}

          {/* Independent Items */}
          {hasTabPermission(currentUserRole, 'chat') && (
            <button 
              onClick={() => navigateTo('chat')} 
              title={effectiveIsCollapsed ? (unreadChatCount > 0 ? `Chat (${unreadChatCount} new)` : 'Chat') : undefined} 
              className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'} rounded-xl text-sm transition-all mt-2 relative ${currentPage === 'chat' ? 'bg-white/60 text-primary font-semibold shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-white/80' : 'text-gray-600 hover:bg-white/40 hover:text-gray-900'}`}
            >
              <div className="relative">
                <MessageSquare className="w-5 h-5 flex-shrink-0" />
                {unreadChatCount > 0 && effectiveIsCollapsed && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-rose-500 rounded-full border border-white animate-pulse"></span>
                )}
              </div>
              <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Chat</span>
              {unreadChatCount > 0 && !effectiveIsCollapsed && (
                <span className="ml-auto px-1.5 py-0.2 bg-rose-500 text-white rounded-full text-[10px] font-bold shadow-xs animate-pulse">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
          )}

          {hasTabPermission(currentUserRole, 'reports') && (
            <button onClick={() => navigateTo('reports')} title={effectiveIsCollapsed ? 'Reports' : undefined} className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'} rounded-xl text-sm transition-all mt-2 ${currentPage === 'reports' ? 'bg-white/60 text-primary font-semibold shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-white/80' : 'text-gray-600 hover:bg-white/40 hover:text-gray-900'}`}>
              <LineChart className="w-5 h-5 flex-shrink-0" />
              <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Reports</span>
            </button>
          )}

          {/* Security Management */}
          {hasTabPermission(currentUserRole, 'security') && (
            <div>
              <button 
                onClick={() => {
                  if (effectiveIsCollapsed) {
                    setIsCollapsed?.(false);
                    setOpenMenus(prev => ({ ...prev, security: true }));
                  } else {
                    toggleMenu('security');
                  }
                }}
                title={effectiveIsCollapsed ? 'Security' : undefined}
                className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'} rounded-xl text-sm text-gray-600 hover:bg-white/40 hover:text-gray-900 transition-all mt-2`}
              >
                <div className="flex items-center gap-3 overflow-hidden">
                  <Shield className="w-5 h-5 flex-shrink-0" />
                  <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Security</span>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-all duration-300 ${openMenus.security ? 'rotate-180' : ''} ${effectiveIsCollapsed ? 'max-w-0 opacity-0 ml-0' : 'max-w-[16px] opacity-100'}`} />
              </button>
              <div className={`pl-9 space-y-1 mt-1 overflow-hidden transition-all duration-300 ${!effectiveIsCollapsed && openMenus.security ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0'}`}>
                  {hasTabPermission(currentUserRole, 'permissions') && (
                    <button onClick={() => navigateTo('permissions')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'permissions' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Roles & Permissions
                    </button>
                  )}
                  {hasTabPermission(currentUserRole, 'restrictions') && (
                    <button onClick={() => navigateTo('restrictions')} className={`w-full text-left block px-3 py-2 text-sm relative truncate rounded-lg transition-colors ${currentPage === 'restrictions' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-500 hover:text-gray-900 hover:bg-white/30'}`}>
                      Restrictions
                    </button>
                  )}
                </div>
            </div>
          )}

          {hasTabPermission(currentUserRole, 'settings') && (
            <button onClick={() => navigateTo('settings')} title={effectiveIsCollapsed ? 'Settings' : undefined} className={`w-full flex items-center ${effectiveIsCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2.5'} rounded-xl text-sm transition-all mt-2 ${currentPage === 'settings' ? 'bg-white/60 text-primary font-semibold' : 'text-gray-600 hover:bg-white/40 hover:text-gray-900'}`}>
              <Settings className="w-5 h-5 flex-shrink-0" />
              <span className={`truncate transition-all duration-300 overflow-hidden ${effectiveIsCollapsed ? 'max-w-0 opacity-0' : 'max-w-[200px] opacity-100'}`}>Settings</span>
            </button>
          )}

        </div>
        
      </div>
    </aside>
    </>
  );
}
