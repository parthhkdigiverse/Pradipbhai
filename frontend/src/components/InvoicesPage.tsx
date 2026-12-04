import { useState, useMemo, useEffect } from 'react';
import { Search, Plus, X, FileText, Trash2, Calendar, FileCheck, CheckCircle, Edit2, Eye, Sparkles, Clock } from 'lucide-react';
import { useData, unifyDesPrintJobs } from '../context/DataContext';
import { useSettings } from '../context/SettingsContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/dateFormatter';
import { localDateStr, compareInvoicesByCreatedAsc } from '../utils/dateUtils';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';
import { InvoicePreviewModal } from './InvoicePreviewModal';
import { QuickAddClientModal } from './QuickAddClientModal';
import { JobDetailsModal } from './JobDetailsModal';
import { Pagination } from './Pagination';

export function InvoicesPage() {
  const { confirm } = useConfirm();
  const toast = useToast();
  const { invoices, addInvoice, updateInvoice, deleteInvoice, clients, jobs, products, activeFilterIntent, setActiveFilterIntent, currentUserRole, hasPermission } = useData();
  const { dateFormat } = useSettings();

  // Unify Des+Print paired jobs so each customer order has a single invoice tracking entry
  const unifiedJobs = useMemo(() => unifyDesPrintJobs(jobs), [jobs]);
  const canCreateEditInvoices = hasPermission(currentUserRole, 'Create/Edit Invoices');
  const canDeleteInvoices = hasPermission(currentUserRole, 'Delete Invoices');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterClient, setFilterClient] = useState('All');

  // View-only job details modal state
  const [viewOnlyJob, setViewOnlyJob] = useState<any | null>(null);

  // Quick Add Client Modal State
  const [isQuickClientModalOpen, setIsQuickClientModalOpen] = useState(false);
  const [quickClientName, setQuickClientName] = useState('');

  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterClient, filterDateFrom, filterDateTo]);

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setFilterClient('All');
    setFilterDateFrom('');
    setFilterDateTo('');
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPreviewInvoice, setSelectedPreviewInvoice] = useState<any>(null);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [customItems, setCustomItems] = useState<{ id: string; description: string; quantity: number; rate: number }[]>([]);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
    const [gstSavingId, setGstSavingId] = useState<string | null>(null);
  
  useEffect(() => {
    if (activeFilterIntent && activeFilterIntent.page === 'invoices') {
      const { filterKey, filterValue, jobId } = activeFilterIntent;
      if (filterKey === 'status' && filterValue) {
        setFilterStatus(filterValue);
      } else if (filterKey === 'openJobInvoice') {
        const targetJobId = jobId || filterValue || '';
        const matchedInvoice = (invoices || []).find(inv => inv && inv.jobIds && inv.jobIds.includes(targetJobId));
        if (matchedInvoice) {
          setSelectedPreviewInvoice(matchedInvoice);
        } else {
          const targetJob = (jobs || []).find(j => j && j.id === targetJobId);
          if (targetJob) {
            setSelectedClientId(targetJob.clientId);
            setSelectedJobIds([targetJob.id]);
            setFormData({
              issueDate: new Date().toISOString().split('T')[0],
              dueDate: '',
              taxRate: '0',
              invoiceType: 'Standard',
              notes: '',
            });
            setIsModalOpen(true);
          }
        }
      }
      
      setActiveFilterIntent(null);
    }
  }, [activeFilterIntent, invoices, jobs, setActiveFilterIntent]);

  const [formData, setFormData] = useState({
    issueDate: new Date().toISOString().split('T')[0],
    dueDate: '',
    taxRate: '0',
    invoiceType: 'Standard',
    notes: '',
  });

  const handleAddCustomItem = () => {
    setCustomItems(prev => [
      ...prev,
      { id: Math.random().toString(36).substr(2, 9), description: '', quantity: 1, rate: 0 }
    ]);
  };

  const handleUpdateCustomItem = (id: string, field: 'description' | 'quantity' | 'rate', value: any) => {
    setCustomItems(prev => (prev || []).map(item => {
      if (item.id === id) {
        const updated = { ...item, [field]: value };
        if (field === 'description' && typeof value === 'string' && value.trim()) {
          const matchedProduct = (products || []).find(p => p && p.name && p.name.toLowerCase().trim() === value.toLowerCase().trim());
          if (matchedProduct && matchedProduct.price !== undefined && matchedProduct.price !== null) {
            if (!item.rate || item.rate === 0) {
              updated.rate = Number(matchedProduct.price) || 0;
            }
          }
        }
        return updated;
      }
      return item;
    }));
  };

  const handleRemoveCustomItem = (id: string) => {
    setCustomItems(prev => prev.filter(item => item.id !== id));
  };

  // Compute next sequential invoice number (e.g. INV-001, INV-002...)
  const getNextInvoiceNumber = (prefix: string = 'INV', customInvoicesList: any[] = invoices) => {
    const regex = new RegExp(`^${prefix}-(\\d+)`, 'i');
    let maxNum = 0;
    for (const inv of (customInvoicesList || [])) {
      if (inv?.invoiceNumber) {
        const match = String(inv.invoiceNumber).match(regex);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    }
    return `${prefix}-${(maxNum + 1).toString().padStart(3, '0')}`;
  };

  // Merge formal saved invoices with all jobs from Reports so the Invoices page shows everything
  const allInvoiceItems = useMemo(() => {
    // 1. Formal saved invoices
    const list: any[] = (invoices || []).map(inv => ({
      ...inv,
      isJobFallback: false,
      isInvoiceMade: true
    }));

    // 2. Add jobs that don't have a formal invoice yet (using unified jobs so Des+Print is 1 invoice)
    (unifiedJobs || []).forEach(job => {
      const alreadyInvoiced = list.some(inv => {
        if (!inv.jobIds || !Array.isArray(inv.jobIds)) return false;
        if (job.pairedJobIds) {
          return job.pairedJobIds.some((pId: string) => inv.jobIds.includes(pId));
        }
        return inv.jobIds.includes(job.id);
      });

      if (!alreadyInvoiced) {
        const subtotal = job.totalAmount || 0;
        const jobIdsList = job.pairedJobIds || [job.id];
        list.push({
          id: `preview-${job.id}`,
          jobId: job.id,
          invoiceNumber: `DRAFT-${String(job.id).slice(-6).toUpperCase()}`,
          clientId: job.clientId,
          jobIds: jobIdsList,
          items: [
            {
              id: job.id,
              description: job.title || 'Job Item',
              quantity: 1,
              rate: subtotal,
              amount: subtotal,
              isJob: true,
              jobId: job.id
            }
          ],
          subtotal,
          tax: 0,
          total: subtotal,
          status: 'Not Made',
          paymentStatus: job.paymentStatus || 'Unpaid',
          issueDate: job.createdAt ? job.createdAt.split('T')[0] : new Date().toISOString().split('T')[0],
          dueDate: job.dueDate || '',
          invoiceType: 'Standard',
          taxRate: '0',
          isJobFallback: true,
          isInvoiceMade: false,
          jobRef: job
        });
      }
    });

    list.sort((a, b) => compareInvoicesByCreatedAsc(b, a));
    return list;
  }, [invoices, unifiedJobs]);

  const filteredInvoices = useMemo(() => {
    return allInvoiceItems.filter(inv => {
      if (!inv) return false;
      const sLower = searchTerm.toLowerCase();
      const clientName = (clients || []).find(c => c && c.id === inv.clientId)?.company || '';
      const jobTitles = (inv.jobIds || []).map((jId: string) => {
        const j = (jobs || []).find((x: any) => x && x.id === jId);
        return j ? j.title : '';
      }).join(' ');

      const matchSearch = (inv.invoiceNumber || '').toLowerCase().includes(sLower) ||
                          (inv.status || '').toLowerCase().includes(sLower) ||
                          clientName.toLowerCase().includes(sLower) ||
                          jobTitles.toLowerCase().includes(sLower) ||
                          (inv.notes || '').toLowerCase().includes(sLower) ||
                          (inv.total && inv.total.toString().includes(sLower)) ||
                          (inv.issueDate && inv.issueDate.includes(sLower)) ||
                          (inv.dueDate && inv.dueDate.includes(sLower));

      let matchStatus = true;
      if (filterStatus !== 'All') {
        if (filterStatus === 'Invoice Made') matchStatus = inv.isInvoiceMade;
        else if (filterStatus === 'Not Made') matchStatus = !inv.isInvoiceMade;
        else if (filterStatus === 'With GST') matchStatus = Boolean(inv.isGst);
        else if (filterStatus === 'Without GST') matchStatus = !inv.isGst;
        else matchStatus = inv.status === filterStatus;
      }

      const matchClient = filterClient === 'All' || inv.clientId === filterClient;
      
      const matchDateFrom = !filterDateFrom || (inv.issueDate && new Date(inv.issueDate) >= new Date(filterDateFrom));
      const matchDateTo = !filterDateTo || (inv.issueDate && new Date(inv.issueDate) <= new Date(filterDateTo));
      
      return matchSearch && matchStatus && matchClient && matchDateFrom && matchDateTo;
    });
  }, [allInvoiceItems, searchTerm, filterStatus, filterClient, filterDateFrom, filterDateTo, clients, jobs]);

  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredInvoices.slice(start, start + itemsPerPage);
  }, [filteredInvoices, currentPage, itemsPerPage]);

  // Overall Invoice Tracking Statistics
  const invoiceTrackingStats = useMemo(() => {
    const total = allInvoiceItems.length;
    const madeCount = allInvoiceItems.filter(i => i.isInvoiceMade).length;
    const pendingCount = total - madeCount;
    return { total, madeCount, pendingCount };
  }, [allInvoiceItems]);

  // Make a single formal invoice from a job
  const handleMakeFormalInvoice = async (item: any, isGst: boolean = false) => {
    const nextNum = getNextInvoiceNumber('INV');
    const invoicePayload = {
      invoiceNumber: nextNum,
      clientId: item.clientId,
      jobIds: item.jobIds || [],
      items: item.items || [],
      issueDate: item.issueDate || new Date().toISOString().split('T')[0],
      dueDate: item.dueDate || '',
      subtotal: item.subtotal || 0,
      taxRate: '0',
      tax: 0,
      total: item.subtotal || item.total || 0,
      status: item.paymentStatus === 'Paid' ? 'Paid' : 'Sent',
      invoiceType: 'Standard',
      isGst,
    };
    return await addInvoice(invoicePayload);
  };

  const toggleInvoiceGst = async (invoice: any) => {
    if (!canCreateEditInvoices || gstSavingId === invoice.id) return;
    setGstSavingId(invoice.id);
    try {
      const saved = invoice.isJobFallback
        ? await handleMakeFormalInvoice(invoice, true)
        : await updateInvoice(invoice.id, { isGst: !invoice.isGst });
      if (!saved) {
        toast.error('Could not save GST status to the server. Make sure the updated backend is deployed/restarted.');
      }
    } finally {
      setGstSavingId(null);
    }
  };

  // One-click batch generate formal invoices for all uninvoiced jobs
  const handleMakeAllInvoices = async () => {
    const uninvoicedJobs = (unifiedJobs || []).filter(job => 
      !(invoices || []).some(inv => {
        if (!inv.jobIds || !Array.isArray(inv.jobIds)) return false;
        if (job.pairedJobIds) {
          return job.pairedJobIds.some((pId: string) => inv.jobIds.includes(pId));
        }
        return inv.jobIds.includes(job.id);
      })
    );
    if (uninvoicedJobs.length === 0) {
      toast.info("All jobs already have formal invoices!");
      return;
    }
    const ok = await confirm({
      title: 'Batch Generate Invoices',
      message: `Generate formal sequential invoices for ${uninvoicedJobs.length} job(s) from Reports?`,
      variant: 'primary',
      confirmText: 'Generate Invoices'
    });
    if (!ok) return;

    let currentInvoices = [...invoices];
    for (const job of uninvoicedJobs) {
      const invNum = getNextInvoiceNumber('INV', currentInvoices);
      const subtotal = job.totalAmount || 0;

      const payload = {
        invoiceNumber: invNum,
        clientId: job.clientId,
        jobIds: job.pairedJobIds || [job.id],
        items: [
          {
            id: job.id,
            description: job.title || 'Job Item',
            quantity: 1,
            rate: subtotal,
            amount: subtotal,
            isJob: true,
            jobId: job.id
          }
        ],
        issueDate: job.createdAt ? job.createdAt.split('T')[0] : new Date().toISOString().split('T')[0],
        dueDate: job.dueDate || '',
        subtotal,
        taxRate: '0',
        tax: 0,
        total: subtotal,
        status: job.paymentStatus === 'Paid' ? 'Paid' : 'Sent',
        invoiceType: 'Standard'
      };

      const saved = await addInvoice(payload);
      currentInvoices.push(saved || payload);
    }
  };

  // Calculate totals based on filtered invoices
  const totalOutstanding = useMemo(() => {
    return (filteredInvoices || []).filter(i => i && i.status !== 'Paid').reduce((sum, inv) => sum + (inv.total || 0), 0);
  }, [filteredInvoices]);

  const totalOverdue = useMemo(() => {
    const today = localDateStr();
    return (filteredInvoices || [])
      .filter(i => i && i.status !== 'Paid' && Boolean(i.dueDate && String(i.dueDate).trim()) && String(i.dueDate).trim() < today)
      .reduce((sum, inv) => sum + (inv.total || 0), 0);
  }, [filteredInvoices]);

  // Derived calculations for the modal
  const availableJobs = useMemo(() => {
    if (!selectedClientId) return [];
    return (jobs || []).filter(
      j => j && j.clientId === selectedClientId && (j.paymentStatus !== 'Paid' || selectedJobIds.includes(j.id))
    );
  }, [selectedClientId, jobs, selectedJobIds]);

  const modalSubtotal = useMemo(() => {
    const jobsSum = (selectedJobIds || []).reduce((sum, jobId) => {
      const job = (jobs || []).find(j => j && j.id === jobId);
      return sum + (job ? (Number(job.totalAmount) || 0) : 0);
    }, 0);

    const customSum = (customItems || []).reduce((sum, item) => {
      const qty = Number(item.quantity) || 0;
      const rate = Number(item.rate) || 0;
      return sum + (qty * rate);
    }, 0);

    return jobsSum + customSum;
  }, [selectedJobIds, jobs, customItems]);

  const modalTotal = modalSubtotal;

  const handleOpenModal = () => {
    setEditingInvoiceId(null);
    setSelectedClientId('');
    setSelectedJobIds([]);
    setCustomItems([]);
    setFormData({
      issueDate: new Date().toISOString().split('T')[0],
      dueDate: '',
      taxRate: '0',
      invoiceType: 'Standard',
      notes: '',
    });
    setIsModalOpen(true);
  };

  const handleEditInvoice = (invoice: any) => {
    setEditingInvoiceId(invoice.id);
    setSelectedClientId(invoice.clientId || '');
    setSelectedJobIds(invoice.jobIds || []);
    
    // Extract custom items (those not marked as isJob)
    const cItems = (invoice.items || []).filter((item: any) => !item.isJob).map((item: any) => ({
      id: item.id || Math.random().toString(36).substr(2, 9),
      description: item.description || '',
      quantity: item.quantity || 1,
      rate: item.rate || 0
    }));
    setCustomItems(cItems);

    setFormData({
      issueDate: invoice.issueDate || new Date().toISOString().split('T')[0],
      dueDate: invoice.dueDate || '',
      taxRate: '0',
      invoiceType: 'Standard',
      notes: invoice.notes ?? invoice.note ?? '',
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingInvoiceId(null);
  };

  const toggleJobSelection = (jobId: string) => {
    setSelectedJobIds(prev => 
      prev.includes(jobId) ? prev.filter(id => id !== jobId) : [...prev, jobId]
    );
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!selectedClientId) {
      toast.warning("Please select a client.");
      return;
    }

    if (selectedJobIds.length === 0 && customItems.length === 0) {
      toast.warning("Please select at least one job or add a custom item to invoice.");
      return;
    }

    for (const item of customItems) {
      if (!item.description.trim()) {
        toast.warning("Please provide a description for all custom items.");
        return;
      }
    }

    const jobInvoiceItems = selectedJobIds.map(jobId => {
      const job = jobs.find(j => j.id === jobId);
      const amt = job ? (Number(job.totalAmount) || 0) : 0;
      return {
        id: jobId,
        description: job ? job.title : 'Job Item',
        quantity: 1,
        rate: amt,
        amount: amt,
        isJob: true,
        jobId
      };
    });

    const customInvoiceItems = customItems.map(item => {
      const qty = Number(item.quantity) || 1;
      const rate = Number(item.rate) || 0;
      return {
        id: item.id,
        description: item.description.trim(),
        quantity: qty,
        rate: rate,
        amount: qty * rate,
        isJob: false
      };
    });

    const allItems = [...jobInvoiceItems, ...customInvoiceItems];

    if (editingInvoiceId) {
      const existingInvoice = invoices.find(i => i.id === editingInvoiceId);
      const saved = await updateInvoice(editingInvoiceId, {
        invoiceNumber: existingInvoice?.invoiceNumber || '',
        clientId: selectedClientId,
        jobIds: selectedJobIds,
        items: allItems,
        issueDate: formData.issueDate,
        dueDate: formData.dueDate,
        subtotal: modalSubtotal,
        tax: 0,
        total: modalSubtotal,
        invoiceType: 'Standard',
        taxRate: '0',
        notes: formData.notes,
      });
      if (!saved) {
        toast.error('Failed to update invoice on server. Please check your permissions and connection.');
        return;
      }
    } else {
      const newInvoiceNumber = getNextInvoiceNumber('INV');

      const newInvoice = {
        id: Math.random().toString(36).substr(2, 9),
        invoiceNumber: newInvoiceNumber,
        clientId: selectedClientId,
        jobIds: selectedJobIds,
        items: allItems,
        issueDate: formData.issueDate,
        dueDate: formData.dueDate,
        subtotal: modalSubtotal,
        tax: 0,
        total: modalSubtotal,
        status: 'Sent',
        invoiceType: 'Standard',
        taxRate: '0',
        notes: formData.notes,
      };

      const saved = await addInvoice({
        ...newInvoice,
        invoice_number: newInvoice.invoiceNumber,
        client_id: newInvoice.clientId,
        job_ids: newInvoice.jobIds,
        custom_items: newInvoice.items
      });
      if (!saved) {
        toast.error('Failed to create invoice on server. Please check your permissions and connection.');
        return;
      }
    }
    
    setIsModalOpen(false);
    setEditingInvoiceId(null);
  };

  const updateInvoiceStatus = async (id: string, status: string) => {
    const saved = await updateInvoice(id, { status });
    if (!saved) {
      toast.error('Failed to update invoice status on server.');
    }
  };

  const handleDelete = async (id: string) => {
    const inv = invoices.find(i => i.id === id);
    const ok = await confirm({
      title: 'Delete Invoice',
      message: `Are you sure you want to delete invoice "${inv?.invoiceNumber || 'this invoice'}"? This action cannot be undone.`,
      variant: 'danger',
      confirmText: 'Delete Invoice'
    });
    if (ok) {
      try {
        await deleteInvoice(id);
      } catch (err: any) {
        toast.error(err?.message || 'Failed to delete invoice.');
      }
    }
  };

  const getClientName = (id: string) => (clients || []).find(c => c && c.id === id)?.company || 'Unknown Client';

  return (
    <div className="w-full relative">
      <div className="print:hidden">
        <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Invoices</h1>
        </div>
        <div className="flex items-center gap-3">
          {canCreateEditInvoices && invoiceTrackingStats.pendingCount > 0 && (
            <button 
              onClick={handleMakeAllInvoices}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-md shadow-emerald-600/20 hover:shadow-lg transition-all hover:-translate-y-0.5 flex items-center gap-2 cursor-pointer"
              title="Generate formal sequential invoices for all pending jobs from Reports"
            >
              <Sparkles className="w-4 h-4" />
              Sync &amp; Make All Invoices ({invoiceTrackingStats.pendingCount})
            </button>
          )}
          {canCreateEditInvoices && (
            <button 
              onClick={handleOpenModal}
              className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-bold shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/20 transition-all hover:-translate-y-0.5 flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Create Invoice
            </button>
          )}
        </div>
      </div>

      {/* Top Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="glass-panel p-5 rounded-[1.5rem] border border-white/60 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-500 mb-1">Total Outstanding</p>
            <h3 className="text-3xl font-bold text-gray-800">₹{totalOutstanding.toLocaleString()}</h3>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20">
            <FileText className="w-6 h-6 text-primary" />
          </div>
        </div>

        <div className="glass-panel p-5 rounded-[1.5rem] border border-white/60 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-rose-500 mb-1">Overdue Amount</p>
            <h3 className="text-3xl font-bold text-rose-600">₹{totalOverdue.toLocaleString()}</h3>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-rose-50 flex items-center justify-center border border-rose-100">
            <Calendar className="w-6 h-6 text-rose-600" />
          </div>
        </div>

        <div 
          onClick={() => setFilterStatus(prev => prev === 'Invoice Made' ? 'All' : 'Invoice Made')}
          className={`glass-panel p-5 rounded-[1.5rem] border shadow-sm flex items-center justify-between cursor-pointer transition-all ${
            filterStatus === 'Invoice Made' ? 'border-emerald-500 ring-2 ring-emerald-400/40 bg-emerald-50/40' : 'border-white/60 hover:border-emerald-300'
          }`}
          title="Click to filter Invoices Made"
        >
          <div>
            <p className="text-sm font-semibold text-emerald-600 mb-1 flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5" /> Invoices Made
            </p>
            <h3 className="text-3xl font-bold text-emerald-700">{invoiceTrackingStats.madeCount}</h3>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center border border-emerald-100">
            <FileCheck className="w-6 h-6 text-emerald-600" />
          </div>
        </div>

        <div 
          onClick={() => setFilterStatus(prev => prev === 'Not Made' ? 'All' : 'Not Made')}
          className={`glass-panel p-5 rounded-[1.5rem] border shadow-sm flex items-center justify-between cursor-pointer transition-all ${
            filterStatus === 'Not Made' ? 'border-amber-500 ring-2 ring-amber-400/40 bg-amber-50/40' : 'border-white/60 hover:border-amber-300'
          }`}
          title="Click to filter Pending / Not Made"
        >
          <div>
            <p className="text-sm font-semibold text-amber-600 mb-1 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Pending Invoice
            </p>
            <h3 className="text-3xl font-bold text-amber-700">{invoiceTrackingStats.pendingCount}</h3>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 flex items-center justify-center border border-amber-100">
            <Plus className="w-6 h-6 text-amber-600" />
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="glass-panel border border-white/60 rounded-2xl shadow-sm mb-6 p-3 sm:p-4 bg-white/40 backdrop-blur-md flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input 
            type="text" 
            placeholder="Search by invoice number or job title..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white/70 border border-white/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 placeholder:text-gray-400"
          />
        </div>

        <div className="w-full sm:w-40 shrink-0">
          <SearchableSelect
            value={filterStatus}
            onChange={setFilterStatus}
            options={[
              { value: 'All', label: 'All Status' },
              { value: 'Invoice Made', label: '✅ Invoice Made' },
              { value: 'Not Made', label: '⚠️ Not Made (Pending)' },
              { value: 'With GST', label: '🧾 With GST' },
              { value: 'Without GST', label: '📄 Without GST' },
              { value: 'Draft', label: 'Draft' },
              { value: 'Sent', label: 'Sent' },
              { value: 'Paid', label: 'Paid' },
              { value: 'Overdue', label: 'Overdue' }
            ]}
          />
        </div>

        <div className="w-full sm:w-44 shrink-0">
          <SearchableSelect
            value={filterClient}
            onChange={setFilterClient}
            options={sortSelectOptions([
              { value: 'All', label: 'All Clients' },
              ...clients.map(c => ({ value: c.id, label: c.company || c.name || c.contact || 'Client' }))
            ])}
          />
        </div>

        <div className="flex items-center gap-2 bg-white/70 border border-white/80 rounded-xl px-3 py-1.5 shrink-0 focus-within:ring-2 focus-within:ring-primary/50 transition-all">
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider shrink-0">Issued:</span>
          <input 
            type="date" 
            value={filterDateFrom} 
            onChange={(e) => setFilterDateFrom(e.target.value)} 
            className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer" 
            title="Issue Date From" 
          />
          <span className="text-gray-400 text-xs font-bold">to</span>
          <input 
            type="date" 
            value={filterDateTo} 
            onChange={(e) => setFilterDateTo(e.target.value)} 
            className="bg-transparent focus:outline-none text-xs font-semibold text-gray-800 cursor-pointer" 
            title="Issue Date To" 
          />
        </div>

        {(searchTerm !== '' || filterStatus !== 'All' || filterClient !== 'All' || filterDateFrom !== '' || filterDateTo !== '') && (
          <button 
            onClick={resetFilters}
            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 border border-rose-200"
          >
            <X className="w-3.5 h-3.5" />
            Clear Filters
          </button>
        )}
      </div>

      <div className="glass-panel border border-white/60 rounded-[2rem] shadow-sm overflow-hidden flex flex-col flex-1 bg-white/40 backdrop-blur-md">
        <div className="overflow-x-auto flex-1 p-1">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500 font-extrabold uppercase tracking-widest bg-gray-50/50">
                <th className="py-4 px-6 w-12">#</th>
                <th className="py-4 px-6 w-32">Invoice Number</th>
                <th className="py-4 px-6">Client</th>
                <th className="py-4 px-6 text-right">Amount (₹)</th>
                <th className="py-4 px-6">Issue Date</th>
                <th className="py-4 px-6">Due Date</th>
                <th className="py-4 px-6 text-center">GST (Bill Book)</th>
                <th className="py-4 px-6 text-center">Status</th>
                <th className="py-4 px-6 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredInvoices.length > 0 ? (
                paginatedInvoices.map((invoice, index) => (
                  <tr key={invoice.id} className="hover:bg-white/60 transition-colors group">
                    <td className="py-4 px-6 font-bold text-gray-400">{(currentPage - 1) * itemsPerPage + index + 1}</td>
                    <td className="py-4 px-6">
                      {invoice.isJobFallback ? (
                        <div className="flex flex-col items-start gap-1">
                          <button 
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              handleMakeFormalInvoice(invoice);
                            }} 
                            className="font-bold text-amber-700 text-sm hover:underline hover:text-amber-800 text-left flex items-center gap-1 cursor-pointer"
                            title="Click to create formal invoice"
                          >
                            <FileText className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <span>{invoice.invoiceNumber}</span>
                          </button>
                          <span className="text-[9px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded">
                            Pending Creation
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-start gap-1">
                          <button 
                            onClick={(e) => { e.stopPropagation(); setSelectedPreviewInvoice(invoice); }} 
                            className="font-bold text-primary text-sm hover:underline hover:text-primary/80 text-left flex items-center gap-1 cursor-pointer"
                          >
                            <FileCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{invoice.invoiceNumber}</span>
                          </button>
                          <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                            Official Invoice
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6">
                      <span className="font-semibold text-gray-700">{getClientName(invoice.clientId)}</span>
                      {invoice.jobIds && invoice.jobIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {invoice.jobIds.map((jobId: string) => {
                            const job = (jobs || []).find((j: any) => j && j.id === jobId);
                            return (
                              <button
                                key={jobId}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (job) setViewOnlyJob(job);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/60 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                                title={job ? `Click to view job details: ${job.title}` : `Job ID: ${jobId}`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                                <span className="truncate max-w-[140px]">{job ? job.title : jobId}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[10px] text-gray-400 mt-0.5">Custom Invoice (0 jobs)</div>
                      )}
                      {invoice.notes && String(invoice.notes).trim() && (
                        <p className="text-[11px] text-gray-500 mt-1 line-clamp-1 max-w-[260px]" title={invoice.notes}>
                          Note: {invoice.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-4 px-6 text-right font-bold text-gray-800">
                      {invoice.total.toLocaleString()}
                    </td>
                    <td className="py-4 px-6 text-gray-600 font-medium whitespace-nowrap">
                      {invoice.issueDate ? formatDate(invoice.issueDate, dateFormat) : '-'}
                    </td>
                    <td className="py-4 px-6 text-gray-600 font-medium whitespace-nowrap">
                      {invoice.dueDate ? formatDate(invoice.dueDate, dateFormat) : '-'}
                    </td>
                    <td className="py-4 px-6 text-center">
                      {canCreateEditInvoices ? (
                        <button
                          type="button"
                          disabled={gstSavingId === invoice.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleInvoiceGst(invoice);
                          }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-all cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                            invoice.isGst
                              ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-emerald-300 shadow-2xs'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-300'
                          }`}
                          title={
                            invoice.isJobFallback
                              ? 'Click to mark With GST in bill book and create formal invoice'
                              : (invoice.isGst ? 'Made With GST in bill book — click to mark Without GST' : 'Without GST — click to mark With GST in bill book')
                          }
                        >
                          {invoice.isGst ? 'With GST' : 'Without GST'}
                        </button>
                      ) : (
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border whitespace-nowrap ${
                            invoice.isGst
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-slate-100 text-slate-600 border-slate-300'
                          }`}
                        >
                          {invoice.isGst ? 'With GST' : 'Without GST'}
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-center">
                      {invoice.isJobFallback ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMakeFormalInvoice(invoice);
                          }}
                          className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-transform hover:scale-105 cursor-pointer flex items-center gap-1 mx-auto"
                          title="Generate official sequential invoice for this job"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Make Invoice</span>
                        </button>
                      ) : (
                        <select
                          value={invoice.status}
                          onChange={(e) => updateInvoiceStatus(invoice.id, e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wide focus:outline-none cursor-pointer appearance-none relative text-center ${
                            invoice.status === 'Draft' ? 'bg-gray-100 text-gray-600 border-gray-200' : 
                            invoice.status === 'Sent' ? 'bg-primary/10 text-primary border-primary' : 
                            invoice.status === 'Paid' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' :
                            'bg-rose-100 text-rose-700 border-rose-200'
                          }`}
                          style={{ paddingRight: '1.25rem', backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23000000%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right .3rem top 50%', backgroundSize: '.55rem auto' }}
                        >
                          <option value="Draft">Draft</option>
                          <option value="Sent">Sent</option>
                          <option value="Paid">Paid</option>
                          <option value="Overdue">Overdue</option>
                        </select>
                      )}
                    </td>
                    <td className="py-4 px-6 text-center">
                      <div className="flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        {invoice.isJobFallback ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMakeFormalInvoice(invoice);
                            }}
                            className="w-6 h-6 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 flex items-center justify-center transition-colors cursor-pointer"
                            title="Make Formal Invoice"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          invoice.status !== 'Paid' && (
                            <button 
                              onClick={() => updateInvoiceStatus(invoice.id, 'Paid')}
                              className="w-6 h-6 rounded bg-emerald-50 text-emerald-600 flex items-center justify-center hover:bg-emerald-100 transition-colors"
                              title="Mark as Paid"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                        {!invoice.isJobFallback && canCreateEditInvoices && (
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleEditInvoice(invoice); }}
                            className="w-6 h-6 rounded bg-amber-50 text-amber-600 flex items-center justify-center hover:bg-amber-100 transition-colors"
                            title="Edit Invoice"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        )}
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPreviewInvoice(invoice);
                          }}
                          className="w-6 h-6 rounded bg-primary/10 text-primary flex items-center justify-center hover:bg-primary/20 transition-colors cursor-pointer"
                          title="Preview / Print / PDF"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        {!invoice.isJobFallback && canDeleteInvoices && (
                          <button 
                            onClick={() => handleDelete(invoice.id)}
                            className="w-6 h-6 rounded bg-rose-50 text-rose-600 flex items-center justify-center hover:bg-rose-100 transition-colors"
                            title="Delete Invoice"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center justify-center">
                      <FileCheck className="w-12 h-12 text-gray-300 mb-4" />
                      <p>No invoices found.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={filteredInvoices.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
          itemsPerPageOptions={[10, 25, 50, 100]}
          itemName="invoices"
        />
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex justify-end">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity" onClick={handleCloseModal}></div>
          <div className="relative glass-panel border-l border-white/60 shadow-2xl w-full max-w-xl h-full overflow-hidden animate-in slide-in-from-right duration-300 flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-white/40 bg-white/30 flex-shrink-0">
              <h2 className="text-lg font-bold text-gray-800">{editingInvoiceId ? 'Edit Invoice' : 'Create Invoice'}</h2>
              <button onClick={handleCloseModal} className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-white/50 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleSaveInvoice} className="flex flex-col overflow-hidden">
              <div className="p-5 overflow-y-auto space-y-4">

                {/* Select Client */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">Select Client <span className="text-rose-500">*</span></label>
                    <button
                      type="button"
                      onClick={() => { setQuickClientName(''); setIsQuickClientModalOpen(true); }}
                      className="text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5 text-indigo-600" /> Add Client
                    </button>
                  </div>
                  <SearchableSelect
                    value={selectedClientId}
                    onChange={(newClientId) => {
                      if (newClientId !== selectedClientId) {
                        setSelectedJobIds([]);
                      }
                      setSelectedClientId(newClientId);
                    }}
                    options={sortSelectOptions(clients.map(c => ({ value: c.id, label: c.company || c.name || c.contact || 'Client' })))}
                    placeholder="Select client..."
                    onCreateOption={(query) => {
                      setQuickClientName(query);
                      setIsQuickClientModalOpen(true);
                    }}
                    createOptionLabel="Add Client"
                  />
                </div>

                {/* Job Selection */}
                {selectedClientId && (
                  <div className="border border-gray-200 rounded-xl overflow-hidden">
                    <div className="bg-gray-50/80 px-4 py-2 border-b border-gray-200">
                      <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">Select Unpaid Jobs</span>
                    </div>
                    <div className="p-2 max-h-56 overflow-y-auto bg-white/40">
                      {availableJobs.length > 0 ? (
                        <div className="space-y-1.5">
                          {availableJobs.map(job => (
                            <div 
                              key={job.id} 
                              className={`flex items-center justify-between p-2.5 sm:p-3 rounded-xl border transition-all ${
                                selectedJobIds.includes(job.id) ? 'bg-primary/10 border-primary shadow-xs' : 'bg-white border-gray-200/80 hover:bg-gray-50/80'
                              }`}
                            >
                              {/* Selection checkbox + title */}
                              <div 
                                onClick={() => toggleJobSelection(job.id)}
                                className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 mr-2"
                              >
                                <input 
                                  type="checkbox" 
                                  checked={selectedJobIds.includes(job.id)}
                                  onChange={() => toggleJobSelection(job.id)}
                                  className="w-4 h-4 rounded text-primary focus:ring-primary/50 cursor-pointer shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-sm font-bold text-gray-800 truncate">{job.title}</p>
                                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded shrink-0 ${
                                      job.type === 'Designing' ? 'bg-emerald-100 text-emerald-700' :
                                      job.type === 'Des+Print' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                                    }`}>
                                      {job.type}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-500">
                                    {job.dueDate ? `Due: ${formatDate(job.dueDate, dateFormat)}` : (job.createdAt ? `Created: ${formatDate(job.createdAt, dateFormat)}` : 'No date specified')}
                                  </p>
                                </div>
                              </div>

                              {/* Balance & View Details Button */}
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right mr-1">
                                  <p className="text-sm font-bold text-gray-800">₹{(Number(job.totalAmount) || 0).toLocaleString()}</p>
                                  <p className="text-[10px] text-gray-500 uppercase font-semibold">
                                    {(Number(job.paidAmount) || 0) > 0 ? `Paid ₹${Number(job.paidAmount).toLocaleString()}` : 'Job Total'}
                                  </p>
                                </div>

                                {/* View-only job details button */}
                                <button
                                  type="button"
                                  id={`btn-view-job-${job.id}`}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setViewOnlyJob(job);
                                  }}
                                  className="px-2.5 py-1.5 bg-gray-100/90 hover:bg-primary hover:text-white text-gray-700 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer border border-gray-200 hover:border-primary shadow-2xs group"
                                  title="View complete job details (View-only format)"
                                >
                                  <Eye className="w-3.5 h-3.5 text-gray-500 group-hover:text-white" />
                                  <span>Details</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 text-center text-sm text-gray-500">
                          No unpaid jobs found for this client.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Custom Invoice Items */}
                {selectedClientId && (
                  <div className="border border-gray-200 rounded-xl overflow-hidden bg-white/40">
                    <div className="bg-gray-50/80 px-4 py-2 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">Custom Items (Optional)</span>
                      <div className="flex items-center gap-2">
                        {products && products.length > 0 && (
                          <div className="w-44">
                            <SearchableSelect
                              value=""
                              onChange={(prodId) => {
                                const prod = products.find(p => p.id === prodId);
                                if (prod) {
                                  setCustomItems(prev => [
                                    ...prev,
                                    {
                                      id: Math.random().toString(36).substr(2, 9),
                                      description: prod.name,
                                      quantity: 1,
                                      rate: Number(prod.price) || 0
                                    }
                                  ]);
                                }
                              }}
                              options={sortSelectOptions(products.map(p => ({
                                value: p.id,
                                label: `${p.name} ${p.price ? `(₹${p.price})` : ''}`,
                                displayLabel: `+ Catalog Product`
                              })))}
                              placeholder="+ Add Product..."
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={handleAddCustomItem}
                          className="text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-2xs shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5 text-indigo-600" /> Custom Item
                        </button>
                      </div>
                    </div>
                    
                    <div className="p-3 space-y-2">
                      {customItems.length > 0 ? (
                        customItems.map((item) => {
                          const itemAmt = (Number(item.quantity) || 0) * (Number(item.rate) || 0);
                          return (
                            <div key={item.id} className="flex items-center gap-2 p-2 bg-white rounded-lg border border-gray-100 shadow-2xs">
                              <input
                                type="text"
                                list="invoice-product-suggestions"
                                placeholder="Item Description (e.g. Logo Design, Consultation)"
                                value={item.description}
                                onChange={e => handleUpdateCustomItem(item.id, 'description', e.target.value)}
                                className="flex-1 text-xs px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary text-gray-800"
                              />
                              <input
                                type="number"
                                min="1"
                                placeholder="Qty"
                                value={item.quantity}
                                onChange={e => handleUpdateCustomItem(item.id, 'quantity', Math.max(1, parseInt(e.target.value) || 1))}
                                className="w-16 text-xs px-2 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary text-gray-800 text-center"
                              />
                              <input
                                type="number"
                                min="0"
                                placeholder="Rate (₹)"
                                value={item.rate || ''}
                                onChange={e => handleUpdateCustomItem(item.id, 'rate', parseFloat(e.target.value) || 0)}
                                className="w-24 text-xs px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary text-gray-800 text-right"
                              />
                              <div className="w-24 text-right">
                                <span className="text-xs font-bold text-gray-800">₹{itemAmt.toLocaleString('en-IN')}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomItem(item.id)}
                                className="text-gray-400 hover:text-rose-500 p-1 transition-colors"
                                title="Remove Item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <div className="py-2 text-center text-xs text-gray-400">
                          No custom items added. Pick a catalog product or click "+ Custom Item".
                        </div>
                      )}
                    </div>
                    {/* Datalist for Product Auto-suggestions */}
                    {products && products.length > 0 && (
                      <datalist id="invoice-product-suggestions">
                        {products.map(p => (
                          <option key={p.id} value={p.name}>
                            {p.name} {p.price ? `— ₹${p.price}` : ''} {p.type ? `(${p.type})` : ''}
                          </option>
                        ))}
                      </datalist>
                    )}
                  </div>
                )}

                {/* Dates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Issue Date <span className="text-rose-500">*</span></label>
                    <input type="date" required value={formData.issueDate} onChange={e => setFormData({...formData, issueDate: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Due Date</label>
                    <input type="date" value={formData.dueDate} onChange={e => setFormData({...formData, dueDate: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" />
                  </div>
                </div>

                {/* Note */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider mb-1 block">Note</label>
                  <textarea
                    rows={3}
                    value={formData.notes}
                    onChange={e => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Add a note for this invoice..."
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 resize-y"
                  />
                </div>

                {/* Summary Totals */}
                <div className="bg-gray-50/50 p-4 rounded-xl border border-gray-100 flex flex-col gap-2">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-500 font-medium">Subtotal</span>
                    <span className="text-gray-800 font-bold">₹{modalSubtotal.toLocaleString()}</span>
                  </div>
                  <div className="h-px bg-gray-200 my-1"></div>
                  <div className="flex justify-between items-center">
                    <span className="text-gray-800 font-bold text-base">Total Amount</span>
                    <span className="text-primary font-bold text-xl">₹{modalTotal.toLocaleString()}</span>
                  </div>
                </div>
              </div>
              
              <div className="p-5 flex justify-end gap-3 border-t border-white/40 bg-white/30 flex-shrink-0">
                <button type="button" onClick={handleCloseModal} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:text-gray-800 hover:bg-white/50 rounded-xl transition-all">
                  Cancel
                </button>
                <button type="submit" className="px-6 py-2 bg-primary hover:bg-primary text-white text-sm font-bold rounded-xl shadow-sm transition-all flex items-center gap-2">
                  <FileCheck className="w-4 h-4" />
                  {editingInvoiceId ? 'Update Invoice' : 'Generate Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div> {/* End print:hidden wrapper */}

      {/* Invoice Preview Modal */}
      {selectedPreviewInvoice && (
        <InvoicePreviewModal 
          invoice={selectedPreviewInvoice} 
          onClose={() => setSelectedPreviewInvoice(null)} 
        />
      )}

      {/* Quick Add Client Modal */}
      <QuickAddClientModal
        isOpen={isQuickClientModalOpen}
        onClose={() => setIsQuickClientModalOpen(false)}
        initialName={quickClientName}
        onClientCreated={(newClient) => {
          setSelectedClientId(newClient.id);
          setIsQuickClientModalOpen(false);
        }}
      />

      {/* View-Only Job Details Modal */}
      {viewOnlyJob && (
        <JobDetailsModal
          job={viewOnlyJob}
          onClose={() => setViewOnlyJob(null)}
        />
      )}
    </div>
  );
}
