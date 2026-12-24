import { useState, useMemo, Fragment, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Users, 
  Search, 
  MoreHorizontal,
  ChevronDown,
  ChevronUp,
  Mail,
  Phone,
  Briefcase,
  Edit,
  Trash2,
  Check,
  X,
  Plus,
  TrendingUp,
  Activity,
  Calendar,
  Building,
  AlertCircle,
  ExternalLink
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { useData, unifyDesPrintJobs } from '../context/DataContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/dateFormatter';
import { SearchableSelect } from './SearchableSelect';
import { Pagination } from './Pagination';

export function ClientsPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { dateFormat } = useSettings();
  const { 
    clients, 
    jobs,
    staff,
    products,
    setActiveFilterIntent,
    addClient, updateClient, deleteClient,
    currentUserRole, addProject, updateProject, deleteProject, hasPermission 
  } = useData();
  const canCreateEditClients = hasPermission(currentUserRole, 'Create/Edit Clients') || currentUserRole === 'Admin';
  const canDeleteClients = hasPermission(currentUserRole, 'Delete Clients') || currentUserRole === 'Admin';
  const canCreateEditProjects = hasPermission(currentUserRole, 'Create/Edit Projects');
  const canDeleteProjects = hasPermission(currentUserRole, 'Delete Projects') || currentUserRole === 'Admin';
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterDateFrom, filterDateTo]);
  
  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setFilterDateFrom('');
    setFilterDateTo('');
  };

  // Modals & Inline Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [projectClientId, setProjectClientId] = useState<string | null>(null);
  const [editingProjectIndex, setEditingProjectIndex] = useState<number | null>(null);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editRowData, setEditRowData] = useState<any>(null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [clientModalError, setClientModalError] = useState('');
  const [clientPageError, setClientPageError] = useState('');

  // Form State
  const [formData, setFormData] = useState({
    company: '',
    contact: '',
    email: '',
    phone: '',
    status: 'Onboarding',
    trafficLight: 'Green',
    advanceRequired: 0,
    billingType: 'Monthly Billing',
    workStartAllowed: true,
    deliveryAllowed: true
  });

  // Country Codes List
  const countryCodes = [
    { code: '+91', country: 'IN', flag: '🇮🇳' },
    { code: '+1', country: 'US/CA', flag: '🇺🇸' },
    { code: '+44', country: 'UK', flag: '🇬🇧' },
    { code: '+971', country: 'UAE', flag: '🇦🇪' },
    { code: '+61', country: 'AU', flag: '🇦🇺' },
    { code: '+65', country: 'SG', flag: '🇸🇬' },
    { code: '+49', country: 'DE', flag: '🇩🇪' },
    { code: '+33', country: 'FR', flag: '🇫🇷' },
    { code: '+81', country: 'JP', flag: '🇯🇵' },
    { code: '+86', country: 'CN', flag: '🇨🇳' },
  ];

  const [countryCode, setCountryCode] = useState('+91');

  const [projectFormData, setProjectFormData] = useState({
    name: '',
    category: 'Designing',
    status: 'Planning',
    budget: '',
    deadline: ''
  });

  const resetForm = () => {
    setFormData({
      company: '',
      contact: '',
      email: '',
      phone: '',
      status: 'Onboarding',
      trafficLight: 'Green',
      advanceRequired: 0,
      billingType: 'Monthly Billing',
      workStartAllowed: true,
      deliveryAllowed: true
    });
    setCountryCode('+91');
    setEditingClientId(null);
  };

  const handleOpenModal = (clientId: string | null = null) => {
    if (clientId) {
      const client = clients.find(c => c.id === clientId);
      if (client) {
        let phoneVal = client.phone || '';
        let detectedCode = '+91';

        // Check if phone starts with a known country code
        for (const cc of countryCodes) {
          if (phoneVal.startsWith(cc.code)) {
            detectedCode = cc.code;
            phoneVal = phoneVal.replace(cc.code, '').trim();
            break;
          }
        }

        setCountryCode(detectedCode);
        setFormData({
          company: client.company || '',
          contact: client.contact || '',
          email: client.email || '',
          phone: phoneVal,
          status: client.status || 'Onboarding',
          trafficLight: client.trafficLight || 'Green',
          advanceRequired: client.advanceRequired || 0,
          billingType: client.billingType || 'Monthly Billing',
          workStartAllowed: client.workStartAllowed ?? true,
          deliveryAllowed: client.deliveryAllowed ?? true
        });
        setEditingClientId(clientId);
      }
    } else {
      resetForm();
    }
    setClientModalError('');
    setIsModalOpen(true);
    setOpenMenuId(null);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setClientModalError('');
    resetForm();
  };

  const handleOpenProjectModal = (clientId: string, projectIndex: number | null = null) => {
    if (projectIndex !== null) {
      const client = clients.find(c => c.id === clientId);
      if (client && client.projects) {
        setProjectFormData(client.projects[projectIndex]);
      }
      setEditingProjectIndex(projectIndex);
    } else {
      setProjectFormData({
        name: '',
        category: 'Designing',
        status: 'Planning',
        budget: '',
        deadline: new Date().toISOString().split('T')[0]
      });
      setEditingProjectIndex(null);
    }
    setProjectClientId(clientId);
    setIsProjectModalOpen(true);
    setOpenMenuId(null);
  };

  const handleCloseProjectModal = () => {
    setIsProjectModalOpen(false);
    setProjectClientId(null);
    setEditingProjectIndex(null);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isModalOpen) handleCloseModal();
        if (isProjectModalOpen) handleCloseProjectModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, isProjectModalOpen]);

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateEditProjects) return;
    try {
      if (projectClientId) {
        if (editingProjectIndex !== null) {
          await updateProject(projectClientId, editingProjectIndex, projectFormData);
        } else {
          await addProject(projectClientId, projectFormData);
        }
      }
      handleCloseProjectModal();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save project.');
    }
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setClientModalError('');
    const fullPhone = formData.phone.trim() ? `${countryCode} ${formData.phone.trim()}` : '';
    const payload = {
      ...formData,
      phone: fullPhone
    };

    try {
      if (editingClientId) {
        await updateClient(editingClientId, payload);
      } else {
        await addClient({
          ...payload,
          projects: [],
          clientSince: new Date().toISOString().split('T')[0]
        });
      }
      handleCloseModal();
    } catch (err: any) {
      setClientModalError(err?.message || 'Failed to save client. Please try again.');
    }
  };

  const handleDeleteClient = async (id: string) => {
    const client = clients.find(c => c.id === id);
    const clientName = client?.company || client?.name || 'this client';
    const linkedJobs = jobs.filter(j => j.clientId === id);
    const jobWarning = linkedJobs.length > 0 
      ? ` Note: There are ${linkedJobs.length} job(s) currently linked to this client.`
      : '';
    const ok = await confirm({
      title: 'Delete Client',
      message: `Are you sure you want to delete "${clientName}"? This action cannot be undone.${jobWarning}`,
      variant: 'danger',
      confirmText: 'Delete Client'
    });
    if (ok) {
      try {
        setClientPageError('');
        await deleteClient(id);
        setOpenMenuId(null);
      } catch (err: any) {
        setClientPageError(err?.message || 'Failed to delete client. Please try again.');
      }
    }
  };

  const handleStartInlineEdit = (client: any) => {
    setEditingRowId(client.id);
    setEditRowData({ ...client });
    setOpenMenuId(null);
  };

  const handleSaveInlineEdit = async () => {
    if (editingRowId && editRowData) {
      try {
        setClientPageError('');
        await updateClient(editingRowId, editRowData);
      } catch (err: any) {
        setClientPageError(err?.message || 'Failed to update client. Please try again.');
        return;
      }
    }
    setEditingRowId(null);
    setEditRowData(null);
  };

  // Derived Data
  const filteredClients = useMemo(() => {
    return clients.filter(client => {
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch = 
        (client.company || '').toLowerCase().includes(searchLower) ||
        (client.contact || '').toLowerCase().includes(searchLower) ||
        (client.email || '').toLowerCase().includes(searchLower) ||
        (client.phone && client.phone.toLowerCase().includes(searchLower)) ||
        (client.status && client.status.toLowerCase().includes(searchLower)) ||
        (client.trafficLight && client.trafficLight.toLowerCase().includes(searchLower)) ||
        (client.clientSince && client.clientSince.includes(searchLower));

      if (!matchesSearch) return false;
      if (filterStatus !== 'All' && client.status !== filterStatus) return false;
      
      const matchDateFrom = !filterDateFrom || (client.clientSince && new Date(client.clientSince) >= new Date(filterDateFrom));
      const matchDateTo = !filterDateTo || (client.clientSince && new Date(client.clientSince) <= new Date(filterDateTo));

      return matchDateFrom && matchDateTo;
    });
  }, [clients, searchTerm, filterStatus, filterDateFrom, filterDateTo]);

  const paginatedClients = useMemo(() => {
    return filteredClients.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  }, [filteredClients, currentPage, itemsPerPage]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredClients.length / itemsPerPage));
    if (currentPage > maxPage) {
      setCurrentPage(maxPage);
    }
  }, [filteredClients.length, itemsPerPage, currentPage]);

  const unifiedJobs = useMemo(() => unifyDesPrintJobs(jobs), [jobs]);
  const staffNameMap = useMemo(
    () => new Map((staff || []).map((s: any) => [s.id, s.name])),
    [staff]
  );
  const productNameMap = useMemo(
    () => new Map((products || []).map((p: any) => [p.id, p.name])),
    [products]
  );

  const getClientRevenueStats = (client: any) => {
    if (!client) return { totalRevenue: 0, paidRevenue: 0, pendingRevenue: 0, jobsCount: 0, hasJobs: false, jobs: [] as any[] };
    const cJobs = unifiedJobs.filter(j => j && (j.clientId === client.id || j.client_id === client.id));
    const jobsTotal = cJobs.reduce((sum, j) => sum + (Number(j.totalAmount) || 0), 0);
    const jobsPaid = cJobs.reduce((sum, j) => sum + (Number(j.paidAmount) || 0), 0);
    const projBudget = (client.projects || []).reduce((pSum: number, p: any) => pSum + (parseFloat(p.budget || '0') || 0), 0);
    const totalRevenue = jobsTotal > 0 ? jobsTotal : projBudget;
    const pendingRevenue = Math.max(0, totalRevenue - jobsPaid);

    return {
      totalRevenue,
      paidRevenue: jobsPaid,
      pendingRevenue,
      jobsCount: cJobs.length,
      hasJobs: cJobs.length > 0,
      jobs: cJobs,
    };
  };

  const stats = useMemo(() => {
    const activeClients = clients.filter(c => c.status === 'Active' || c.status === 'Onboarding');
    const totalRevenue = activeClients.reduce((sum, c) => {
      return sum + getClientRevenueStats(c).totalRevenue;
    }, 0);
    const mrr = Math.round(totalRevenue / 12); // Mock MRR calculation
    const avgLTV = activeClients.length > 0 ? Math.round(totalRevenue / activeClients.length) : 0;
    
    // New clients this month
    const thisMonth = new Date().getMonth();
    const newClients = clients.filter(c => {
      if (!c.clientSince) return false;
      const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(c.clientSince.trim()) ? `${c.clientSince.trim()}T00:00:00` : c.clientSince);
      return !isNaN(d.getTime()) && d.getMonth() === thisMonth;
    }).length;

    return [
      { title: "Active Clients", value: activeClients.length.toString(), trend: "+2", trendUp: true, icon: <Building className="w-5 h-5" />, color: "text-primary" },
      { title: "Monthly Recurring Revenue", value: `₹${mrr.toLocaleString()}`, trend: "+15%", trendUp: true, icon: <Activity className="w-5 h-5" />, color: "text-emerald-600" },
      { title: "Average LTV", value: `₹${avgLTV.toLocaleString()}`, trend: "+5%", trendUp: true, icon: <TrendingUp className="w-5 h-5" />, color: "text-indigo-600" },
      { title: "New Clients (Monthly)", value: newClients.toString(), trend: "-1", trendUp: false, icon: <Users className="w-5 h-5" />, color: "text-amber-600" },
    ];
  }, [clients, jobs]);

  const getStatusBadge = (client: any) => {
    const status = client.status;
    let colorClass = "";
    switch (status) {
      case "Active": colorClass = "bg-emerald-100 text-emerald-700 border-emerald-200"; break;
      case "Onboarding": colorClass = "bg-primary/10 text-primary border-primary"; break;
      case "Inactive": colorClass = "bg-gray-100 text-gray-700 border-gray-200"; break;
      default: colorClass = "bg-slate-100 text-slate-700 border-slate-200"; break;
    }

    if (!canCreateEditClients) {
      return (
        <span className={`${colorClass} px-2.5 py-1 rounded-md text-xs font-bold border uppercase tracking-wide inline-block`}>
          {status}
        </span>
      );
    }

    return (
      <select 
        value={status} 
        onChange={async (e) => {
          const newStatus = e.target.value;
          try {
            setClientPageError('');
            await updateClient(client.id, { status: newStatus });
          } catch (err: any) {
            setClientPageError(err?.message || 'Failed to update client status.');
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className={`${colorClass} px-2.5 py-1 rounded-md text-xs font-bold border uppercase tracking-wide focus:outline-none cursor-pointer appearance-none pr-5 relative`}
        style={{ backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23000000%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right .3rem top 50%', backgroundSize: '.65rem auto' }}
      >
        <option value="Active">Active</option>
        <option value="Onboarding">Onboarding</option>
        <option value="Inactive">Inactive</option>
      </select>
    );
  };

  const getJobStatusBadgeClass = (jobStatus?: string) => {
    const s = (jobStatus || '').trim();
    if (s === 'Completed' || s === 'Done') return 'bg-emerald-100 text-emerald-700 border-emerald-200';
    if (s === 'Progress' || s === 'In Progress') return 'bg-sky-100 text-sky-700 border-sky-200';
    if (s === 'Under Review') return 'bg-indigo-100 text-indigo-700 border-indigo-200';
    if (s === 'Ready for Print') return 'bg-purple-100 text-purple-700 border-purple-200';
    if (s === 'Hold' || s === 'On Hold') return 'bg-rose-100 text-rose-700 border-rose-200';
    return 'bg-amber-100 text-amber-800 border-amber-200';
  };

  const getProjectStatusBadge = (status: string) => {
    switch (status) {
      case "Active": 
      case "In Progress": return <span className="text-primary font-semibold text-xs">{status}</span>;
      case "Completed": return <span className="text-emerald-600 font-semibold text-xs">{status}</span>;
      case "Planning": return <span className="text-amber-600 font-semibold text-xs">{status}</span>;
      default: return <span className="text-gray-600 font-semibold text-xs">{status}</span>;
    }
  };

  return (
    <div className="w-full relative">
      {clientPageError && (
        <div className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{clientPageError}</span>
          </div>
          <button
            onClick={() => setClientPageError('')}
            className="text-rose-500 hover:text-rose-700 text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Client Management</h1>
        </div>
        <div className="flex items-center gap-3">
          {canCreateEditClients && (
            <button 
              onClick={() => handleOpenModal()}
              className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Client
            </button>
          )}
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
        {stats.map((stat, i) => (
          <div key={i} className="glass-panel rounded-2xl p-5 hover:-translate-y-1 hover:shadow-lg transition-all duration-300">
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
        {/* Filters Bar */}
        <div className="p-4 border-b border-white/40 bg-white/30 backdrop-blur-xs flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input 
              type="text" 
              placeholder="Search by company, contact, or email..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white/70 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-400"
            />
          </div>

          <div className="w-full sm:w-48 shrink-0">
            <SearchableSelect
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: 'All', label: 'All Status' },
                { value: 'Active', label: 'Active' },
                { value: 'Onboarding', label: 'Onboarding' },
                { value: 'Inactive', label: 'Inactive' }
              ]}
            />
          </div>

          <div className="flex items-center gap-2 bg-white/70 border border-white/80 rounded-xl px-3 py-1.5 shrink-0 focus-within:ring-2 focus-within:ring-primary/50 transition-all">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider shrink-0">Since:</span>
            <input 
              type="date" 
              value={filterDateFrom} 
              onChange={(e) => setFilterDateFrom(e.target.value)} 
              className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer" 
              title="Client Since From"
            />
            <span className="text-gray-400 text-xs font-bold">to</span>
            <input 
              type="date" 
              value={filterDateTo} 
              onChange={(e) => setFilterDateTo(e.target.value)} 
              className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer" 
              title="Client Since To"
            />
          </div>

          {(searchTerm !== '' || filterStatus !== 'All' || filterDateFrom !== '' || filterDateTo !== '') && (
            <button 
              onClick={resetFilters}
              className="px-3.5 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-600 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Clear Filters
            </button>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto flex-1 bg-white/10 p-4">
          <div className="glass-panel border border-white/60 rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50 text-xs">
                  <th className="px-5 py-4">Client Details</th>
                  <th className="px-5 py-4">Primary Contact</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Client Since</th>
                  <th className="px-5 py-4">Lifetime Revenue</th>
                  <th className="px-5 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredClients.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-gray-500">
                      <div className="flex flex-col items-center justify-center">
                        <Building className="w-10 h-10 text-gray-300 mb-3" />
                        <p className="font-medium text-gray-600">No clients found</p>
                        <p className="text-sm">Adjust your filters or add a new client.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedClients.map(client => (
                    <Fragment key={client.id}>
                      <tr className="border-b border-white/20 hover:bg-white/40 transition-colors">
                        {editingRowId === client.id ? (
                          <>
                            <td className="px-5 py-4">
                              <input type="text" value={editRowData.company} onChange={e => setEditRowData({...editRowData, company: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-sm font-bold text-gray-800" placeholder="Company Name" />
                            </td>
                            <td className="px-5 py-4">
                              <input type="text" value={editRowData.contact} onChange={e => setEditRowData({...editRowData, contact: e.target.value})} className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Contact Name" />
                              <input type="email" value={editRowData.email} onChange={e => setEditRowData({...editRowData, email: e.target.value})} className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Email" />
                              <input type="tel" value={editRowData.phone} onChange={e => setEditRowData({...editRowData, phone: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Phone" />
                            </td>
                            <td className="px-5 py-4">
                              <select value={editRowData.status} onChange={e => setEditRowData({...editRowData, status: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800">
                                <option value="Onboarding">Onboarding</option>
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                              </select>
                            </td>
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">
                                <Calendar className="w-3.5 h-3.5 text-gray-400" />
                                {formatDate(editRowData.clientSince, dateFormat)}
                              </div>
                            </td>
                            <td className="px-5 py-4 text-sm font-bold text-emerald-700 bg-emerald-50/50 rounded">
                              ₹{getClientRevenueStats(editRowData).totalRevenue.toLocaleString()}
                            </td>
                            <td className="px-5 py-4 text-right">
                              <div className="flex justify-end gap-2">
                                <button onClick={handleSaveInlineEdit} className="p-1.5 text-green-600 bg-green-50 hover:bg-green-100 rounded-lg transition-colors" title="Save"><Check className="w-4 h-4" /></button>
                                <button onClick={() => setEditingRowId(null)} className="p-1.5 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors" title="Cancel"><X className="w-4 h-4" /></button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-5 py-4">
                              {(() => {
                                const rev = getClientRevenueStats(client);
                                const isExpanded = expandedRowId === client.id;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedRowId(isExpanded ? null : client.id)}
                                    title="Click to view client jobs & projects"
                                    className="flex items-center gap-2 text-left group cursor-pointer"
                                  >
                                    <span className="p-1 text-gray-400 group-hover:text-primary group-hover:bg-primary/10 rounded transition-colors">
                                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                    </span>
                                    <div>
                                      <span className="font-bold text-gray-800 group-hover:text-primary transition-colors text-sm flex items-center gap-2">
                                        <div className={`w-3 h-3 rounded-full shadow-inner shrink-0 ${client.trafficLight === 'Red' ? 'bg-rose-500' : client.trafficLight === 'Yellow' ? 'bg-amber-400' : 'bg-emerald-500'}`} title={`Payment Status: ${client.trafficLight}`}></div>
                                        {client.company}
                                      </span>
                                      <span className="text-[11px] text-gray-500 font-medium block mt-0.5">
                                        {rev.jobsCount} job{rev.jobsCount === 1 ? '' : 's'} • {client.projects?.length || 0} active projects
                                      </span>
                                    </div>
                                  </button>
                                );
                              })()}
                            </td>
                            <td className="px-5 py-4">
                              <div className="flex flex-col">
                                <span className="text-[13px] font-bold text-gray-700">{client.contact}</span>
                                <div className="flex flex-col gap-1 mt-1">
                                  <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                                    <Mail className="w-3 h-3" /> {client.email}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                                    <Phone className="w-3 h-3" /> {client.phone}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-4">{getStatusBadge(client)}</td>
                            <td className="px-5 py-4">
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">
                                <Calendar className="w-3.5 h-3.5 text-gray-400" />
                                {formatDate(client.clientSince, dateFormat)}
                              </div>
                            </td>
                            <td className="px-5 py-4">
                              {(() => {
                                const rev = getClientRevenueStats(client);
                                return (
                                  <div className="flex flex-col">
                                    <span className="text-sm font-bold text-emerald-700">
                                      ₹{rev.totalRevenue.toLocaleString()}
                                    </span>
                                    {rev.hasJobs ? (
                                      <span className="text-[10px] text-gray-500 font-medium">
                                        {rev.jobsCount} job{rev.jobsCount === 1 ? '' : 's'} • {rev.paidRevenue >= rev.totalRevenue && rev.totalRevenue > 0 ? (
                                          <span className="text-emerald-600 font-semibold">Paid in Full</span>
                                        ) : rev.pendingRevenue > 0 ? (
                                          <span className="text-amber-600 font-semibold">₹{rev.pendingRevenue.toLocaleString()} pending</span>
                                        ) : (
                                          <span>₹{rev.paidRevenue.toLocaleString()} paid</span>
                                        )}
                                      </span>
                                    ) : (client.projects || []).length > 0 ? (
                                      <span className="text-[10px] text-gray-400">
                                        {(client.projects || []).length} project budget{(client.projects || []).length === 1 ? '' : 's'}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-gray-400">No jobs yet</span>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="px-5 py-4 text-right relative">
                              <div className="flex items-center justify-end gap-1.5">
                                {canCreateEditClients && (
                                  <button 
                                    onClick={() => handleStartInlineEdit(client)} 
                                    className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/80 flex items-center justify-center hover:bg-emerald-100 hover:text-emerald-700 transition-colors shadow-2xs cursor-pointer"
                                    title="Quick Edit"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canDeleteClients && (
                                  <button 
                                    onClick={() => handleDeleteClient(client.id)} 
                                    className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-200/80 flex items-center justify-center hover:bg-rose-100 hover:text-rose-700 transition-colors shadow-2xs cursor-pointer"
                                    title="Delete Client"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {(canCreateEditClients || canDeleteClients) && (
                                  <button 
                                    onClick={() => setOpenMenuId(openMenuId === client.id ? null : client.id)} 
                                    className="w-7 h-7 rounded-lg bg-gray-50 text-gray-500 border border-gray-200/80 flex items-center justify-center hover:bg-gray-100 hover:text-gray-800 transition-colors cursor-pointer"
                                    title="More Options"
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              
                              {openMenuId === client.id && (canCreateEditClients || canDeleteClients) && (
                                <div className="absolute right-6 top-10 w-36 glass-panel border border-white/60 rounded-xl shadow-lg z-50 py-1 overflow-hidden bg-white/95 backdrop-blur-md">
                                  {canCreateEditClients && (
                                    <button onClick={() => handleOpenModal(client.id)} className="w-full text-left px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary flex items-center gap-2 cursor-pointer">
                                      <Edit className="w-3.5 h-3.5" /> Full Edit
                                    </button>
                                  )}
                                  {canDeleteClients && (
                                    <button onClick={() => handleDeleteClient(client.id)} className="w-full text-left px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer">
                                      <Trash2 className="w-3.5 h-3.5" /> Delete Client
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </>
                        )}
                      </tr>

                      {/* Expandable Client Jobs & Projects List */}
                      {expandedRowId === client.id && (() => {
                        const rev = getClientRevenueStats(client);
                        return (
                        <tr className="bg-white/40">
                          <td colSpan={6} className="px-8 py-6 border-b border-white/20">
                            <div className="flex flex-col gap-5">
                              {/* Client Financial & Billing Summary Card */}
                              <div className="bg-white/80 border border-white/80 rounded-2xl p-4 shadow-2xs grid grid-cols-2 sm:grid-cols-4 gap-4">
                                <div>
                                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Total Billed</span>
                                  <span className="text-base font-extrabold text-gray-800">₹{rev.totalRevenue.toLocaleString()}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Total Paid</span>
                                  <span className="text-base font-extrabold text-emerald-600">₹{rev.paidRevenue.toLocaleString()}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">Balance Pending</span>
                                  <span className={`text-base font-extrabold ${rev.pendingRevenue > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                                    ₹{rev.pendingRevenue.toLocaleString()}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block">Linked Jobs</span>
                                  <span className="text-base font-extrabold text-indigo-600">{rev.jobsCount} Jobs</span>
                                </div>
                              </div>

                              {/* Client Jobs List */}
                              <div className="flex flex-col gap-3">
                                <div className="flex items-center justify-between">
                                  <h4 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                                    <Briefcase className="w-4 h-4 text-indigo-600" /> Client Jobs ({rev.jobsCount})
                                  </h4>
                                  {rev.jobsCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveFilterIntent({ page: 'jobs', filters: { client: client.id } });
                                        navigate('/jobs');
                                      }}
                                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                    >
                                      Open in Jobs <ExternalLink className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                {rev.jobs.length > 0 ? (
                                  <div className="bg-white/75 border border-white/80 rounded-xl overflow-x-auto shadow-2xs">
                                    <table className="w-full text-left border-collapse">
                                      <thead>
                                        <tr className="border-b border-gray-200/70 bg-gray-50/70 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                          <th className="py-2.5 px-4">Job Title</th>
                                          <th className="py-2.5 px-3">Type</th>
                                          <th className="py-2.5 px-3">Assigned To</th>
                                          <th className="py-2.5 px-3">Status</th>
                                          <th className="py-2.5 px-3">Due Date</th>
                                          <th className="py-2.5 px-4 text-right">Amount / Billing</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 text-xs">
                                        {rev.jobs.map((job: any) => {
                                          const totalAmt = Number(job.totalAmount) || 0;
                                          const paidAmt = Number(job.paidAmount) || 0;
                                          const pendingAmt = Math.max(0, totalAmt - paidAmt);
                                          const assignedStaffId = job.teamId || job.assignedStaffId || job.assigned_staff_id || job.designJob?.teamId || job.designJob?.assignedStaffId;
                                          const assignedName = staffNameMap.get(assignedStaffId) || 'Unassigned';
                                          const prodName = productNameMap.get(job.productId);
                                          const displayStatus = job.status === 'Progress' ? 'In Progress' : (job.status || 'Pending');
                                          return (
                                            <tr key={job.id} className="hover:bg-white/80 transition-colors">
                                              <td className="py-2.5 px-4">
                                                <div className="font-bold text-gray-800">{job.title || 'Untitled Job'}</div>
                                                {prodName && <div className="text-[11px] text-gray-500">{prodName}</div>}
                                              </td>
                                              <td className="py-2.5 px-3">
                                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold text-white ${
                                                  job.type === 'Designing' ? 'bg-emerald-500' : job.type === 'Des+Print' ? 'bg-purple-600' : 'bg-primary'
                                                }`}>
                                                  {job.type === 'Des+Print' ? 'Des + Print' : (job.type || 'Job')}
                                                </span>
                                              </td>
                                              <td className="py-2.5 px-3 text-gray-700 font-medium">{assignedName}</td>
                                              <td className="py-2.5 px-3">
                                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getJobStatusBadgeClass(job.status)}`}>
                                                  {displayStatus}
                                                </span>
                                              </td>
                                              <td className="py-2.5 px-3 text-gray-600 font-medium">
                                                {job.dueDate ? formatDate(job.dueDate, dateFormat) : '—'}
                                              </td>
                                              <td className="py-2.5 px-4 text-right">
                                                <div className="font-bold text-gray-800">₹{totalAmt.toLocaleString()}</div>
                                                {totalAmt > 0 && (
                                                  <div className="text-[10px] font-semibold">
                                                    {pendingAmt === 0 ? (
                                                      <span className="text-emerald-600">Paid</span>
                                                    ) : paidAmt > 0 ? (
                                                      <span className="text-amber-600">₹{pendingAmt.toLocaleString()} pending</span>
                                                    ) : (
                                                      <span className="text-rose-600">Unpaid</span>
                                                    )}
                                                  </div>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div className="bg-white/40 border border-white/50 rounded-xl p-4 text-center">
                                    <p className="text-xs text-gray-500 font-medium">No jobs linked to this client yet.</p>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-between mb-1">
                                <h4 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                                  <Briefcase className="w-4 h-4 text-primary" /> Active Projects
                                </h4>
                                {canCreateEditProjects && (
                                  <button onClick={() => handleOpenProjectModal(client.id)} className="text-xs font-semibold text-primary hover:text-primary flex items-center gap-1 bg-primary/10 px-2 py-1 rounded">
                                    <Plus className="w-3 h-3" /> New Project
                                  </button>
                                )}
                              </div>
                              
                              {client.projects && client.projects.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                  {client.projects.map((proj: any, idx: number) => (
                                    <div key={idx} className="bg-white/60 border border-white/60 rounded-xl p-4 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow cursor-pointer">
                                      <div>
                                        <div className="flex items-start justify-between mb-2">
                                          <div className="flex-1 min-w-0 pr-2">
                                            <h5 className="font-bold text-gray-800 text-sm truncate">{proj.name}</h5>
                                            <div className="mt-0.5">{getProjectStatusBadge(proj.status)}</div>
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0">
                                            {canCreateEditProjects && (
                                              <button onClick={() => handleOpenProjectModal(client.id, idx)} className="p-1 text-gray-400 hover:text-primary hover:bg-primary/10 rounded transition-colors" title="Edit Project">
                                                <Edit className="w-3.5 h-3.5" />
                                              </button>
                                            )}
                                            {canDeleteProjects && (
                                              <button 
                                                onClick={async () => {
                                                  const ok = await confirm({
                                                    title: 'Delete Project',
                                                    message: `Are you sure you want to delete project "${proj.name || proj.title}"?`,
                                                    variant: 'danger',
                                                    confirmText: 'Delete Project'
                                                  });
                                                  if (ok) {
                                                    deleteProject(proj.id || proj.name, client.id);
                                                  }
                                                }} 
                                                className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer" 
                                                title="Delete Project"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                        <div className="flex flex-col gap-1.5 mt-2">
                                          {proj.category && (
                                            <div className="flex items-center justify-between text-[11px]">
                                              <span className="text-gray-500 font-medium">Category:</span>
                                              <span className="font-semibold text-gray-700">{proj.category}</span>
                                            </div>
                                          )}
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="text-gray-500 font-medium">Budget:</span>
                                            <span className="font-bold text-emerald-700">₹{parseFloat(proj.budget || '0').toLocaleString()}</span>
                                          </div>
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="text-gray-500 font-medium">Deadline:</span>
                                            <span className="font-bold text-gray-700">{formatDate(proj.deadline, dateFormat)}</span>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="bg-white/40 border border-white/50 rounded-xl p-6 text-center">
                                  <p className="text-sm text-gray-500 font-medium">No active projects linked to this client.</p>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })()}
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={filteredClients.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
          itemsPerPageOptions={[10, 25, 50, 100]}
          itemName="clients"
        />
      </div>

      {/* Add / Edit Client Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={handleCloseModal}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30">
              <h2 className="text-xl font-bold text-gray-800">
                {editingClientId ? 'Edit Client' : 'Add New Client'}
              </h2>
              <button onClick={handleCloseModal} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSaveClient} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {clientModalError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>{clientModalError}</span>
                </div>
              )}
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Company Name <span className="text-rose-500">*</span></label>
                  <input required type="text" value={formData.company} onChange={e => setFormData({...formData, company: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Primary Contact</label>
                    <input type="text" value={formData.contact} onChange={e => setFormData({...formData, contact: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Status</label>
                    <SearchableSelect
                      value={formData.status}
                      onChange={val => setFormData({...formData, status: val})}
                      options={[
                        { value: 'Onboarding', label: 'Onboarding' },
                        { value: 'Active', label: 'Active' },
                        { value: 'Inactive', label: 'Inactive' }
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Email</label>
                    <input type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="client@company.com" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Phone <span className="text-rose-500">*</span></label>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <SearchableSelect
                        value={countryCode}
                        onChange={setCountryCode}
                        options={countryCodes.map(cc => ({
                          value: cc.code,
                          label: `${cc.flag} ${cc.code} (${cc.country})`,
                          displayLabel: `${cc.flag} ${cc.code}`
                        }))}
                        className="w-[100px] min-w-[100px] shrink-0"
                        placeholder="+91"
                      />
                      <input 
                        required 
                        type="tel" 
                        value={formData.phone} 
                        onChange={e => setFormData({...formData, phone: e.target.value})} 
                        className="w-full min-w-0 h-[38px] px-3 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" 
                        placeholder="98765 43210" 
                      />
                    </div>
                  </div>
                </div>

                {/* Client Payment Profile Section */}
                <div className="mt-6 pt-4 border-t border-white/40">
                  <h3 className="text-sm font-bold text-gray-800 mb-4 flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                    Client Payment Profile
                  </h3>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Payment Status</label>
                      <div className="flex gap-2">
                        <select 
                          value={formData.trafficLight} 
                          onChange={e => setFormData({...formData, trafficLight: e.target.value})} 
                          disabled={currentUserRole === 'Sales'}
                          className="flex-1 px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          <option value="Green">🟢 Green - Trusted / Regular</option>
                          <option value="Yellow">🟡 Yellow - Partial Advance</option>
                          <option value="Red">🔴 Red - Advance Required</option>
                        </select>
                        {currentUserRole === 'Sales' && (
                          <button type="button" onClick={() => toast.success('Status change request sent to Admin!')} className="px-3 py-2 bg-primary/10 text-primary hover:bg-primary/20 rounded-xl text-xs font-bold transition-colors">
                            Request Change
                          </button>
                        )}
                      </div>
                    </div>
                    
                    <div className="col-span-2 sm:col-span-1">
                      <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Advance Required (%)</label>
                      <input 
                        type="number" 
                        min="0" max="100" 
                        value={formData.advanceRequired} 
                        onChange={e => setFormData({...formData, advanceRequired: parseInt(e.target.value) || 0})} 
                        className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" 
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Billing Type</label>
                      <select 
                        value={formData.billingType} 
                        onChange={e => setFormData({...formData, billingType: e.target.value})} 
                        className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                      >
                        <option value="Monthly Billing">Monthly Billing</option>
                        <option value="Per Project">Per Project</option>
                        <option value="Advance Payment">Advance Payment</option>
                      </select>
                    </div>

                    <div className="col-span-2 flex gap-6">
                      <label className="flex items-center gap-2 cursor-pointer group">
                        <div className="relative flex items-center justify-center">
                          <input type="checkbox" checked={formData.workStartAllowed} onChange={e => setFormData({...formData, workStartAllowed: e.target.checked})} className="peer sr-only" />
                          <div className="w-5 h-5 border-2 border-gray-300 rounded peer-checked:bg-emerald-500 peer-checked:border-emerald-500 transition-colors"></div>
                          <Check className="w-3.5 h-3.5 text-white absolute opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
                        </div>
                        <span className="text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors">Work Start Allowed</span>
                      </label>
                      
                      <label className="flex items-center gap-2 cursor-pointer group">
                        <div className="relative flex items-center justify-center">
                          <input type="checkbox" checked={formData.deliveryAllowed} onChange={e => setFormData({...formData, deliveryAllowed: e.target.checked})} className="peer sr-only" />
                          <div className="w-5 h-5 border-2 border-gray-300 rounded peer-checked:bg-emerald-500 peer-checked:border-emerald-500 transition-colors"></div>
                          <Check className="w-3.5 h-3.5 text-white absolute opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
                        </div>
                        <span className="text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors">Delivery Allowed</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between pt-5 border-t border-white/40 mt-6">
                <div>
                  {editingClientId && canDeleteClients && (
                    <button
                      type="button"
                      onClick={() => {
                        handleDeleteClient(editingClientId);
                        handleCloseModal();
                      }}
                      className="px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl transition-all flex items-center gap-1.5 border border-rose-200 cursor-pointer shadow-2xs"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Client
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={handleCloseModal} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/50 rounded-xl transition-all border border-transparent hover:border-gray-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-6 py-2 text-sm font-semibold text-white bg-primary hover:bg-primary rounded-xl transition-all shadow-md cursor-pointer">
                    {editingClientId ? 'Save Changes' : 'Create Client'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Project Modal */}
      {isProjectModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={handleCloseProjectModal}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30">
              <h2 className="text-lg font-bold text-gray-800">
                {editingProjectIndex !== null ? 'Edit Project' : 'Add New Project'}
              </h2>
              <button onClick={handleCloseProjectModal} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSaveProject} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Project Name <span className="text-rose-500">*</span></label>
                  <input required type="text" value={projectFormData.name} onChange={e => setProjectFormData({...projectFormData, name: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="e.g. Website Redesign" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Category</label>
                  <SearchableSelect
                    value={projectFormData.category}
                    onChange={val => setProjectFormData({...projectFormData, category: val})}
                    options={[
                      { value: 'Designing', label: 'Designing' },
                      { value: 'Printing', label: 'Printing' },
                      { value: 'Des+Print', label: 'Des+Print' },
                      { value: 'Social Media', label: 'Social Media' }
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Status</label>
                  <select
                    disabled={!canCreateEditProjects}
                    value={projectFormData.status}
                    onChange={e => setProjectFormData({...projectFormData, status: e.target.value})}
                    className={`w-full px-3 py-2 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all ${canCreateEditProjects ? 'bg-white/50 text-gray-800 cursor-pointer' : 'bg-gray-100/50 text-gray-400 cursor-not-allowed'}`}
                  >
                    <option value="Planning">Planning</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Active">Active</option>
                    <option value="On Hold">On Hold</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Budget (₹) <span className="text-rose-500">*</span></label>
                  <input required type="number" value={projectFormData.budget} onChange={e => setProjectFormData({...projectFormData, budget: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="500000" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Deadline <span className="text-rose-500">*</span></label>
                <input required type="date" value={projectFormData.deadline} onChange={e => setProjectFormData({...projectFormData, deadline: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
              </div>
              
              <div className="flex items-center justify-between pt-5 border-t border-white/40 mt-6">
                <div>
                  {editingProjectIndex !== null && canDeleteProjects && projectClientId && (
                    <button
                      type="button"
                      onClick={async () => {
                        const client = clients.find(c => c.id === projectClientId);
                        const proj = client?.projects?.[editingProjectIndex];
                        if (proj) {
                          const ok = await confirm({
                            title: 'Delete Project',
                            message: `Are you sure you want to delete project "${proj.name || proj.title}"?`,
                            variant: 'danger',
                            confirmText: 'Delete Project'
                          });
                          if (ok) {
                            deleteProject(proj.id || proj.name, projectClientId);
                            handleCloseProjectModal();
                          }
                        }
                      }}
                      className="px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl transition-all flex items-center gap-1.5 border border-rose-200 cursor-pointer shadow-2xs"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Project
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={handleCloseProjectModal} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/50 rounded-xl transition-all border border-transparent hover:border-gray-200 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" className="px-6 py-2 text-sm font-semibold text-white bg-primary hover:bg-primary rounded-xl transition-all shadow-md cursor-pointer">
                    {editingProjectIndex !== null ? 'Save Changes' : 'Add Project'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
