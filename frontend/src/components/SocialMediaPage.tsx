import { useState, useMemo } from 'react';
import { Megaphone, Calendar as CalendarIcon, Plus, X, Maximize, Minimize, Search, Trash2 } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { useData } from '../context/DataContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/dateFormatter';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';

export function SocialMediaPage() {
  const { dateFormat } = useSettings();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { clients, projects, updateProject, addProject, deleteProject, currentUserRole, hasPermission } = useData();
  const canManageSM = hasPermission(currentUserRole, 'Manage Social Posts');
  const canDeleteSMProject = canManageSM || hasPermission(currentUserRole, 'Delete Projects');
  
  // Add SM Project Modal State
  const [isAddProjectModalOpen, setIsAddProjectModalOpen] = useState(false);
  const [selectedClientIdForSM, setSelectedClientIdForSM] = useState('');
  const [newProjectForm, setNewProjectForm] = useState({
    name: '',
    status: 'Active',
    budget: '',
    deadline: ''
  });

  const handleSaveNewProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientIdForSM || !newProjectForm.name.trim()) return;
    try {
      await addProject(selectedClientIdForSM, {
        ...newProjectForm,
        category: 'Social Media'
      });
      setIsAddProjectModalOpen(false);
      setNewProjectForm({ name: '', status: 'Active', budget: '', deadline: '' });
      setSelectedClientIdForSM('');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create Social Media project.');
    }
  };

  const handleDeleteProject = async (proj: any) => {
    if (!canDeleteSMProject) return;
    const ok = await confirm({
      title: 'Delete Social Media Project',
      message: `Are you sure you want to delete "${proj.name || 'this project'}" and its content calendar? This action cannot be undone.`,
      variant: 'danger',
      confirmText: 'Delete Project'
    });
    if (!ok) return;
    try {
      await deleteProject(proj.id || proj.name, proj.clientId);
      if (activeProject && (activeProject.id === proj.id || activeProject.name === proj.name)) {
        handleCloseCalendar();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete Social Media project.');
    }
  };
  
  // Extract Social Media projects
  const smProjects = useMemo(() => {
    const list: any[] = [];
    const seenIds = new Set<string>();

    // 1. Collect from standalone projects state
    (projects || []).forEach((proj: any) => {
      if (proj.category === 'Social Media' && proj.id && !seenIds.has(proj.id)) {
        seenIds.add(proj.id);
        const cId = proj.clientId || proj.client_id;
        const client = clients.find(c => c.id === cId);
        list.push({
          ...proj,
          clientId: cId || client?.id || '',
          clientName: client?.company || client?.name || 'Unknown Client',
          clientContact: client?.contact || '',
          originalProjectIndex: (client?.projects || []).findIndex((p: any) => p.id === proj.id),
          contentCalendar: Array.isArray(proj.contentCalendar) ? proj.contentCalendar : (Array.isArray(proj.content_calendar) ? proj.content_calendar : [])
        });
      }
    });

    // 2. Also check client.projects
    clients.forEach(client => {
      if (client.projects && client.projects.length > 0) {
        client.projects.forEach((proj: any, idx: number) => {
          if (proj.category === 'Social Media') {
            const pid = proj.id;
            if (pid && seenIds.has(pid)) return;
            if (pid) seenIds.add(pid);
            list.push({
              ...proj,
              clientId: client.id,
              clientName: client.company || client.name || '',
              clientContact: client.contact || '',
              originalProjectIndex: idx,
              contentCalendar: Array.isArray(proj.contentCalendar) ? proj.contentCalendar : (Array.isArray(proj.content_calendar) ? proj.content_calendar : [])
            });
          }
        });
      }
    });
    return list;
  }, [clients, projects]);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterClient, setFilterClient] = useState('All');

  const uniqueClients = useMemo(() => {
    const clients = new Set(smProjects.map(p => p.clientName));
    return Array.from(clients).sort();
  }, [smProjects]);

  const resetFilters = () => {
    setSearchTerm('');
    setFilterClient('All');
  };
  
  const filteredProjects = useMemo(() => {
    return smProjects.filter(p => {
      const sLower = searchTerm.toLowerCase();
      const matchSearch = (p.name || '').toLowerCase().includes(sLower) || 
                          (p.clientName || '').toLowerCase().includes(sLower) ||
                          (p.category && p.category.toLowerCase().includes(sLower)) ||
                          (p.status && p.status.toLowerCase().includes(sLower));
      const matchClient = filterClient === 'All' || p.clientName === filterClient;
      return matchSearch && matchClient;
    });
  }, [smProjects, searchTerm, filterClient]);

  // Calendar Modal State
  const [activeProject, setActiveProject] = useState<any>(null);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [isBulkAddModalOpen, setIsBulkAddModalOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [bulkStartDate, setBulkStartDate] = useState('');
  const [bulkEndDate, setBulkEndDate] = useState('');
  const [bulkSelectedDays, setBulkSelectedDays] = useState<number[]>([1, 3, 5]); // Mon, Wed, Fri
  const [bulkFormatType, setBulkFormatType] = useState('Post');
  const [bulkAddTab, setBulkAddTab] = useState<'range' | 'visual'>('range');
  const [visualSelectedDates, setVisualSelectedDates] = useState<string[]>([]);
  const [visualCurrentMonth, setVisualCurrentMonth] = useState<Date>(new Date());
  const [inlineEdit, setInlineEdit] = useState<{ id: string; field: string; value: string } | null>(null);

  const [newItemForm, setNewItemForm] = useState({
    title: '',
    type: 'Post',
    status: 'To Do',
    date: ''
  });

  const handleOpenCalendar = (project: any) => {
    setActiveProject(project);
    setIsCalendarModalOpen(true);
  };

  const handleCloseCalendar = () => {
    setIsCalendarModalOpen(false);
    setActiveProject(null);
    setIsAddingItem(false);
    setIsFullScreen(false);
  };

  const persistCalendarUpdate = async (updatedCalendar: any[]): Promise<boolean> => {
    if (!activeProject) return false;
    const prevSnapshot = activeProject;
    const updatedProjectData = { ...activeProject, contentCalendar: updatedCalendar };
    const { clientId, clientName, clientContact, originalProjectIndex, ...pureProjectData } = updatedProjectData;
    setActiveProject(updatedProjectData);
    try {
      await updateProject(activeProject.clientId, activeProject.id || activeProject.originalProjectIndex, { ...pureProjectData, id: activeProject.id });
      return true;
    } catch (err: any) {
      setActiveProject(prevSnapshot);
      toast.error(err?.message || 'Failed to save content calendar changes.');
      return false;
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;

    const newItem = {
      ...newItemForm,
      id: Math.random().toString(36).substr(2, 9),
    };

    const updatedCalendar = [...(activeProject.contentCalendar || []), newItem];
    if (await persistCalendarUpdate(updatedCalendar)) {
      setIsAddingItem(false);
      setNewItemForm({ title: '', type: 'Post', status: 'To Do', date: '' });
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!activeProject) return;
    const updatedCalendar = (activeProject.contentCalendar || []).filter((item: any) => item.id !== itemId);
    await persistCalendarUpdate(updatedCalendar);
  };

  const handleGenerateBulkSlots = async () => {
    if (!bulkStartDate || !bulkEndDate || !activeProject) return;
    
    const start = new Date(/^\d{4}-\d{2}-\d{2}$/.test(bulkStartDate.trim()) ? `${bulkStartDate.trim()}T00:00:00` : bulkStartDate);
    const end = new Date(/^\d{4}-\d{2}-\d{2}$/.test(bulkEndDate.trim()) ? `${bulkEndDate.trim()}T00:00:00` : bulkEndDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return;

    const generated = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      if (bulkSelectedDays.includes(d.getDay())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        generated.push({
          id: `bulk-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          title: `Bulk ${bulkFormatType}`,
          type: bulkFormatType,
          status: 'To Do',
          date: `${yyyy}-${mm}-${dd}`
        });
      }
    }

    if (generated.length === 0) return;

    const updatedCalendar = [...(activeProject.contentCalendar || []), ...generated];
    if (await persistCalendarUpdate(updatedCalendar)) {
      setIsBulkAddModalOpen(false);
    }
  };

  const handleGenerateVisualSlots = async () => {
    if (visualSelectedDates.length === 0 || !activeProject) return;

    const generated = visualSelectedDates.map(dateStr => {
      return {
        id: `bulk-vis-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        title: `Visual ${bulkFormatType}`,
        type: bulkFormatType,
        status: 'To Do',
        date: dateStr
      };
    });

    const updatedCalendar = [...(activeProject.contentCalendar || []), ...generated];
    if (await persistCalendarUpdate(updatedCalendar)) {
      setIsBulkAddModalOpen(false);
    }
  };

  const toggleBulkDay = (dayIdx: number) => {
    if (bulkSelectedDays.includes(dayIdx)) {
      setBulkSelectedDays(bulkSelectedDays.filter(d => d !== dayIdx));
    } else {
      setBulkSelectedDays([...bulkSelectedDays, dayIdx]);
    }
  };

  const daysConfig = [
    { label: "M", index: 1 },
    { label: "T", index: 2 },
    { label: "W", index: 3 },
    { label: "T", index: 4 },
    { label: "F", index: 5 },
    { label: "S", index: 6 },
    { label: "S", index: 0 },
  ];

  // Calendar rendering helpers
  const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();
  
  const generateCalendarDays = () => {
    const year = visualCurrentMonth.getFullYear();
    const month = visualCurrentMonth.getMonth();
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    
    const days = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      days.push(dateStr);
    }
    return days;
  };

  const toggleVisualDate = (dateStr: string) => {
    if (visualSelectedDates.includes(dateStr)) {
      setVisualSelectedDates(visualSelectedDates.filter(d => d !== dateStr));
    } else {
      setVisualSelectedDates([...visualSelectedDates, dateStr]);
    }
  };

  const getTypeColor = (type: string) => {
    switch(type) {
      case 'Post': return 'bg-primary/10 text-primary';
      case 'Reel': return 'bg-primary/10 text-primary';
      case 'Story': return 'bg-orange-100 text-orange-700';
      case 'Carousel': return 'bg-purple-100 text-purple-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  return (
    <div className="w-full relative">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 tracking-tight flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-primary" />
            Social Media
          </h1>
          <p className="text-gray-500 mt-1 text-sm font-medium">
            Manage your social media projects and their content calendars.
          </p>
        </div>
        <div className="flex items-center gap-4">
          {(searchTerm !== '' || filterClient !== 'All') && (
            <button 
              onClick={resetFilters}
              className="px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-sm font-bold transition-all flex items-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                Clear Filters
              </button>
          )}
          {canManageSM && (
            <button
              onClick={() => {
                setSelectedClientIdForSM(clients[0]?.id || '');
                setIsAddProjectModalOpen(true);
              }}
              className="px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg transition-all hover:-translate-y-0.5 flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Social Media Project
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="glass-panel border border-white/60 rounded-2xl shadow-sm mb-6 p-3 sm:p-4 bg-white/40 backdrop-blur-md flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input 
            type="text" 
            placeholder="Search projects by name..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white/70 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-400"
          />
        </div>
        
        <div className="w-full sm:w-60 shrink-0">
          <SearchableSelect
            value={filterClient}
            onChange={setFilterClient}
            options={sortSelectOptions([
              { value: 'All', label: 'All Clients' },
              ...uniqueClients.map(c => ({ value: c, label: c }))
            ])}
          />
        </div>

        {(searchTerm !== '' || filterClient !== 'All') && (
          <button 
            onClick={resetFilters}
            className="px-3.5 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-600 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
            Clear Filters
          </button>
        )}
      </div>

      <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
        <div className="overflow-x-auto flex-1 p-1">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                <th className="py-4 px-6">#</th>
                <th className="py-4 px-6">Project Name</th>
                <th className="py-4 px-6">Client Name</th>
                <th className="py-4 px-6 text-center">Posts Planned</th>
                <th className="py-4 px-6 text-center">Status</th>
                <th className="py-4 px-6 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredProjects.length > 0 ? (
                filteredProjects.map((proj, idx) => (
                  <tr key={idx} className="hover:bg-white/60 transition-colors group">
                    <td className="py-4 px-6 text-gray-400 font-medium">{idx + 1}</td>
                    <td className="py-4 px-6 text-sm font-bold text-gray-800">{proj.name}</td>
                    <td className="py-4 px-6 text-gray-500 font-medium">{proj.clientName}</td>
                    <td className="py-4 px-6 text-center font-bold text-gray-800">{proj.contentCalendar?.length || 0}</td>
                    <td className="py-4 px-6 text-center">
                      <span className="bg-primary/10 text-primary px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider">{proj.status}</span>
                    </td>
                    <td className="py-4 px-6 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button 
                          type="button"
                          onClick={() => handleOpenCalendar(proj)}
                          className="px-4 py-1.5 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2 cursor-pointer"
                        >
                          <CalendarIcon className="w-3.5 h-3.5" />
                          Calendar
                        </button>
                        {canDeleteSMProject && (
                          <button
                            type="button"
                            onClick={() => handleDeleteProject(proj)}
                            className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700 transition-colors cursor-pointer"
                            title="Delete Project"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center justify-center">
                      <Megaphone className="w-12 h-12 text-gray-300 mb-4" />
                      <p>No social media projects found.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Content Calendar Modal */}
      {isCalendarModalOpen && activeProject && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={handleCloseCalendar}></div>
          <div className={`relative bg-[#f8fafc] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 transition-all ${
            isFullScreen 
              ? 'w-full h-[calc(100vh-2rem)] rounded-xl' 
              : 'w-full max-w-[1400px] max-h-[85vh] rounded-2xl'
          }`}>
            
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-gray-200 bg-white">
              <div>
                <h2 className="text-xl font-bold text-gray-800 tracking-tight flex items-center gap-2">
                  <CalendarIcon className="w-5 h-5 text-primary" />
                  Content Calendar
                </h2>
                <p className="text-sm font-semibold text-gray-500 mt-1">{activeProject.name} • {activeProject.clientName}</p>
              </div>
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => {
                    const today = new Date().toISOString().split('T')[0];
                    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
                    setBulkStartDate(today);
                    setBulkEndDate(nextWeek);
                    setBulkSelectedDays([1, 3, 5]);
                    setIsBulkAddModalOpen(true);
                  }}
                  className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-bold rounded-xl hover:bg-gray-50 transition-colors flex items-center gap-2"
                >
                  Bulk Add
                </button>
                <button 
                  onClick={() => setIsAddingItem(true)}
                  className="px-4 py-2 bg-gray-900 text-white text-sm font-bold rounded-xl hover:bg-gray-800 transition-colors flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" /> Add Idea
                </button>
                <div className="w-px h-6 bg-gray-200 mx-1"></div>
                <button onClick={() => setIsFullScreen(!isFullScreen)} className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-colors" title={isFullScreen ? "Exit Full Screen" : "Full Screen"}>
                  {isFullScreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                </button>
                <button onClick={handleCloseCalendar} className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto p-6 relative">
              {isAddingItem && (
                <div className="mb-6 p-5 bg-white border border-gray-200 rounded-2xl shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-bold text-gray-800">New Content Idea</h3>
                    <button onClick={() => setIsAddingItem(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4"/></button>
                  </div>
                  <form onSubmit={handleSaveItem} className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="md:col-span-2">
                      <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">Title / Concept <span className="text-rose-500">*</span></label>
                      <input required type="text" value={newItemForm.title} onChange={e => setNewItemForm({...newItemForm, title: e.target.value})} className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50" placeholder="e.g. Product Launch Reel" />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">Type</label>
                      <select value={newItemForm.type} onChange={e => setNewItemForm({...newItemForm, type: e.target.value})} className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50">
                        <option value="Post">Post</option>
                        <option value="Reel">Reel</option>
                        <option value="Story">Story</option>
                        <option value="Carousel">Carousel</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-gray-500 uppercase mb-1 block">Scheduled Date</label>
                      <input type="date" value={newItemForm.date} onChange={e => setNewItemForm({...newItemForm, date: e.target.value})} className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50" />
                    </div>
                    <div className="md:col-span-4 flex justify-end mt-2">
                      <button type="submit" className="px-5 py-2 bg-primary text-white text-sm font-bold rounded-xl hover:bg-primary transition-colors">Save Content</button>
                    </div>
                  </form>
                </div>
              )}

              <div className="bg-white/40 border border-gray-200 rounded-[2rem] shadow-sm overflow-hidden backdrop-blur-md">
                {!activeProject.contentCalendar || activeProject.contentCalendar.length === 0 ? (
                  <div className="py-12 text-center border-2 border-dashed border-gray-200 rounded-2xl m-6">
                    <CalendarIcon className="w-8 h-8 text-gray-300 mx-auto mb-3" />
                    <h3 className="font-bold text-gray-700 mb-1">Calendar is empty</h3>
                    <p className="text-sm text-gray-500">Click 'Add Idea' to start planning content.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-center border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                          <th className="py-4 px-5 text-center whitespace-nowrap">Schedule</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Type</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Topic / Concept</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Brand Person</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Script</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Shoot</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Editing</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Thumbnail</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Caption</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Instagram Status</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Issues</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Approval & Status</th>
                          <th className="py-4 px-5 text-center whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {[...(activeProject.contentCalendar || [])].sort((a, b) => (new Date(a.date || '').getTime() || 0) - (new Date(b.date || '').getTime() || 0)).map((item: any) => {
                          
                          const saveInlineEdit = async (field: string, value: string) => {
                            const updatedCalendar = activeProject.contentCalendar.map((x: any) =>
                              x.id === item.id ? { ...x, [field]: value } : x
                            );
                            setInlineEdit(null);
                            await persistCalendarUpdate(updatedCalendar);
                          };

                          const startEdit = (e: React.MouseEvent, field: string, value: string) => {
                            e.stopPropagation();
                            setInlineEdit({ id: item.id, field, value: value || '' });
                          };

                          const isEd = (field: string) => inlineEdit?.id === item.id && inlineEdit?.field === field;

                          const InlineText = ({ field, value, placeholder }: { field: string; value?: string; placeholder?: string }) =>
                            isEd(field) ? (
                              <input
                                autoFocus
                                type="text"
                                value={inlineEdit!.value}
                                onChange={e => setInlineEdit({ ...inlineEdit!, value: e.target.value })}
                                onBlur={() => saveInlineEdit(field, inlineEdit!.value)}
                                onKeyDown={e => { if (e.key === 'Enter') saveInlineEdit(field, inlineEdit!.value); if (e.key === 'Escape') setInlineEdit(null); }}
                                onClick={e => e.stopPropagation()}
                                className="w-full px-2 py-1 bg-primary/10 border border-primary rounded-lg text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/50 text-center"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={e => startEdit(e, field, value || '')}
                                className="w-full cursor-pointer hover:bg-gray-100 rounded px-1 py-0.5 transition-colors block text-center group/cell focus:outline-none focus:ring-2 focus:ring-primary/40"
                                title="Click to edit"
                              >
                                {value || <span className="text-gray-400 italic text-[10px]">{placeholder || 'Click to add'}</span>}
                                <span className="ml-1 opacity-0 group-hover/cell:opacity-50 transition-opacity text-[9px]">✏️</span>
                              </button>
                            );

                          const InlineDate = ({ field, value }: { field: string; value?: string }) =>
                            isEd(field) ? (
                              <input
                                autoFocus
                                type="date"
                                value={inlineEdit!.value}
                                onChange={e => setInlineEdit({ ...inlineEdit!, value: e.target.value })}
                                onBlur={() => saveInlineEdit(field, inlineEdit!.value)}
                                onKeyDown={e => { if (e.key === 'Escape') setInlineEdit(null); }}
                                onClick={e => e.stopPropagation()}
                                className="px-2 py-1 bg-primary/10 border border-primary rounded-lg text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/50"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={e => startEdit(e, field, value || '')}
                                className="cursor-pointer hover:bg-gray-100 rounded px-1 py-0.5 transition-colors inline-flex items-center gap-1 group/dc flex-col focus:outline-none focus:ring-2 focus:ring-primary/40"
                                title="Click to edit date"
                              >
                                {value ? (
                                  <>
                                    <span className="text-[11px] font-extrabold text-gray-800">{formatDate(value, dateFormat)}</span>
                                    <span className="text-[9px] font-bold text-primary bg-primary/10 px-1.5 rounded">
                                      {new Date(/^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? `${value.trim()}T00:00:00` : value).toLocaleDateString("en-US", { weekday: "short" })}
                                    </span>
                                  </>
                                ) : <span className="text-gray-400 text-[10px] italic hover:text-primary transition-colors">+ Date</span>}
                                <span className="opacity-0 group-hover/dc:opacity-50 transition-opacity text-[9px]">✏️</span>
                              </button>
                            );

                          const InlineLink = ({ field, value, label }: { field: string; value?: string; label: string }) =>
                            isEd(field) ? (
                              <input 
                                autoFocus 
                                type="text" 
                                value={inlineEdit!.value} 
                                onChange={e => setInlineEdit({ ...inlineEdit!, value: e.target.value })} 
                                onBlur={() => saveInlineEdit(field, inlineEdit!.value)} 
                                onKeyDown={e => { if (e.key === 'Enter') saveInlineEdit(field, inlineEdit!.value); if (e.key === 'Escape') setInlineEdit(null); }} 
                                onClick={e => e.stopPropagation()} 
                                placeholder="Paste URL..." 
                                className="w-full max-w-[120px] px-2 py-1 bg-primary/10 border border-primary rounded-lg text-[10px] font-bold focus:outline-none focus:ring-1 focus:ring-primary/50" 
                              />
                            ) : value ? (
                              <div className="flex items-center justify-center gap-0.5 group/lc">
                                <a href={value} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="px-2 py-0.5 font-bold rounded-md text-[10px] flex items-center gap-1 border bg-primary/10 text-primary border-primary hover:bg-primary/10">{label}</a>
                                <button onClick={e => startEdit(e, field, value)} className="opacity-0 group-hover/lc:opacity-60 text-[9px] hover:opacity-100 transition-opacity ml-0.5">✏️</button>
                              </div>
                            ) : (
                              <button onClick={e => startEdit(e, field, '')} className="text-gray-400 text-[10px] italic hover:text-primary transition-colors">+ {label}</button>
                            );

                          const InlineStatus = ({ field, value, options }: { field: string; value?: string; options: string[] }) => (
                            <select 
                              value={value || ''}
                              onChange={(e) => saveInlineEdit(field, e.target.value)}
                              onClick={e => e.stopPropagation()}
                              className={`text-[10px] font-bold px-2 py-1 rounded-md border focus:outline-none cursor-pointer appearance-none text-center ${
                                value === 'Done' || value === 'Published' || value === 'Approved' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 
                                value === 'In Progress' ? 'bg-primary/10 text-primary border-primary' :
                                value === 'Pending' || value === 'Pending Approval' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                'bg-gray-50 text-gray-700 border-gray-200'
                              }`}
                            >
                              <option value="">Select...</option>
                              {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                          );

                          return (
                            <tr key={item.id} className="hover:bg-gray-50/50 transition-all group h-[80px]">
                              <td className="px-5 py-3">
                                <InlineDate field="date" value={item.date} />
                              </td>
                              <td className="px-5 py-3">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase ${getTypeColor(item.type)}`}>{item.type}</span>
                              </td>
                              <td className="px-5 py-3 max-w-[200px]">
                                <InlineText field="title" value={item.title} placeholder="Idea Name" />
                              </td>
                              <td className="px-5 py-3">
                                <InlineText field="brandPerson" value={item.brandPerson} placeholder="Assignee" />
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="scriptDate" value={item.scriptDate} />
                                  <InlineLink field="script" value={item.script} label="Doc" />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="shootDate" value={item.shootDate} />
                                  <InlineStatus field="shootStatus" value={item.shootStatus} options={['Pending', 'In Progress', 'Done']} />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="editingDate" value={item.editingDate} />
                                  <InlineStatus field="editingStatus" value={item.editingStatus} options={['Pending', 'In Progress', 'Done']} />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="thumbnailDate" value={item.thumbnailDate} />
                                  <InlineLink field="thumbnail" value={item.thumbnail} label="Asset" />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="captionDate" value={item.captionDate} />
                                  <InlineLink field="caption" value={item.caption} label="Doc" />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-1">
                                  <InlineDate field="postingDate" value={item.postingDate} />
                                  <InlineStatus field="instagramStatus" value={item.instagramStatus} options={['Pending', 'Drafted', 'Scheduled', 'Published']} />
                                </div>
                              </td>
                              <td className="px-5 py-3">
                                <InlineText field="issues" value={item.issues} placeholder="No issues" />
                              </td>
                              <td className="px-5 py-3">
                                <InlineStatus field="status" value={item.status} options={['To Do', 'In Progress', 'Pending Approval', 'Approved', 'Published']} />
                              </td>
                              <td className="px-5 py-3 text-center">
                                {canManageSM ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteItem(item.id)}
                                    className="p-1.5 text-rose-500 hover:text-rose-700 bg-rose-50/70 hover:bg-rose-100 transition-all rounded-lg cursor-pointer"
                                    title="Delete post"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                ) : (
                                  <span className="text-gray-300">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Social Media Project Modal */}
      {isAddProjectModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setIsAddProjectModalOpen(false)}></div>
          <div className="relative glass-panel border border-white/60 shadow-2xl rounded-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30">
              <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-primary" /> Add Social Media Project
              </h2>
              <button onClick={() => setIsAddProjectModalOpen(false)} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveNewProject} className="p-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Client <span className="text-rose-500">*</span></label>
                <SearchableSelect
                  value={selectedClientIdForSM}
                  onChange={setSelectedClientIdForSM}
                  options={sortSelectOptions(clients.map(c => ({ value: c.id, label: c.company || c.name || c.contact || 'Client' })))}
                  placeholder="Select client..."
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Project Name <span className="text-rose-500">*</span></label>
                <input
                  required
                  type="text"
                  value={newProjectForm.name}
                  onChange={e => setNewProjectForm({ ...newProjectForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                  placeholder="e.g. Instagram Q4 Campaign"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Status</label>
                  <select
                    value={newProjectForm.status}
                    onChange={e => setNewProjectForm({ ...newProjectForm, status: e.target.value })}
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                  >
                    <option value="Active">Active</option>
                    <option value="Planning">Planning</option>
                    <option value="On Hold">On Hold</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Monthly Budget (₹)</label>
                  <input
                    type="number"
                    value={newProjectForm.budget}
                    onChange={e => setNewProjectForm({ ...newProjectForm, budget: e.target.value })}
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                    placeholder="e.g. 15000"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Contract End / Deadline</label>
                <input
                  type="date"
                  value={newProjectForm.deadline}
                  onChange={e => setNewProjectForm({ ...newProjectForm, deadline: e.target.value })}
                  className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                />
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-white/40">
                <button type="button" onClick={() => setIsAddProjectModalOpen(false)} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/50 rounded-xl transition-all">
                  Cancel
                </button>
                <button type="submit" className="px-6 py-2 bg-primary text-white text-sm font-bold rounded-xl shadow-sm hover:bg-primary/90 transition-all">
                  Create Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Add Modal */}
      {isBulkAddModalOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setIsBulkAddModalOpen(false)}></div>
          <div className="relative bg-[#f8fafc] shadow-2xl rounded-2xl w-full max-w-[550px] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-8 py-6 border-b border-gray-200 bg-gray-50/50">
              <div>
                <h2 className="text-xl font-black text-gray-800 tracking-tight">Bulk Add Options</h2>
                <p className="text-xs text-gray-500 mt-1">Select dates visually or generate using a range</p>
              </div>
              <button onClick={() => setIsBulkAddModalOpen(false)} className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-200 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab Switcher */}
            <div className="flex border-b border-gray-200 bg-gray-100/50 p-2 gap-2">
              <button
                onClick={() => setBulkAddTab('range')}
                className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
                  bulkAddTab === 'range' ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:bg-gray-200'
                }`}
              >
                📅 Date Range & Weekdays
              </button>
              <button
                onClick={() => setBulkAddTab('visual')}
                className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
                  bulkAddTab === 'visual' ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:bg-gray-200'
                }`}
              >
                ✨ Visual Calendar Sync
              </button>
            </div>

            <div className="p-8 space-y-6 max-h-[60vh] overflow-y-auto">
              
              {bulkAddTab === 'range' ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">Start Date</label>
                      <input type="date" value={bulkStartDate} onChange={e => setBulkStartDate(e.target.value)} className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-primary/50 font-bold text-gray-700" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">End Date</label>
                      <input type="date" value={bulkEndDate} onChange={e => setBulkEndDate(e.target.value)} className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-primary/50 font-bold text-gray-700" />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-2">Days of the Week</label>
                    <div className="flex justify-between items-center gap-1.5 bg-white p-2 rounded-xl border border-gray-200 shadow-sm">
                      {daysConfig.map((day, i) => (
                        <button
                          key={i}
                          onClick={() => toggleBulkDay(day.index)}
                          className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-black transition-all border ${
                            bulkSelectedDays.includes(day.index) ? 'bg-primary text-white border-primary shadow-sm' : 'bg-gray-50 text-gray-400 border-gray-200 hover:bg-gray-100'
                          }`}
                        >
                          {day.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">Format Type</label>
                    <select value={bulkFormatType} onChange={e => setBulkFormatType(e.target.value)} className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-primary/50 font-bold text-gray-700">
                      <option value="Post">Post</option>
                      <option value="Reel">Reel</option>
                      <option value="Story">Story</option>
                      <option value="Carousel">Carousel</option>
                    </select>
                  </div>
                  <div className="flex justify-end pt-2">
                    <button onClick={handleGenerateBulkSlots} className="px-6 py-2.5 bg-primary text-white text-xs font-bold rounded-xl hover:bg-primary transition-colors shadow-md">
                      Generate Range Slots
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <p className="text-[11px] text-gray-500 text-center font-medium px-4">
                    Click on dates below to select them. A <span className="font-bold text-primary">{bulkFormatType}</span> slot will be added for each selected date.
                  </p>
                  
                  {/* Calendar Widget */}
                  <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm select-none">
                    <div className="flex items-center justify-between mb-4">
                      <button onClick={() => setVisualCurrentMonth(new Date(visualCurrentMonth.getFullYear(), visualCurrentMonth.getMonth() - 1, 1))} className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg">
                        &larr;
                      </button>
                      <div className="font-bold text-sm text-gray-700">
                        {visualCurrentMonth.toLocaleString('default', { month: 'long', year: 'numeric' })}
                      </div>
                      <button onClick={() => setVisualCurrentMonth(new Date(visualCurrentMonth.getFullYear(), visualCurrentMonth.getMonth() + 1, 1))} className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg">
                        &rarr;
                      </button>
                    </div>
                    
                    <div className="grid grid-cols-7 gap-1 mb-2 text-center">
                      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => (
                        <div key={day} className="text-[10px] font-bold text-gray-400 uppercase tracking-wider py-1">{day}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {generateCalendarDays().map((dateStr, i) => {
                        if (!dateStr) return <div key={`empty-${i}`} className="h-8"></div>;
                        const dayNum = parseInt(dateStr.split('-')[2]);
                        const isSelected = visualSelectedDates.includes(dateStr);
                        
                        return (
                          <button
                            key={dateStr}
                            onClick={() => toggleVisualDate(dateStr)}
                            className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center transition-all ${
                              isSelected ? 'bg-primary text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                            }`}
                          >
                            {dayNum}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">Format Type for Selected Dates</label>
                    <select value={bulkFormatType} onChange={e => setBulkFormatType(e.target.value)} className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-primary/50 font-bold text-gray-700">
                      <option value="Post">Post</option>
                      <option value="Reel">Reel</option>
                      <option value="Story">Story</option>
                      <option value="Carousel">Carousel</option>
                    </select>
                  </div>

                  <div className="flex justify-between items-center pt-2">
                    <span className="text-xs font-bold text-gray-500">{visualSelectedDates.length} date(s) selected</span>
                    <button onClick={handleGenerateVisualSlots} className="px-6 py-2.5 bg-primary text-white text-xs font-bold rounded-xl hover:bg-primary transition-colors shadow-md">
                      Sync {visualSelectedDates.length} Slots
                    </button>
                  </div>
                </div>
              )}
              
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
