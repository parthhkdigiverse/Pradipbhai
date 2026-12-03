import { useState, useMemo, useEffect, Fragment } from 'react';
import { 
  Users, Target, Search, MoreHorizontal, Phone, Mail,
  Calendar, Plus, Flame, IndianRupee, TrendingUp, Edit, X, Trash2, Check,
  ChevronDown, ChevronUp, Clock, History, FilterX, Settings2, Tag
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { useData } from '../context/DataContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/dateFormatter';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';
import { Pagination } from './Pagination';

const DEFAULT_CATEGORIES = ['Hot Lead', 'Warm Lead', 'Cold Lead'];

export function LeadsPage() {
  const { dateFormat } = useSettings();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { leads, addLead, updateLead, deleteLead, convertLeadToClient, currentUser, currentUserRole, hasPermission } = useData();
  const canCreateEditLeads = hasPermission(currentUserRole, 'Create/Edit Leads');
  const canDeleteLeads = hasPermission(currentUserRole, 'Delete Leads');
  const [searchTerm, setSearchTerm] = useState('');
  
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterSource, setFilterSource] = useState('All');
  const [filterPriority, setFilterPriority] = useState('All');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterHot, setFilterHot] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterCategory, filterSource, filterPriority, filterDateFrom, filterDateTo, filterHot]);

  // Dynamic Lead Categories
  const [leadCategories, setLeadCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_lead_categories');
      return saved ? JSON.parse(saved) : DEFAULT_CATEGORIES;
    } catch { return DEFAULT_CATEGORIES; }
  });
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');

  useEffect(() => {
    localStorage.setItem('app_lead_categories', JSON.stringify(leadCategories));
  }, [leadCategories]);

  const handleAddCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed || leadCategories.includes(trimmed)) return;
    setLeadCategories(prev => [...prev, trimmed]);
    setNewCategoryInput('');
  };

  const handleDeleteCategory = (cat: string) => {
    const usedByLeads = leads.some(l => l.category === cat);
    if (usedByLeads) {
      toast.warning(`Cannot delete "${cat}" — ${leads.filter(l => l.category === cat).length} lead(s) are assigned to this category. Reassign them first.`);
      return;
    }
    setLeadCategories(prev => prev.filter(c => c !== cat));
  };

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setFilterCategory('All');
    setFilterSource('All');
    setFilterPriority('All');
    setFilterDateFrom('');
    setFilterDateTo('');
    setFilterHot(false);
  };

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);

  // Inline Row Edit State
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editRowData, setEditRowData] = useState<any>(null);

  // Expandable Row State
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  // Expandable Category State
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const handleStartInlineEdit = (lead: any) => {
    setEditingRowId(lead.id);
    setEditRowData({
      ...lead,
      company: lead.company || '',
      contact: lead.contact || '',
      email: lead.email || '',
      phone: lead.phone || '',
      source: lead.source || '',
      status: lead.status === 'New' ? 'Lead' : (lead.status || 'Lead'),
    });
    setOpenMenuId(null);
  };

  const handleSaveInlineEdit = async () => {
    if (editingRowId && editRowData) {
      if (editRowData.followUpDate && editRowData.followUpDate > todayStr) {
        toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
        return;
      }
      // Find the original lead to see if status changed
      const originalLead = leads.find(l => l.id === editingRowId);
      
      const updatedLead: any = { ...editRowData };
      if (editRowData.followUpDate || editRowData.followUpNote) {
        updatedLead.followUps = [
          { date: editRowData.followUpDate || todayStr, note: editRowData.followUpNote || '' },
          ...(originalLead?.followUps || [])
        ];
        delete updatedLead.followUpDate;
        delete updatedLead.followUpNote;
      }

      try {
        await updateLead(editingRowId, updatedLead);
      } catch (err: any) {
        toast.error(err?.message || 'Failed to update lead.');
        return;
      }

      // Call convertLeadToClient only when transitioning into 'Client Won'
      if (originalLead && originalLead.status !== 'Client Won' && editRowData.status === 'Client Won') {
        convertLeadToClient({ ...originalLead, ...editRowData });
      }
    }
    setEditingRowId(null);
    setEditRowData(null);
  };

  const handleCancelInlineEdit = () => {
    setEditingRowId(null);
    setEditRowData(null);
  };

  const [formData, setFormData] = useState({
    company: '',
    contact: '',
    email: '',
    phone: '',
    source: '',
    category: 'Warm Lead',
    status: 'Lead',
    expectedIncome: '',
    isHot: false,
    followUpDate: '',
    followUpNote: ''
  });

  // Action Menu State
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const resetForm = () => {
    setFormData({
      company: '',
      contact: '',
      email: '',
      phone: '',
      source: '',
      category: 'Warm Lead',
      status: 'Lead',
      expectedIncome: '',
      isHot: false,
      followUpDate: '',
      followUpNote: ''
    });
    setEditingLeadId(null);
  };

  const toggleHotLead = async (id: string) => {
    if (!canCreateEditLeads) return;
    const lead = leads.find(l => l.id === id);
    if (lead) {
      try {
        await updateLead(id, { isHot: !lead.isHot });
      } catch (err: any) {
        toast.error(err?.message || 'Failed to update hot lead status.');
      }
    }
  };

  const handleOpenModal = (leadId: string | null = null) => {
    if (leadId) {
      const lead = leads.find(l => l.id === leadId);
      if (lead) {
        setFormData({
          company: lead.company || '',
          contact: lead.contact || '',
          email: lead.email || '',
          phone: lead.phone || '',
          source: lead.source || '',
          category: lead.category || 'Warm Lead',
          status: lead.status === 'New' ? 'Lead' : (lead.status || 'Lead'),
          expectedIncome: lead.expectedIncome !== undefined && lead.expectedIncome !== null ? String(lead.expectedIncome) : '',
          isHot: Boolean(lead.isHot),
          followUpDate: '',
          followUpNote: ''
        });
        setEditingLeadId(leadId);
      }
    } else {
      resetForm();
    }
    setIsModalOpen(true);
    setOpenMenuId(null);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    resetForm();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isModalOpen) handleCloseModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.followUpDate && formData.followUpDate > todayStr) {
      toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
      return;
    }
    try {
      if (editingLeadId) {
        const originalLead = leads.find(l => l.id === editingLeadId);
        const updatedData: any = { ...formData };
        if (formData.followUpDate || formData.followUpNote) {
          updatedData.followUps = [
            { date: formData.followUpDate || todayStr, note: formData.followUpNote || '' },
            ...(originalLead?.followUps || [])
          ];
        }
        delete updatedData.followUpDate;
        delete updatedData.followUpNote;

        await updateLead(editingLeadId, updatedData);

        if (originalLead && originalLead.status !== 'Client Won' && formData.status === 'Client Won') {
          convertLeadToClient({ ...originalLead, ...formData });
        }
      } else {
        const newLead: any = {
          ...formData,
          id: `lead-${Date.now()}`,
          priority: formData.isHot ? 'High' : 'Medium',
          createdByUserName: currentUser?.name || 'Admin',
          date: todayStr,
          followUps: formData.followUpDate || formData.followUpNote ? [{ date: formData.followUpDate || todayStr, note: formData.followUpNote || '' }] : []
        };
        delete newLead.followUpDate;
        delete newLead.followUpNote;
        await addLead(newLead);

        if (formData.status === 'Client Won') {
          convertLeadToClient(newLead);
        }
      }
      handleCloseModal();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save lead.');
    }
  };

  const handleDeleteLead = async (id: string) => {
    const lead = leads.find(l => l.id === id);
    const label = lead?.company || lead?.contact || 'this lead';
    const ok = await confirm({
      title: 'Delete Lead',
      message: `Are you sure you want to delete "${label}"? This action cannot be undone.`,
      variant: 'danger',
      confirmText: 'Delete Lead'
    });
    if (!ok) return;
    try {
      await deleteLead(id);
      setOpenMenuId(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete lead.');
    }
  };

  // Filtering Logic
  const hotLeadsCount = useMemo(() => leads.filter(l => l.isHot).length, [leads]);

  const filteredLeads = useMemo(() => {
    return leads.filter(lead => {
      // 1. Hot filter
      if (filterHot && !lead.isHot) return false;

      // 2. Search Filter (null-safe)
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch = 
        (lead.company || '').toLowerCase().includes(searchLower) ||
        (lead.contact || '').toLowerCase().includes(searchLower) ||
        (lead.email || '').toLowerCase().includes(searchLower) ||
        (lead.phone || '').toLowerCase().includes(searchLower) ||
        (lead.source && lead.source.toLowerCase().includes(searchLower)) ||
        (lead.category && lead.category.toLowerCase().includes(searchLower)) ||
        (lead.status && lead.status.toLowerCase().includes(searchLower)) ||
        (lead.priority && lead.priority.toLowerCase().includes(searchLower)) ||
        (lead.expectedIncome !== undefined && lead.expectedIncome !== null && lead.expectedIncome.toString().includes(searchLower));

      if (!matchesSearch) return false;

      // 3. Master Filters
      if (filterStatus !== 'All' && lead.status !== filterStatus) return false;
      if (filterCategory !== 'All' && lead.category !== filterCategory) return false;
      if (filterSource !== 'All' && lead.source !== filterSource) return false;
      if (filterPriority !== 'All' && lead.priority !== filterPriority) return false;
      
      if (filterDateFrom && lead.date && new Date(lead.date) < new Date(filterDateFrom)) return false;
      if (filterDateTo && lead.date && new Date(lead.date) > new Date(filterDateTo)) return false;

      return true;
    });
  }, [leads, searchTerm, filterStatus, filterCategory, filterSource, filterPriority, filterDateFrom, filterDateTo, filterHot]);

  const paginatedLeads = useMemo(() => {
    return filteredLeads.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  }, [filteredLeads, currentPage, itemsPerPage]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredLeads.length / itemsPerPage));
    if (currentPage > maxPage) {
      setCurrentPage(maxPage);
    }
  }, [filteredLeads.length, itemsPerPage, currentPage]);

  const groupedLeads = useMemo(() => {
    const groups: Record<string, any[]> = {};
    paginatedLeads.forEach(lead => {
      if (!groups[lead.category]) groups[lead.category] = [];
      groups[lead.category].push(lead);
    });
    // Sort by user-defined category order
    return Object.entries(groups).sort((a, b) => {
       const idxA = leadCategories.indexOf(a[0]);
       const idxB = leadCategories.indexOf(b[0]);
       return (idxA !== -1 ? idxA : 99) - (idxB !== -1 ? idxB : 99);
    });
  }, [paginatedLeads, leadCategories]);

  const toggleCategory = (category: string) => {
    setExpandedCategories(prev => ({ ...prev, [category]: prev[category] === false ? true : false }));
  };

  // Dynamic Stats
  const dynamicStats = useMemo(() => {
    const target = 50000;
    const revenue = leads
      .filter(l => l.status === 'Client Won')
      .reduce((sum, l) => sum + (parseFloat(l.expectedIncome) || 0), 0);
    
    const activeCount = leads.filter(l => l.status !== 'Client Won' && l.status !== 'Client Lost').length;
    const progress = Math.min(100, Math.round((revenue / target) * 100));

    return [
      { title: "Monthly Revenue", value: `₹${revenue.toLocaleString()}`, trend: "+12.5%", trendUp: true, icon: <IndianRupee className="w-5 h-5" />, color: "text-emerald-600" },
      { title: "Monthly Progress", value: `${progress}%`, trend: `₹${revenue.toLocaleString()}`, trendUp: progress >= 50, icon: <Target className="w-5 h-5" />, color: "text-indigo-600" },
      { title: "Active Leads", value: activeCount.toString(), trend: "+5", trendUp: true, icon: <Users className="w-5 h-5" />, color: "text-primary" },
      { title: "Target (Monthly)", value: `₹${target.toLocaleString()}`, trend: "September", trendUp: true, icon: <TrendingUp className="w-5 h-5" />, color: "text-teal-600" },
    ];
  }, [leads]);

  const getStatusBadge = (lead: any) => {
    const status = lead.status === 'New' ? 'Lead' : (lead.status || 'Lead');
    let colorClass = "";
    switch (status) {
      case "Client Won": colorClass = "bg-emerald-100 text-emerald-700 border-emerald-200"; break;
      case "Client Lost": colorClass = "bg-rose-100 text-rose-700 border-rose-200"; break;
      case "Proposal Sent": colorClass = "bg-amber-100 text-amber-700 border-amber-200"; break;
      case "Contacted": colorClass = "bg-indigo-100 text-indigo-700 border-indigo-200"; break;
      case "On Hold": colorClass = "bg-primary/10 text-primary border-primary"; break;
      default: colorClass = "bg-slate-100 text-slate-700 border-slate-200"; break;
    }

    return (
      <select 
        value={status} 
        disabled={!canCreateEditLeads}
        onChange={async (e) => {
          const newStatus = e.target.value;
          try {
            await updateLead(lead.id, { status: newStatus });
            if (status !== 'Client Won' && newStatus === 'Client Won') {
              convertLeadToClient({ ...lead, status: newStatus });
            }
          } catch (err: any) {
            toast.error(err?.message || 'Failed to update status.');
          }
        }}
        className={`${colorClass} px-2 py-1 rounded text-xs font-semibold border focus:outline-none appearance-none pr-5 relative ${canCreateEditLeads ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'}`}
        style={{ backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23000000%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right .3rem top 50%', backgroundSize: '.65rem auto' }}
      >
        <option value="Lead">Lead</option>
        <option value="Contacted">Contacted</option>
        <option value="Proposal Sent">Proposal Sent</option>
        <option value="On Hold">On Hold</option>
        <option value="Client Won">Client Won</option>
        <option value="Client Lost">Client Lost</option>
      </select>
    );
  };

  return (
    <div className="w-full relative">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Sales Management</h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowCategoryManager(m => !m)}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all hover:-translate-y-0.5 flex items-center gap-2 ${
              showCategoryManager
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'bg-white/60 text-gray-600 border-white/60 hover:bg-white/80'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Manage Categories
          </button>
          {canCreateEditLeads && (
            <button 
              onClick={() => handleOpenModal()}
              className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Lead
            </button>
          )}
        </div>
      </div>

      {/* Category Manager Panel */}
      {showCategoryManager && (
        <div className="glass-panel border border-white/60 rounded-2xl p-5 mb-6 bg-white/50 backdrop-blur-md shadow-sm animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center gap-2 mb-4">
            <Tag className="w-4 h-4 text-primary" />
            <h3 className="font-bold text-gray-800 text-sm">Lead Categories</h3>
            <span className="text-xs text-gray-400 ml-1">— Add or remove categories for grouping leads</span>
          </div>
          <div className="flex flex-wrap gap-2 mb-4">
            {leadCategories.map(cat => {
              const count = leads.filter(l => l.category === cat).length;
              return (
                <div
                  key={cat}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-sm font-semibold text-gray-700 shadow-sm"
                >
                  <span>{cat}</span>
                  <span className="text-[10px] text-gray-400 font-normal">({count})</span>
                  <button
                    onClick={() => handleDeleteCategory(cat)}
                    className="ml-1 w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-rose-500 hover:bg-rose-50 transition-colors"
                    title={`Delete "${cat}" category`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            {leadCategories.length === 0 && (
              <span className="text-sm text-gray-400 italic">No categories yet. Add one below.</span>
            )}
          </div>
          <div className="flex items-center gap-2 max-w-sm">
            <input
              type="text"
              value={newCategoryInput}
              onChange={e => setNewCategoryInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddCategory()}
              placeholder="e.g. VIP Lead, Partner..."
              className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
            />
            <button
              onClick={handleAddCategory}
              disabled={!newCategoryInput.trim() || leadCategories.includes(newCategoryInput.trim())}
              className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-all flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add
            </button>
          </div>
          {newCategoryInput.trim() && leadCategories.includes(newCategoryInput.trim()) && (
            <p className="text-xs text-rose-500 mt-1.5 font-semibold">This category already exists.</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
        {dynamicStats.map((stat, i) => (
          <div key={i} className="glass-panel rounded-2xl p-5 hover:-translate-y-1 hover:shadow-[0_8px_30px_rgba(0,0,0,0.12)] transition-all duration-300">
            <div className="flex items-center justify-between mb-2">
              <div className="text-gray-500 text-sm font-medium">{stat.title}</div>
              <div className={`p-2 rounded-lg bg-white/50 ${stat.color}`}>
                {stat.icon}
              </div>
            </div>
            <div className="text-2xl font-bold text-gray-800 mb-2">{stat.value}</div>
            <div className={`flex items-center gap-1 text-xs font-semibold ${stat.trendUp ? 'text-green-600' : 'text-red-600'}`}>
              {stat.trend} <span className="text-gray-400 font-normal ml-1">vs last month</span>
            </div>
          </div>
        ))}
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden flex flex-col min-h-[500px]">
        {/* Advanced Filters Panel */}
        <div className="border-b border-white/40">
          <button onClick={() => setShowFilters(f => !f)} className="w-full flex items-center justify-between p-5 hover:bg-white/20 transition-colors cursor-pointer select-none">
            <h3 className="font-bold text-gray-800 flex items-center gap-2">
              <FilterX className="w-4 h-4 text-gray-500" />
              Filter Leads
            </h3>
            <div className="flex items-center gap-3">
              {/* 🔥 Hot Leads Quick Toggle */}
              <button
                onClick={e => { e.stopPropagation(); setFilterHot(h => !h); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                  filterHot
                    ? 'bg-orange-500 text-white border-orange-500 shadow-md shadow-orange-200'
                    : 'bg-orange-50 text-orange-500 border-orange-200 hover:bg-orange-100'
                }`}
                title="Show only Hot Leads"
              >
                <Flame className={`w-3.5 h-3.5 ${filterHot ? 'fill-white' : 'fill-orange-400'}`} />
                Hot Leads
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  filterHot ? 'bg-white/30 text-white' : 'bg-orange-100 text-orange-600'
                }`}>{hotLeadsCount}</span>
              </button>
              {(searchTerm !== '' || filterStatus !== 'All' || filterCategory !== 'All' || filterSource !== 'All' || filterPriority !== 'All' || filterDateFrom !== '' || filterDateTo !== '' || filterHot) && (
                <button 
                  onClick={(e) => { e.stopPropagation(); resetFilters(); }}
                  className="px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-sm font-bold transition-all flex items-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                Clear
              </button>
              )}
              <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${showFilters ? 'rotate-180' : ''}`} />
            </div>
          </button>
          <div className={`transition-all duration-300 overflow-hidden ${showFilters ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0'}`}>
            <div className="px-5 pb-5">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Status</label>
                  <SearchableSelect
                    value={filterStatus}
                    onChange={setFilterStatus}
                    options={[
                      { value: 'All', label: 'All Status' },
                      { value: 'Lead', label: 'Lead' },
                      { value: 'Contacted', label: 'Contacted' },
                      { value: 'Proposal Sent', label: 'Proposal Sent' },
                      { value: 'On Hold', label: 'On Hold' },
                      { value: 'Client Won', label: 'Client Won' },
                      { value: 'Client Lost', label: 'Client Lost' }
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Category</label>
                  <SearchableSelect
                    value={filterCategory}
                    onChange={setFilterCategory}
                    options={sortSelectOptions([
                      { value: 'All', label: 'All Categories' },
                      ...leadCategories.map(c => ({ value: c, label: c }))
                    ])}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Source</label>
                  <SearchableSelect
                    value={filterSource}
                    onChange={setFilterSource}
                    options={sortSelectOptions([
                      { value: 'All', label: 'All Sources' },
                      { value: 'Website', label: 'Website' },
                      { value: 'Referral', label: 'Referral' },
                      { value: 'Cold Call', label: 'Cold Call' },
                      { value: 'Event', label: 'Event' }
                    ])}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Priority</label>
                  <SearchableSelect
                    value={filterPriority}
                    onChange={setFilterPriority}
                    options={[
                      { value: 'All', label: 'All Priorities' },
                      { value: 'High', label: 'High' },
                      { value: 'Medium', label: 'Medium' },
                      { value: 'Low', label: 'Low' }
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Date From</label>
                  <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="w-full px-2 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Date To</label>
                  <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="w-full px-2 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
              </div>
              <div className="mt-3 relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input 
                  type="text" 
                  placeholder="Search by company, contact, email or phone..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-1.5 bg-white/60 border border-white/80 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-500"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto flex-1 p-4 bg-white/10">
          {groupedLeads.length === 0 ? (
            <div className="p-12 text-center text-gray-500 flex flex-col items-center">
              <Users className="w-12 h-12 text-gray-300 mb-3" />
              <p className="text-lg font-medium text-gray-600">No leads found</p>
              <p className="text-sm">Try adjusting your search or filters.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedLeads.map(([category, categoryLeads]) => (
                <div key={category} className="glass-panel border border-white/60 rounded-xl overflow-hidden shadow-sm">
                  <button 
                    onClick={() => toggleCategory(category)}
                    className="w-full flex items-center justify-between px-5 py-3.5 bg-white/40 hover:bg-white/60 transition-colors border-b border-white/20"
                  >
                    <div className="flex items-center gap-3">
                      <ChevronDown className={`w-5 h-5 text-gray-500 transition-transform ${expandedCategories[category] !== false ? '' : '-rotate-90'}`} />
                      <h3 className="font-bold text-gray-800">{category}</h3>
                      <span className="bg-primary/10 text-primary text-xs font-bold px-2.5 py-0.5 rounded-full">{categoryLeads.length}</span>
                    </div>
                  </button>
                  
                  {expandedCategories[category] !== false && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50 text-xs">
                            <th className="px-5 py-3">Lead Info</th>
                            <th className="px-5 py-3">Contact</th>
                            <th className="px-5 py-3">Source</th>
                            <th className="px-5 py-3">Status</th>
                            <th className="px-5 py-3">Follow-up</th>
                            <th className="px-5 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {categoryLeads.map((lead) => (
                            <Fragment key={lead.id}>
                            <tr className="border-b border-white/20 hover:bg-white/30 transition-colors">
                              {editingRowId === lead.id ? (
                                <>
                                  <td className="px-5 py-3">
                                    <input type="text" value={editRowData.company} onChange={e => setEditRowData({...editRowData, company: e.target.value})} className="w-full mb-2 px-2 py-1 bg-white/70 border border-primary rounded text-sm text-gray-800" placeholder="Company" />
                                    <button type="button" onClick={() => setEditRowData({...editRowData, isHot: !editRowData.isHot})} className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded transition-colors border ${editRowData.isHot ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'}`} title="Toggle Hot Lead">
                                      <Flame className={`w-3.5 h-3.5 ${editRowData.isHot ? 'text-orange-500 fill-orange-500' : 'text-gray-400'}`} />
                                      {editRowData.isHot ? 'Hot Lead' : 'Mark Hot'}
                                    </button>
                                  </td>
                                  <td className="px-5 py-3">
                                    <input type="text" value={editRowData.contact} onChange={e => setEditRowData({...editRowData, contact: e.target.value})} className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Contact" />
                                    <input type="email" value={editRowData.email} onChange={e => setEditRowData({...editRowData, email: e.target.value})} className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Email" />
                                    <input type="tel" value={editRowData.phone} onChange={e => setEditRowData({...editRowData, phone: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Phone" />
                                  </td>
                                  <td className="px-5 py-3">
                                    <input type="text" value={editRowData.source} onChange={e => setEditRowData({...editRowData, source: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Source" />
                                  </td>
                                  <td className="px-5 py-3">
                                    <select value={editRowData.status} onChange={e => setEditRowData({...editRowData, status: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800">
                                      <option value="Lead">Lead</option>
                                      <option value="Contacted">Contacted</option>
                                      <option value="Proposal Sent">Proposal Sent</option>
                                      <option value="On Hold">On Hold</option>
                                      <option value="Client Won">Client Won</option>
                                      <option value="Client Lost">Client Lost</option>
                                    </select>
                                  </td>
                                  <td className="px-5 py-3">
                                    <input 
                                      type="date" 
                                      max={todayStr}
                                      value={editRowData.followUpDate || ''} 
                                      onChange={e => {
                                        if (e.target.value && e.target.value > todayStr) {
                                          toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
                                          return;
                                        }
                                        setEditRowData({...editRowData, followUpDate: e.target.value});
                                      }} 
                                      className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" 
                                    />
                                    <input type="text" value={editRowData.followUpNote || ''} onChange={e => setEditRowData({...editRowData, followUpNote: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Add new note..." />
                                  </td>
                                  <td className="px-5 py-3 text-right">
                                    <div className="flex justify-end gap-2">
                                      <button onClick={handleSaveInlineEdit} className="p-1.5 text-green-600 bg-green-50 hover:bg-green-100 rounded-lg transition-colors" title="Save">
                                        <Check className="w-4 h-4" />
                                      </button>
                                      <button onClick={handleCancelInlineEdit} className="p-1.5 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors" title="Cancel">
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-5 py-3">
                                    <div className="flex flex-col">
                                      <div className="flex items-center gap-1.5">
                                        <button 
                                          onClick={() => setExpandedRowId(expandedRowId === lead.id ? null : lead.id)}
                                          className="p-1 text-gray-400 hover:text-primary hover:bg-primary/10 rounded transition-colors"
                                        >
                                          {expandedRowId === lead.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                        </button>
                                        <span className="font-bold text-gray-800 text-sm">{lead.company}</span>
                                        <button 
                                          onClick={() => toggleHotLead(lead.id)}
                                          disabled={!canCreateEditLeads}
                                          className={`p-1 rounded-full transition-colors ${lead.isHot ? 'bg-orange-50 text-orange-500 hover:bg-orange-100' : 'text-gray-300 hover:text-orange-400 hover:bg-gray-100'} disabled:opacity-60 disabled:cursor-not-allowed`}
                                          title={lead.isHot ? "Remove Hot Lead" : "Mark as Hot Lead"}
                                        >
                                          <Flame className={`w-3.5 h-3.5 ${lead.isHot ? 'fill-orange-500' : ''}`} />
                                        </button>
                                      </div>
                                      <div className="flex flex-col gap-1 mt-1 pl-6">
                                        <div className="flex items-center gap-1.5 text-[10px] text-gray-500 font-medium">
                                          <Calendar className="w-3 h-3" />
                                          Created: {formatDate(lead.date, dateFormat)}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-5 py-3">
                                    <div className="flex flex-col">
                                      <span className="text-[13px] font-bold text-gray-700">{lead.contact}</span>
                                      <div className="flex flex-col gap-1 mt-1">
                                        <div className="flex items-center gap-1 text-[11px] text-gray-500">
                                          <Mail className="w-3 h-3" /> {lead.email}
                                        </div>
                                        <div className="flex items-center gap-1 text-[11px] text-gray-500">
                                          <Phone className="w-3 h-3" /> {lead.phone}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-5 py-3">
                                    <div className="flex items-center gap-1.5">
                                      <div className="w-1.5 h-1.5 rounded-full bg-primary" />
                                      <span className="text-[12px] font-medium text-gray-600">{lead.source || '-'}</span>
                                    </div>
                                  </td>
                                  <td className="px-5 py-3">
                                    {getStatusBadge(lead)}
                                  </td>
                                  <td className="px-5 py-3">
                                    <div className="flex flex-col max-w-[200px]">
                                      {lead.followUps && lead.followUps.length > 0 ? (
                                        <>
                                          <div className="flex items-center gap-1.5 text-xs text-primary font-semibold mb-1">
                                            <Calendar className="w-3.5 h-3.5" />
                                            {formatDate(lead.followUps[0].date, dateFormat)}
                                          </div>
                                          {lead.followUps[0].note && (
                                            <p className="text-[11px] text-gray-600 truncate" title={lead.followUps[0].note}>
                                              {lead.followUps[0].note}
                                            </p>
                                          )}
                                        </>
                                      ) : (
                                        <span className="text-xs text-gray-400 italic">No follow-up set</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-5 py-3 text-right relative">
                                    {canCreateEditLeads && (
                                      <button 
                                        onClick={() => handleStartInlineEdit(lead)}
                                        className="p-1.5 text-gray-400 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"
                                        title="Inline Edit"
                                      >
                                        <Edit className="w-4 h-4" />
                                      </button>
                                    )}
                                    {(canCreateEditLeads || canDeleteLeads) && (
                                      <button 
                                        onClick={() => setOpenMenuId(openMenuId === lead.id ? null : lead.id)}
                                        className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors ml-1"
                                      >
                                        <MoreHorizontal className="w-4 h-4" />
                                      </button>
                                    )}
                                    
                                    {openMenuId === lead.id && (canCreateEditLeads || canDeleteLeads) && (
                                      <div className="absolute right-6 top-12 w-32 glass-panel border border-white/60 rounded-xl shadow-lg z-50 py-1 overflow-hidden">
                                        {canCreateEditLeads && (
                                          <button 
                                            onClick={() => handleOpenModal(lead.id)}
                                            className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-primary/10 hover:text-primary flex items-center gap-2"
                                          >
                                            <Edit className="w-4 h-4" /> Full Edit
                                          </button>
                                        )}
                                        {canDeleteLeads && (
                                          <button 
                                            onClick={() => handleDeleteLead(lead.id)}
                                            className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50/50 flex items-center gap-2"
                                          >
                                            <Trash2 className="w-4 h-4" /> Delete
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                </>
                              )}
                            </tr>
                            {expandedRowId === lead.id && (
                              <tr className="bg-white/40">
                                <td colSpan={6} className="px-8 py-6 border-b border-white/20">
                                  <div className="flex flex-col">
                                    <h4 className="text-sm font-bold text-gray-800 mb-4 flex items-center gap-2">
                                      <History className="w-4 h-4 text-primary" /> Follow-up History
                                    </h4>
                                    {lead.followUps && lead.followUps.length > 0 ? (
                                      <div className="space-y-4">
                                        {lead.followUps.map((fu: any, idx: number) => (
                                          <div key={idx} className="flex gap-4 relative">
                                            {idx !== lead.followUps.length - 1 && (
                                              <div className="absolute left-1.5 top-5 bottom-[-20px] w-0.5 bg-primary/20"></div>
                                            )}
                                            <div className="w-3 h-3 rounded-full bg-primary mt-1 relative z-10 shrink-0"></div>
                                            <div className="bg-white/60 border border-white/60 rounded-xl p-3 flex-1 shadow-sm">
                                              <div className="flex items-center gap-2 text-xs font-semibold text-primary mb-1">
                                                <Clock className="w-3.5 h-3.5" /> {formatDate(fu.date, dateFormat)}
                                              </div>
                                              <p className="text-sm text-gray-700">{fu.note}</p>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-sm text-gray-500 italic">No follow-up history available for this lead.</p>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={filteredLeads.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
          itemsPerPageOptions={[10, 25, 50, 100]}
          itemName="leads"
        />
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={handleCloseModal}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30">
              <h2 className="text-xl font-bold text-gray-800">
                {editingLeadId ? 'Edit Lead' : 'Add New Lead'}
              </h2>
              <button onClick={handleCloseModal} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSaveLead} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                    Company Name <span className="text-red-500 ml-0.5">*</span>
                  </label>
                  <input required type="text" value={formData.company} onChange={e => setFormData({...formData, company: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="Acme Corp" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                    Contact Person <span className="text-red-500 ml-0.5">*</span>
                  </label>
                  <input required type="text" value={formData.contact} onChange={e => setFormData({...formData, contact: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="John Doe" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Email</label>
                  <input type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="john@example.com" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Phone</label>
                  <input type="tel" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="+1 234-567-8900" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Source</label>
                  <input type="text" value={formData.source} onChange={e => setFormData({...formData, source: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="e.g. Website, Referral" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Expected Income</label>
                  <input type="number" value={formData.expectedIncome} onChange={e => setFormData({...formData, expectedIncome: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="10000" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Status</label>
                  <SearchableSelect
                    value={formData.status}
                    onChange={val => setFormData({...formData, status: val})}
                    options={[
                      { value: 'Lead', label: 'Lead' },
                      { value: 'Contacted', label: 'Contacted' },
                      { value: 'Proposal Sent', label: 'Proposal Sent' },
                      { value: 'On Hold', label: 'On Hold' },
                      { value: 'Client Won', label: 'Client Won' },
                      { value: 'Client Lost', label: 'Client Lost' }
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Follow-up Date</label>
                  <input 
                    type="date" 
                    max={todayStr}
                    value={formData.followUpDate} 
                    onChange={e => {
                      if (e.target.value && e.target.value > todayStr) {
                        toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
                        return;
                      }
                      setFormData({...formData, followUpDate: e.target.value});
                    }} 
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" 
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Category</label>
                  <SearchableSelect
                    value={formData.category}
                    onChange={val => setFormData({...formData, category: val})}
                    options={leadCategories.map(c => ({ value: c, label: c }))}
                  />
                </div>
                <div className="space-y-1 col-span-2">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Follow-up Note</label>
                  <input type="text" value={formData.followUpNote} onChange={e => setFormData({...formData, followUpNote: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="e.g. Discuss pricing structure..." />
                </div>
              </div>
              
              <div className="flex items-center gap-2 pt-2">
                <button 
                  type="button" 
                  onClick={() => setFormData({...formData, isHot: !formData.isHot})} 
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors border ${formData.isHot ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'}`}
                >
                  <Flame className={`w-4 h-4 ${formData.isHot ? 'text-orange-500 fill-orange-500' : 'text-gray-400'}`} />
                  <span className="text-sm font-medium">{formData.isHot ? 'Hot Lead' : 'Mark as Hot Lead'}</span>
                </button>
              </div>

              <div className="flex items-center justify-end gap-3 pt-5 border-t border-white/40 mt-6">
                <button type="button" onClick={handleCloseModal} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/50 rounded-xl transition-all border border-transparent hover:border-gray-200">
                  Cancel
                </button>
                <button type="submit" className="px-6 py-2 text-sm font-semibold text-white bg-primary hover:bg-primary rounded-xl transition-all shadow-md">
                  {editingLeadId ? 'Save Changes' : 'Create Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
