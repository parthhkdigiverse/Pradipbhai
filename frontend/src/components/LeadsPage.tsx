import { useState, useMemo, useEffect, useRef, Fragment } from 'react';
import { createPortal } from 'react-dom';
import { 
  Users, Target, Search, MoreHorizontal, Phone, Mail,
  Calendar, Plus, Flame, IndianRupee, TrendingUp, Edit, X, Trash2, Check,
  ChevronDown, ChevronUp, ChevronLeft, ChevronRight, GripVertical, Clock, History, FilterX, Settings2, Tag, Eye, FileText
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { useData } from '../context/DataContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatDate } from '../utils/dateFormatter';
import { SearchableSelect, sortSelectOptions } from './SearchableSelect';
import { Pagination } from './Pagination';
import { LeadDetailsModal } from './LeadDetailsModal';

const DEFAULT_CATEGORIES = ['Hot Lead', 'Warm Lead', 'Cold Lead'];
const DEFAULT_SOURCES = ['Social Media', 'Referral', 'India Mart', 'Google', 'Other'];
const DEFAULT_STATUSES = [
  'Lead',
  'Contacted',
  'Follow Up',
  'Not Connected',
  'Proposal Sent',
  'On Hold',
  'Client Won',
  'Client Lost',
];

function reorderStringList(items: string[], fromIndex: number, toIndex: number): string[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

interface OptionManagerPanelProps {
  title: string;
  subtitle: string;
  itemNoun: string;
  items: string[];
  getCount: (item: string) => number;
  editingItem: { original: string; value: string } | null;
  onStartEdit: (item: string) => void;
  onChangeEdit: (val: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onDelete: (item: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  newInput: string;
  onChangeNewInput: (val: string) => void;
  onAdd: () => void;
  isDuplicateNew: boolean;
  duplicateMessage: string;
  placeholder: string;
}

function OptionManagerPanel({
  title,
  subtitle,
  itemNoun,
  items,
  getCount,
  editingItem,
  onStartEdit,
  onChangeEdit,
  onSaveEdit,
  onCancelEdit,
  onDelete,
  onReorder,
  newInput,
  onChangeNewInput,
  onAdd,
  isDuplicateNew,
  duplicateMessage,
  placeholder,
}: OptionManagerPanelProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  return (
    <div className="glass-panel border border-white/60 rounded-2xl p-5 mb-6 bg-white/50 backdrop-blur-md shadow-sm animate-in fade-in slide-in-from-top-2 duration-200">
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Tag className="w-4 h-4 text-primary" />
        <h3 className="font-bold text-gray-800 text-sm">{title}</h3>
        <span className="text-xs text-gray-400 ml-1">— {subtitle} (drag or use arrows to reorder)</span>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        {items.map((item, idx) => {
          const count = getCount(item);
          const isEditingThis = editingItem?.original === item;
          if (isEditingThis && editingItem) {
            return (
              <div
                key={item}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-white border border-primary rounded-full text-sm shadow-sm"
              >
                <input
                  type="text"
                  value={editingItem.value}
                  onChange={e => onChangeEdit(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onSaveEdit();
                    } else if (e.key === 'Escape') {
                      onCancelEdit();
                    }
                  }}
                  className="w-32 text-xs font-semibold text-gray-800 focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={onSaveEdit}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                  title={`Save ${itemNoun} name`}
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={onCancelEdit}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 cursor-pointer"
                  title="Cancel"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={item}
              draggable={!editingItem}
              onDragStart={e => {
                setDragIdx(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(idx));
              }}
              onDragOver={e => {
                e.preventDefault();
                if (dragOverIdx !== idx) setDragOverIdx(idx);
              }}
              onDragLeave={() => {
                if (dragOverIdx === idx) setDragOverIdx(null);
              }}
              onDrop={e => {
                e.preventDefault();
                const from = dragIdx !== null ? dragIdx : Number(e.dataTransfer.getData('text/plain'));
                if (!Number.isNaN(from) && from !== idx) {
                  onReorder(from, idx);
                }
                setDragIdx(null);
                setDragOverIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setDragOverIdx(null);
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 bg-white border rounded-full text-sm font-semibold text-gray-700 shadow-sm transition-all ${
                dragOverIdx === idx && dragIdx !== idx
                  ? 'border-primary ring-2 ring-primary/30 scale-[1.03]'
                  : dragIdx === idx
                  ? 'opacity-50 border-gray-300'
                  : 'border-gray-200'
              } ${!editingItem ? 'cursor-grab active:cursor-grabbing' : ''}`}
            >
              <GripVertical className="w-3.5 h-3.5 text-gray-300 shrink-0" />
              <span>{item}</span>
              <span className="text-[10px] text-gray-400 font-normal mr-0.5">({count})</span>
              <button
                type="button"
                onClick={() => onReorder(idx, idx - 1)}
                disabled={idx === 0}
                className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title={`Move "${item}" left`}
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onReorder(idx, idx + 1)}
                disabled={idx === items.length - 1}
                className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title={`Move "${item}" right`}
              >
                <ChevronRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onStartEdit(item)}
                className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-primary hover:bg-primary/10 cursor-pointer transition-colors"
                title={`Edit "${item}" ${itemNoun}`}
              >
                <Edit className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(item)}
                className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-rose-500 hover:bg-rose-50 cursor-pointer transition-colors"
                title={`Delete "${item}" ${itemNoun}`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
        {items.length === 0 && (
          <span className="text-sm text-gray-400 italic">No options yet. Add one below.</span>
        )}
      </div>
      <div className="flex items-center gap-2 max-w-sm">
        <input
          type="text"
          value={newInput}
          onChange={e => onChangeNewInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && onAdd()}
          placeholder={placeholder}
          className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
        />
        <button
          onClick={onAdd}
          disabled={!newInput.trim() || isDuplicateNew}
          className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>
      {newInput.trim() && isDuplicateNew && (
        <p className="text-xs text-rose-500 mt-1.5 font-semibold">{duplicateMessage}</p>
      )}
    </div>
  );
}

export function LeadsPage() {
  const { dateFormat } = useSettings();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { leads, products, addLead, updateLead, deleteLead, convertLeadToClient, currentUser, currentUserRole, hasPermission } = useData();
  const canCreateEditLeads = hasPermission(currentUserRole, 'Create/Edit Leads');
  const canDeleteLeads = hasPermission(currentUserRole, 'Delete Leads');
  const [searchTerm, setSearchTerm] = useState('');
  
  const [filterStatus, setFilterStatus] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterSource, setFilterSource] = useState('All');
  const [filterProduct, setFilterProduct] = useState('All');
  const [filterPriority, setFilterPriority] = useState('All');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterHot, setFilterHot] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterStatus, filterCategory, filterSource, filterProduct, filterPriority, filterDateFrom, filterDateTo, filterHot]);

  const formatCatalogProductLabel = (p: any) => {
    if (!p) return '';
    const hasPrice = p.price !== undefined && p.price !== null && p.price !== '' && !Number.isNaN(Number(p.price));
    return hasPrice ? `${p.name} (₹${Number(p.price).toLocaleString('en-IN')})` : (p.name || '');
  };

  const getProductName = (leadOrProductId?: any) => {
    if (!leadOrProductId) return '';
    if (typeof leadOrProductId === 'object') {
      const textProd = String(leadOrProductId.product || '').trim();
      if (textProd) return textProd;
      const legacyId = leadOrProductId.productId || leadOrProductId.product_id;
      if (!legacyId) return '';
      const prod = products.find(p => p.id === legacyId);
      return prod ? formatCatalogProductLabel(prod) : '';
    }
    const prod = products.find(p => p.id === leadOrProductId);
    return prod ? formatCatalogProductLabel(prod) : String(leadOrProductId);
  };

  const availableProducts = useMemo(() => {
    const seen = new Set<string>();
    const combined: string[] = [];
    leads.forEach(l => {
      const label = getProductName(l).trim();
      const key = label.toLowerCase();
      if (label && !seen.has(key)) {
        seen.add(key);
        combined.push(label);
      }
    });
    return sortSelectOptions(combined.map(p => ({ value: p, label: p })));
  }, [leads, products]);

  // Dynamic Lead Categories
  const [leadCategories, setLeadCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_lead_categories');
      return saved ? JSON.parse(saved) : DEFAULT_CATEGORIES;
    } catch { return DEFAULT_CATEGORIES; }
  });
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [editingCategory, setEditingCategory] = useState<{ original: string; value: string } | null>(null);

  useEffect(() => {
    localStorage.setItem('app_lead_categories', JSON.stringify(leadCategories));
  }, [leadCategories]);

  // Dynamic Lead Sources
  const [leadSources, setLeadSources] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_lead_sources');
      return saved ? JSON.parse(saved) : DEFAULT_SOURCES;
    } catch { return DEFAULT_SOURCES; }
  });
  const [showSourceManager, setShowSourceManager] = useState(false);
  const [newSourceInput, setNewSourceInput] = useState('');
  const [editingSource, setEditingSource] = useState<{ original: string; value: string } | null>(null);

  useEffect(() => {
    localStorage.setItem('app_lead_sources', JSON.stringify(leadSources));
  }, [leadSources]);

  // Dynamic Lead Statuses
  const [leadStatuses, setLeadStatuses] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('app_lead_statuses');
      return saved ? JSON.parse(saved) : DEFAULT_STATUSES;
    } catch { return DEFAULT_STATUSES; }
  });
  const [showStatusManager, setShowStatusManager] = useState(false);
  const [newStatusInput, setNewStatusInput] = useState('');
  const [editingStatus, setEditingStatus] = useState<{ original: string; value: string } | null>(null);

  useEffect(() => {
    localStorage.setItem('app_lead_statuses', JSON.stringify(leadStatuses));
  }, [leadStatuses]);

  const normalizeSourceKey = (val: string) => String(val || '').trim().toLowerCase().replace(/[\s_-]+/g, '');

  const resolveSourceOption = (rawSource: string) => {
    const key = normalizeSourceKey(rawSource);
    if (!key) return '';
    return leadSources.find(s => normalizeSourceKey(s) === key) || rawSource.trim();
  };

  const availableSources = useMemo(() => {
    const seen = new Set(leadSources.map(normalizeSourceKey));
    const combined = [...leadSources];
    leads.forEach(l => {
      const src = String(l?.source || '').trim();
      const key = normalizeSourceKey(src);
      if (src && !seen.has(key)) {
        seen.add(key);
        combined.push(src);
      }
    });
    return combined;
  }, [leadSources, leads]);

  const availableStatuses = useMemo(() => {
    const seen = new Set(leadStatuses.map(s => s.trim().toLowerCase()));
    const combined = [...leadStatuses];
    leads.forEach(l => {
      const st = l?.status === 'New' ? 'Lead' : String(l?.status || '').trim();
      const key = st.toLowerCase();
      if (st && !seen.has(key)) {
        seen.add(key);
        combined.push(st);
      }
    });
    return combined;
  }, [leadStatuses, leads]);

  const handleAddCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed || leadCategories.some(c => c.toLowerCase() === trimmed.toLowerCase())) return;
    setLeadCategories(prev => [...prev, trimmed]);
    setNewCategoryInput('');
  };

  const handleSaveRenameCategory = async () => {
    if (!editingCategory) return;
    const trimmed = editingCategory.value.trim();
    if (!trimmed) {
      toast.warning('Category name cannot be empty.');
      return;
    }
    if (
      trimmed.toLowerCase() !== editingCategory.original.toLowerCase() &&
      leadCategories.some(c => c.toLowerCase() === trimmed.toLowerCase())
    ) {
      toast.warning('This category already exists.');
      return;
    }
    const oldName = editingCategory.original;
    setLeadCategories(prev => prev.map(c => (c === oldName ? trimmed : c)));
    if (filterCategory === oldName) setFilterCategory(trimmed);
    setEditingCategory(null);

    const affected = leads.filter(l => l.category === oldName);
    if (affected.length > 0 && trimmed !== oldName) {
      await Promise.all(
        affected.map(l => updateLead(l.id, { category: trimmed }).catch(() => null))
      );
    }
  };

  const handleDeleteCategory = (cat: string) => {
    const usedByLeads = leads.some(l => l.category === cat);
    if (usedByLeads) {
      toast.warning(`Cannot delete "${cat}" — ${leads.filter(l => l.category === cat).length} lead(s) are assigned to this category. Reassign them first.`);
      return;
    }
    setLeadCategories(prev => prev.filter(c => c !== cat));
  };

  const handleAddSource = () => {
    const trimmed = newSourceInput.trim();
    if (!trimmed || leadSources.some(s => normalizeSourceKey(s) === normalizeSourceKey(trimmed))) return;
    setLeadSources(prev => [...prev, trimmed]);
    setNewSourceInput('');
  };

  const handleSaveRenameSource = async () => {
    if (!editingSource) return;
    const trimmed = editingSource.value.trim();
    if (!trimmed) {
      toast.warning('Source name cannot be empty.');
      return;
    }
    if (
      normalizeSourceKey(trimmed) !== normalizeSourceKey(editingSource.original) &&
      leadSources.some(s => normalizeSourceKey(s) === normalizeSourceKey(trimmed))
    ) {
      toast.warning('This source already exists.');
      return;
    }
    const oldName = editingSource.original;
    const oldKey = normalizeSourceKey(oldName);
    setLeadSources(prev => prev.map(s => (s === oldName ? trimmed : s)));
    if (normalizeSourceKey(filterSource) === oldKey) setFilterSource(trimmed);
    if (normalizeSourceKey(formData.source) === oldKey) setFormData(prev => ({ ...prev, source: trimmed }));
    setEditingSource(null);

    const affected = leads.filter(l => normalizeSourceKey(l.source) === oldKey);
    if (affected.length > 0 && trimmed !== oldName) {
      await Promise.all(
        affected.map(l => updateLead(l.id, { source: trimmed }).catch(() => null))
      );
    }
  };

  const handleDeleteSource = (src: string) => {
    const srcKey = normalizeSourceKey(src);
    const matching = leads.filter(l => normalizeSourceKey(l.source) === srcKey);
    if (matching.length > 0) {
      toast.warning(`Cannot delete "${src}" — ${matching.length} lead(s) use this source. Reassign them first.`);
      return;
    }
    setLeadSources(prev => prev.filter(s => s !== src));
  };

  const handleAddStatus = () => {
    const trimmed = newStatusInput.trim();
    if (!trimmed || leadStatuses.some(s => s.trim().toLowerCase() === trimmed.toLowerCase())) return;
    setLeadStatuses(prev => [...prev, trimmed]);
    setNewStatusInput('');
  };

  const handleSaveRenameStatus = async () => {
    if (!editingStatus) return;
    const trimmed = editingStatus.value.trim();
    if (!trimmed) {
      toast.warning('Status name cannot be empty.');
      return;
    }
    if (
      trimmed.toLowerCase() !== editingStatus.original.toLowerCase() &&
      leadStatuses.some(s => s.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      toast.warning('This status already exists.');
      return;
    }
    const oldName = editingStatus.original;
    const oldLower = oldName.trim().toLowerCase();
    setLeadStatuses(prev => prev.map(s => (s === oldName ? trimmed : s)));
    if (filterStatus.toLowerCase() === oldLower) setFilterStatus(trimmed);
    if (formData.status.toLowerCase() === oldLower) setFormData(prev => ({ ...prev, status: trimmed }));
    setEditingStatus(null);

    const affected = leads.filter(l => String(l.status === 'New' ? 'Lead' : (l.status || '')).trim().toLowerCase() === oldLower);
    if (affected.length > 0 && trimmed !== oldName) {
      await Promise.all(
        affected.map(l => updateLead(l.id, { status: trimmed }).catch(() => null))
      );
    }
  };

  const handleDeleteStatus = (st: string) => {
    const stLower = st.trim().toLowerCase();
    const matching = leads.filter(l => String(l.status === 'New' ? 'Lead' : (l.status || '')).trim().toLowerCase() === stLower);
    if (matching.length > 0) {
      toast.warning(`Cannot delete "${st}" — ${matching.length} lead(s) use this status. Reassign them first.`);
      return;
    }
    setLeadStatuses(prev => prev.filter(s => s !== st));
  };

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('All');
    setFilterCategory('All');
    setFilterSource('All');
    setFilterProduct('All');
    setFilterPriority('All');
    setFilterDateFrom('');
    setFilterDateTo('');
    setFilterHot(false);
  };

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [viewOnlyLead, setViewOnlyLead] = useState<any | null>(null);

  // Inline Row Edit State
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editRowData, setEditRowData] = useState<any>(null);
  const [isSavingLead, setIsSavingLead] = useState(false);
  const savingLeadRef = useRef(false);
  const savingInlineRef = useRef(false);

  const normalizePhoneDigits = (val?: string | null) => {
    const digits = String(val || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  };

  // Expandable Row State
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [quickFollowUpDate, setQuickFollowUpDate] = useState('');
  const [quickFollowUpNote, setQuickFollowUpNote] = useState('');
  const [editingFollowUp, setEditingFollowUp] = useState<{ leadId: string; index: number; date: string; note: string } | null>(null);

  // Expandable Category State
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  const getTodayIso = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const toInputDateIso = (rawDate: any): string => {
    const str = String(rawDate || '').trim().split('T')[0].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(str);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return getTodayIso();
  };

  const parseFollowUpTimeMs = (rawDate: any): number => {
    const str = String(rawDate || '').trim().split('T')[0].trim();
    if (!str) return 0;
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
    const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(str);
    if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])).getTime();
    const ms = new Date(str).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  };

  const sortFollowUpsNewestFirst = (items: any[]) => {
    return [...items].sort((a, b) => parseFollowUpTimeMs(b?.date) - parseFollowUpTimeMs(a?.date));
  };

  const toggleExpandRow = (leadId: string) => {
    if (expandedRowId === leadId) {
      setExpandedRowId(null);
      setEditingFollowUp(null);
      return;
    }
    setExpandedRowId(leadId);
    setQuickFollowUpDate(getTodayIso());
    setQuickFollowUpNote('');
    setEditingFollowUp(null);
  };

  const handleQuickAddFollowUp = async (lead: any) => {
    const todayIso = getTodayIso();
    const targetDate = quickFollowUpDate || todayIso;
    const trimmedNote = quickFollowUpNote.trim();
    if (targetDate > todayIso) {
      toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
      return;
    }
    if (!trimmedNote) {
      toast.warning('Please enter a follow-up note.');
      return;
    }
    const nextFollowUps = sortFollowUpsNewestFirst([
      { date: targetDate, note: trimmedNote },
      ...(Array.isArray(lead.followUps) ? lead.followUps : [])
    ]);
    try {
      await updateLead(lead.id, { followUps: nextFollowUps });
      setQuickFollowUpDate(todayIso);
      setQuickFollowUpNote('');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add follow-up.');
    }
  };

  const handleStartEditFollowUp = (leadId: string, index: number, fu: any) => {
    setEditingFollowUp({
      leadId,
      index,
      date: toInputDateIso(fu?.date),
      note: String(fu?.note || '')
    });
  };

  const handleSaveEditFollowUp = async (lead: any) => {
    if (!editingFollowUp || editingFollowUp.leadId !== lead.id) return;
    const todayIso = getTodayIso();
    const targetDate = editingFollowUp.date || todayIso;
    const trimmedNote = editingFollowUp.note.trim();
    if (targetDate > todayIso) {
      toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
      return;
    }
    if (!trimmedNote) {
      toast.warning('Please enter a follow-up note.');
      return;
    }
    const currentFollowUps = Array.isArray(lead.followUps) ? lead.followUps : [];
    const updatedFollowUps = sortFollowUpsNewestFirst(
      currentFollowUps.map((fu: any, idx: number) =>
        idx === editingFollowUp.index ? { ...fu, date: targetDate, note: trimmedNote } : fu
      )
    );
    try {
      await updateLead(lead.id, { followUps: updatedFollowUps });
      setEditingFollowUp(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update follow-up.');
    }
  };

  const handleDeleteFollowUp = async (lead: any, indexToRemove: number) => {
    const ok = await confirm({
      title: 'Delete Follow-up',
      message: 'Remove this follow-up entry from history?',
      variant: 'danger',
      confirmText: 'Delete'
    });
    if (!ok) return;
    const currentFollowUps = Array.isArray(lead.followUps) ? lead.followUps : [];
    const nextFollowUps = currentFollowUps.filter((_: any, idx: number) => idx !== indexToRemove);
    try {
      await updateLead(lead.id, { followUps: nextFollowUps });
      if (editingFollowUp?.leadId === lead.id) {
        setEditingFollowUp(null);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete follow-up.');
    }
  };

  const handleStartInlineEdit = (lead: any) => {
    setEditingRowId(lead.id);
    setEditRowData({
      ...lead,
      company: lead.company || '',
      contact: lead.contact || '',
      email: lead.email || '',
      phone: lead.phone || '',
      source: resolveSourceOption(lead.source || ''),
      product: getProductName(lead),
      productId: '',
      description: lead.description || '',
      status: lead.status === 'New' ? 'Lead' : (lead.status || 'Lead'),
    });
    setOpenMenuId(null);
  };

  const handleSaveInlineEdit = async () => {
    if (savingInlineRef.current) return;
    if (editingRowId && editRowData) {
      const todayIso = getTodayIso();
      if (editRowData.followUpDate && editRowData.followUpDate > todayIso) {
        toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
        return;
      }
      // Find the original lead to see if status changed
      const originalLead = leads.find(l => l.id === editingRowId);
      const trimmedNote = String(editRowData.followUpNote || '').trim();

      const updatedLead: any = { ...editRowData };
      if (editRowData.followUpDate || trimmedNote) {
        updatedLead.followUps = sortFollowUpsNewestFirst([
          { date: editRowData.followUpDate || todayIso, note: trimmedNote },
          ...(originalLead?.followUps || [])
        ]);
      }
      delete updatedLead.followUpDate;
      delete updatedLead.followUpNote;

      savingInlineRef.current = true;
      try {
        await updateLead(editingRowId, updatedLead);
      } catch (err: any) {
        toast.error(err?.message || 'Failed to update lead.');
        return;
      } finally {
        savingInlineRef.current = false;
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
    source: DEFAULT_SOURCES[0],
    product: '',
    category: 'Warm Lead',
    status: 'Lead',
    expectedIncome: '',
    description: '',
    isHot: false,
    followUpDate: '',
    followUpNote: ''
  });

  // Action Menu State
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [actionMenuCoords, setActionMenuCoords] = useState<{ top: number; right: number; showAbove: boolean } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);

  const closeActionMenu = () => {
    setOpenMenuId(null);
    setActionMenuCoords(null);
  };

  useEffect(() => {
    if (!openMenuId) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        actionMenuRef.current &&
        !actionMenuRef.current.contains(target) &&
        !(target instanceof Element && target.closest('[data-lead-action-trigger="true"]'))
      ) {
        closeActionMenu();
      }
    };
    const handleClose = () => closeActionMenu();
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeActionMenu();
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuId]);

  const resetForm = () => {
    setFormData({
      company: '',
      contact: '',
      email: '',
      phone: '',
      source: leadSources[0] || DEFAULT_SOURCES[0],
      product: '',
      category: 'Warm Lead',
      status: 'Lead',
      expectedIncome: '',
      description: '',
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
          source: resolveSourceOption(lead.source || ''),
          product: getProductName(lead),
          category: lead.category || 'Warm Lead',
          status: lead.status === 'New' ? 'Lead' : (lead.status || 'Lead'),
          expectedIncome: lead.expectedIncome !== undefined && lead.expectedIncome !== null ? String(lead.expectedIncome) : '',
          description: lead.description || '',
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
        if (isModalOpen) {
          handleCloseModal();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLeadRef.current) return;

    const todayIso = getTodayIso();
    const trimmedNote = formData.followUpNote.trim();
    if (formData.followUpDate && formData.followUpDate > todayIso) {
      toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
      return;
    }

    savingLeadRef.current = true;
    setIsSavingLead(true);
    try {
      if (editingLeadId) {
        const originalLead = leads.find(l => l.id === editingLeadId);
        const updatedData: any = {
          ...formData,
          product: formData.product.trim(),
          productId: '',
        };
        if (formData.followUpDate || trimmedNote) {
          updatedData.followUps = sortFollowUpsNewestFirst([
            { date: formData.followUpDate || todayIso, note: trimmedNote },
            ...(originalLead?.followUps || [])
          ]);
        }
        delete updatedData.followUpDate;
        delete updatedData.followUpNote;

        await updateLead(editingLeadId, updatedData);

        if (originalLead && originalLead.status !== 'Client Won' && formData.status === 'Client Won') {
          convertLeadToClient({ ...originalLead, ...formData });
        }
      } else {
        const normCompany = formData.company.trim().toLowerCase();
        const normPhone = normalizePhoneDigits(formData.phone);
        const duplicateMatch = leads.find(l => {
          const existingCompany = String(l?.company || '').trim().toLowerCase();
          const existingPhone = normalizePhoneDigits(l?.phone);
          const companyMatches = Boolean(normCompany && existingCompany && existingCompany === normCompany);
          const phoneMatches = Boolean(normPhone.length >= 7 && existingPhone.length >= 7 && existingPhone === normPhone);
          return companyMatches || phoneMatches;
        });

        if (duplicateMatch) {
          const matchLabel = duplicateMatch.company || duplicateMatch.contact || duplicateMatch.phone || 'this entry';
          const ok = await confirm({
            title: 'Possible Duplicate Lead',
            message: `A lead already exists for "${matchLabel}"${duplicateMatch.phone ? ` (${duplicateMatch.phone})` : ''}. Create another entry anyway?`,
            variant: 'warning',
            confirmText: 'Create Anyway'
          });
          if (!ok) return;
        }

        const newLead: any = {
          ...formData,
          product: formData.product.trim(),
          productId: '',
          id: `lead-${Date.now()}`,
          priority: formData.isHot ? 'High' : 'Medium',
          createdByUserName: currentUser?.name || 'Admin',
          date: todayIso,
          followUps: formData.followUpDate || trimmedNote ? [{ date: formData.followUpDate || todayIso, note: trimmedNote }] : []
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
    } finally {
      savingLeadRef.current = false;
      setIsSavingLead(false);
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
      const prodName = getProductName(lead);
      const matchesSearch = 
        (lead.company || '').toLowerCase().includes(searchLower) ||
        (lead.contact || '').toLowerCase().includes(searchLower) ||
        (lead.email || '').toLowerCase().includes(searchLower) ||
        (lead.phone || '').toLowerCase().includes(searchLower) ||
        (lead.source && lead.source.toLowerCase().includes(searchLower)) ||
        (prodName && prodName.toLowerCase().includes(searchLower)) ||
        (lead.category && lead.category.toLowerCase().includes(searchLower)) ||
        (lead.description && lead.description.toLowerCase().includes(searchLower)) ||
        (Array.isArray(lead.followUps) && lead.followUps.some((fu: any) => String(fu?.note || '').toLowerCase().includes(searchLower))) ||
        (lead.status && lead.status.toLowerCase().includes(searchLower)) ||
        (lead.priority && lead.priority.toLowerCase().includes(searchLower)) ||
        (lead.expectedIncome !== undefined && lead.expectedIncome !== null && lead.expectedIncome.toString().includes(searchLower));

      if (!matchesSearch) return false;

      // 3. Master Filters
      if (filterStatus !== 'All' && lead.status !== filterStatus) return false;
      if (filterCategory !== 'All' && lead.category !== filterCategory) return false;
      if (filterSource !== 'All' && normalizeSourceKey(lead.source) !== normalizeSourceKey(filterSource)) return false;
      if (filterProduct !== 'All' && prodName.toLowerCase() !== filterProduct.toLowerCase()) return false;
      if (filterPriority !== 'All' && lead.priority !== filterPriority) return false;
      
      if (filterDateFrom && lead.date && new Date(lead.date) < new Date(filterDateFrom)) return false;
      if (filterDateTo && lead.date && new Date(lead.date) > new Date(filterDateTo)) return false;

      return true;
    });
  }, [leads, products, searchTerm, filterStatus, filterCategory, filterSource, filterProduct, filterPriority, filterDateFrom, filterDateTo, filterHot]);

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
      case "Follow Up": colorClass = "bg-sky-100 text-sky-700 border-sky-200"; break;
      case "Not Connected": colorClass = "bg-orange-100 text-orange-700 border-orange-200"; break;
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
        {availableStatuses.map(opt => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    );
  };

  return (
    <div className="w-full relative">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-800 drop-shadow-sm mb-1">Sales Management</h1>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => {
              setShowStatusManager(m => !m);
              setShowCategoryManager(false);
              setShowSourceManager(false);
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all hover:-translate-y-0.5 flex items-center gap-2 ${
              showStatusManager
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'bg-white/60 text-gray-600 border-white/60 hover:bg-white/80'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Manage Status
          </button>
          <button
            onClick={() => {
              setShowCategoryManager(m => !m);
              setShowSourceManager(false);
              setShowStatusManager(false);
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all hover:-translate-y-0.5 flex items-center gap-2 ${
              showCategoryManager
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'bg-white/60 text-gray-600 border-white/60 hover:bg-white/80'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Manage Categories
          </button>
          <button
            onClick={() => {
              setShowSourceManager(m => !m);
              setShowCategoryManager(false);
              setShowStatusManager(false);
            }}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-all hover:-translate-y-0.5 flex items-center gap-2 ${
              showSourceManager
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'bg-white/60 text-gray-600 border-white/60 hover:bg-white/80'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            Manage Sources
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

      {/* Status Manager Panel */}
      {showStatusManager && (
        <OptionManagerPanel
          title="Lead Statuses"
          subtitle="Add, edit, or remove status dropdown options"
          itemNoun="status"
          items={leadStatuses}
          getCount={st => {
            const stLower = st.trim().toLowerCase();
            return leads.filter(l => String(l.status === 'New' ? 'Lead' : (l.status || '')).trim().toLowerCase() === stLower).length;
          }}
          editingItem={editingStatus}
          onStartEdit={st => setEditingStatus({ original: st, value: st })}
          onChangeEdit={value => setEditingStatus(prev => (prev ? { ...prev, value } : null))}
          onSaveEdit={handleSaveRenameStatus}
          onCancelEdit={() => setEditingStatus(null)}
          onDelete={handleDeleteStatus}
          onReorder={(from, to) => setLeadStatuses(prev => reorderStringList(prev, from, to))}
          newInput={newStatusInput}
          onChangeNewInput={setNewStatusInput}
          onAdd={handleAddStatus}
          isDuplicateNew={leadStatuses.some(s => s.trim().toLowerCase() === newStatusInput.trim().toLowerCase())}
          duplicateMessage="This status already exists."
          placeholder="e.g. Negotiation, Quotation Sent..."
        />
      )}

      {/* Category Manager Panel */}
      {showCategoryManager && (
        <OptionManagerPanel
          title="Lead Categories"
          subtitle="Add, edit, or remove categories for grouping leads"
          itemNoun="category"
          items={leadCategories}
          getCount={cat => leads.filter(l => l.category === cat).length}
          editingItem={editingCategory}
          onStartEdit={cat => setEditingCategory({ original: cat, value: cat })}
          onChangeEdit={value => setEditingCategory(prev => (prev ? { ...prev, value } : null))}
          onSaveEdit={handleSaveRenameCategory}
          onCancelEdit={() => setEditingCategory(null)}
          onDelete={handleDeleteCategory}
          onReorder={(from, to) => setLeadCategories(prev => reorderStringList(prev, from, to))}
          newInput={newCategoryInput}
          onChangeNewInput={setNewCategoryInput}
          onAdd={handleAddCategory}
          isDuplicateNew={leadCategories.some(c => c.toLowerCase() === newCategoryInput.trim().toLowerCase())}
          duplicateMessage="This category already exists."
          placeholder="e.g. VIP Lead, Partner..."
        />
      )}

      {/* Source Manager Panel */}
      {showSourceManager && (
        <OptionManagerPanel
          title="Lead Sources"
          subtitle="Add, edit, or remove source dropdown options"
          itemNoun="source"
          items={leadSources}
          getCount={src => leads.filter(l => normalizeSourceKey(l.source) === normalizeSourceKey(src)).length}
          editingItem={editingSource}
          onStartEdit={src => setEditingSource({ original: src, value: src })}
          onChangeEdit={value => setEditingSource(prev => (prev ? { ...prev, value } : null))}
          onSaveEdit={handleSaveRenameSource}
          onCancelEdit={() => setEditingSource(null)}
          onDelete={handleDeleteSource}
          onReorder={(from, to) => setLeadSources(prev => reorderStringList(prev, from, to))}
          newInput={newSourceInput}
          onChangeNewInput={setNewSourceInput}
          onAdd={handleAddSource}
          isDuplicateNew={leadSources.some(s => normalizeSourceKey(s) === normalizeSourceKey(newSourceInput))}
          duplicateMessage="This source already exists."
          placeholder="e.g. Justdial, Walk-in..."
        />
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
              {(searchTerm !== '' || filterStatus !== 'All' || filterCategory !== 'All' || filterSource !== 'All' || filterProduct !== 'All' || filterPriority !== 'All' || filterDateFrom !== '' || filterDateTo !== '' || filterHot) && (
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
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Status</label>
                  <SearchableSelect
                    value={filterStatus}
                    onChange={setFilterStatus}
                    options={[
                      { value: 'All', label: 'All Status' },
                      ...availableStatuses.map(s => ({ value: s, label: s }))
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Category</label>
                  <SearchableSelect
                    value={filterCategory}
                    onChange={setFilterCategory}
                    options={[
                      { value: 'All', label: 'All Categories' },
                      ...leadCategories.map(c => ({ value: c, label: c }))
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Source</label>
                  <SearchableSelect
                    value={filterSource}
                    onChange={setFilterSource}
                    options={[
                      { value: 'All', label: 'All Sources' },
                      ...availableSources.map(s => ({ value: s, label: s }))
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Product</label>
                  <SearchableSelect
                    value={filterProduct}
                    onChange={setFilterProduct}
                    options={[
                      { value: 'All', label: 'All Products' },
                      ...availableProducts
                    ]}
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
                  placeholder="Search by company, contact or phone..." 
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
                            <th className="px-5 py-3">Product</th>
                            <th className="px-5 py-3">Status</th>
                            <th className="px-5 py-3">Follow-up</th>
                            <th className="px-5 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {categoryLeads.map((lead) => (
                            <Fragment key={lead.id}>
                            <tr className={`border-b transition-colors ${
                              lead.status === 'Client Lost'
                                ? 'bg-rose-100 border-rose-200 hover:bg-rose-100/90'
                                : lead.status === 'Client Won'
                                ? 'bg-emerald-100 border-emerald-200 hover:bg-emerald-100/90'
                                : 'border-white/20 hover:bg-white/30'
                            }`}>
                              {editingRowId === lead.id ? (
                                <>
                                  <td className="px-5 py-3">
                                    <input type="text" value={editRowData.company} onChange={e => setEditRowData({...editRowData, company: e.target.value})} className="w-full mb-1.5 px-2 py-1 bg-white/70 border border-primary rounded text-sm text-gray-800" placeholder="Company" />
                                    <textarea
                                      rows={2}
                                      value={editRowData.description || ''}
                                      onChange={e => setEditRowData({...editRowData, description: e.target.value})}
                                      className="w-full mb-1.5 px-2 py-1 bg-white/70 border border-primary/50 rounded text-xs text-gray-700 resize-y"
                                      placeholder="Lead description..."
                                    />
                                    <button type="button" onClick={() => setEditRowData({...editRowData, isHot: !editRowData.isHot})} className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded transition-colors border ${editRowData.isHot ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'}`} title="Toggle Hot Lead">
                                      <Flame className={`w-3.5 h-3.5 ${editRowData.isHot ? 'text-orange-500 fill-orange-500' : 'text-gray-400'}`} />
                                      {editRowData.isHot ? 'Hot Lead' : 'Mark Hot'}
                                    </button>
                                  </td>
                                  <td className="px-5 py-3">
                                    <input type="text" value={editRowData.contact} onChange={e => setEditRowData({...editRowData, contact: e.target.value})} className="w-full mb-1 px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Contact" />
                                    <input type="tel" value={editRowData.phone} onChange={e => setEditRowData({...editRowData, phone: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800" placeholder="Phone" />
                                  </td>
                                  <td className="px-5 py-3">
                                    <select
                                      value={editRowData.source || ''}
                                      onChange={e => setEditRowData({...editRowData, source: e.target.value})}
                                      className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800"
                                    >
                                      {!editRowData.source && <option value="">Select Source...</option>}
                                      {availableSources.map(src => (
                                        <option key={src} value={src}>{src}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-5 py-3">
                                    <input
                                      type="text"
                                      value={editRowData.product || ''}
                                      onChange={e => setEditRowData({...editRowData, product: e.target.value, productId: ''})}
                                      className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800"
                                      placeholder="Product"
                                    />
                                  </td>
                                  <td className="px-5 py-3">
                                    <select value={editRowData.status} onChange={e => setEditRowData({...editRowData, status: e.target.value})} className="w-full px-2 py-1 bg-white/70 border border-primary rounded text-xs text-gray-800">
                                      {availableStatuses.map(opt => (
                                        <option key={opt} value={opt}>{opt}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-5 py-3">
                                    <input 
                                      type="date" 
                                      max={getTodayIso()}
                                      value={editRowData.followUpDate || ''} 
                                      onChange={e => {
                                        const todayIso = getTodayIso();
                                        if (e.target.value && e.target.value > todayIso) {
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
                                          onClick={() => toggleExpandRow(lead.id)}
                                          className="p-1 text-gray-400 hover:text-primary hover:bg-primary/10 rounded transition-colors"
                                          title="Expand Description & Follow-up History"
                                        >
                                          {expandedRowId === lead.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                        </button>
                                        <span className="font-bold text-gray-800 text-sm">{lead.company || lead.contact || 'Unnamed Lead'}</span>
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
                                        {lead.description && (
                                          <p className="text-[11px] text-gray-600 line-clamp-1 max-w-[220px]" title={lead.description}>
                                            {lead.description}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-5 py-3">
                                    <div className="flex flex-col">
                                      <span className="text-[13px] font-bold text-gray-700">{lead.contact || '—'}</span>
                                      <div className="flex flex-col gap-1 mt-1">
                                        {lead.email && (
                                          <div className="flex items-center gap-1 text-[11px] text-gray-500">
                                            <Mail className="w-3 h-3" /> {lead.email}
                                          </div>
                                        )}
                                        {lead.phone && (
                                          <div className="flex items-center gap-1 text-[11px] text-gray-500">
                                            <Phone className="w-3 h-3" /> {lead.phone}
                                          </div>
                                        )}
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
                                    <span className="text-[12px] font-medium text-gray-700">
                                      {getProductName(lead) || <span className="text-gray-400">—</span>}
                                    </span>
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
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setViewOnlyLead(lead);
                                      }}
                                      className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors mr-1 cursor-pointer"
                                      title="View Lead Details (Read-only)"
                                    >
                                      <Eye className="w-4 h-4" />
                                    </button>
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
                                        type="button"
                                        data-lead-action-trigger="true"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (openMenuId === lead.id) {
                                            closeActionMenu();
                                            return;
                                          }
                                          const rect = e.currentTarget.getBoundingClientRect();
                                          const spaceBelow = window.innerHeight - rect.bottom;
                                          const showAbove = spaceBelow < 110 && rect.top > 110;
                                          setActionMenuCoords({
                                            top: showAbove ? rect.top - 4 : rect.bottom + 4,
                                            right: Math.max(8, window.innerWidth - rect.right),
                                            showAbove,
                                          });
                                          setOpenMenuId(lead.id);
                                        }}
                                        className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors ml-1 cursor-pointer"
                                        title="More actions"
                                      >
                                        <MoreHorizontal className="w-4 h-4" />
                                      </button>
                                    )}

                                    {openMenuId === lead.id && actionMenuCoords && (canCreateEditLeads || canDeleteLeads) && createPortal(
                                      <div
                                        ref={actionMenuRef}
                                        style={{
                                          position: 'fixed',
                                          top: actionMenuCoords.top,
                                          right: actionMenuCoords.right,
                                          transform: actionMenuCoords.showAbove ? 'translateY(-100%)' : undefined,
                                        }}
                                        className="w-36 bg-white/95 backdrop-blur-xl border border-gray-200/80 rounded-xl shadow-xl z-[90] py-1 overflow-hidden"
                                      >
                                        {canCreateEditLeads && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              closeActionMenu();
                                              handleOpenModal(lead.id);
                                            }}
                                            className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-primary/10 hover:text-primary flex items-center gap-2 cursor-pointer"
                                          >
                                            <Edit className="w-4 h-4" /> Full Edit
                                          </button>
                                        )}
                                        {canDeleteLeads && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              closeActionMenu();
                                              handleDeleteLead(lead.id);
                                            }}
                                            className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50/70 flex items-center gap-2 cursor-pointer"
                                          >
                                            <Trash2 className="w-4 h-4" /> Delete
                                          </button>
                                        )}
                                      </div>,
                                      document.body
                                    )}
                                  </td>
                                </>
                              )}
                            </tr>
                            {expandedRowId === lead.id && (
                              <tr className={
                                lead.status === 'Client Lost'
                                  ? 'bg-rose-100/60'
                                  : lead.status === 'Client Won'
                                  ? 'bg-emerald-100/60'
                                  : 'bg-white/40'
                              }>
                                <td colSpan={7} className="px-8 py-6 border-b border-white/20">
                                  <div className="flex flex-col space-y-5">
                                    <div>
                                      <h4 className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-2">
                                        <FileText className="w-4 h-4 text-primary" /> Lead Description
                                      </h4>
                                      {lead.description && String(lead.description).trim() ? (
                                        <div className="bg-white/60 border border-white/60 rounded-xl p-3.5 text-sm text-gray-700 whitespace-pre-wrap leading-relaxed shadow-sm">
                                          {lead.description}
                                        </div>
                                      ) : (
                                        <p className="text-sm text-gray-500 italic">No description added for this lead.</p>
                                      )}
                                    </div>
                                    <div>
                                      <h4 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-2">
                                        <History className="w-4 h-4 text-primary" /> Follow-up History
                                        <span className="bg-primary/10 text-primary text-[11px] font-bold px-2 py-0.5 rounded-full">
                                          {Array.isArray(lead.followUps) ? lead.followUps.length : 0}
                                        </span>
                                      </h4>
                                      {canCreateEditLeads && (
                                        <div className="mb-4 flex flex-col sm:flex-row gap-2 bg-white/70 border border-white/80 rounded-xl p-2.5 shadow-2xs">
                                          <input
                                            type="date"
                                            max={getTodayIso()}
                                            value={quickFollowUpDate}
                                            onChange={e => {
                                              const todayIso = getTodayIso();
                                              if (e.target.value && e.target.value > todayIso) {
                                                toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
                                                return;
                                              }
                                              setQuickFollowUpDate(e.target.value);
                                            }}
                                            className="px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                          />
                                          <input
                                            type="text"
                                            value={quickFollowUpNote}
                                            onChange={e => setQuickFollowUpNote(e.target.value)}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleQuickAddFollowUp(lead);
                                              }
                                            }}
                                            placeholder="Log a new follow-up note..."
                                            className="flex-1 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => handleQuickAddFollowUp(lead)}
                                            className="px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                                          >
                                            <Plus className="w-3.5 h-3.5" /> Add
                                          </button>
                                        </div>
                                      )}
                                      {lead.followUps && lead.followUps.length > 0 ? (
                                        <div className="space-y-4">
                                          {lead.followUps.map((fu: any, idx: number) => {
                                            const activeEdit = editingFollowUp && editingFollowUp.leadId === lead.id && editingFollowUp.index === idx ? editingFollowUp : null;
                                            return (
                                              <div key={idx} className="flex gap-4 relative">
                                                {idx !== lead.followUps.length - 1 && (
                                                  <div className="absolute left-1.5 top-5 bottom-[-20px] w-0.5 bg-primary/20"></div>
                                                )}
                                                <div className="w-3 h-3 rounded-full bg-primary mt-1 relative z-10 shrink-0"></div>
                                                <div className="bg-white/60 border border-white/60 rounded-xl p-3 flex-1 shadow-sm">
                                                  {activeEdit ? (
                                                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                                                      <input
                                                        type="date"
                                                        max={getTodayIso()}
                                                        value={activeEdit.date}
                                                        onChange={e => {
                                                          const todayIso = getTodayIso();
                                                          if (e.target.value && e.target.value > todayIso) {
                                                            toast.warning('Upcoming dates are not allowed for follow-ups. Please select today or a past date.');
                                                            return;
                                                          }
                                                          setEditingFollowUp(prev => (prev ? { ...prev, date: e.target.value } : prev));
                                                        }}
                                                        className="px-2.5 py-1.5 bg-white border border-primary/40 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                                      />
                                                      <input
                                                        type="text"
                                                        value={activeEdit.note}
                                                        onChange={e => setEditingFollowUp(prev => (prev ? { ...prev, note: e.target.value } : prev))}
                                                        onKeyDown={e => {
                                                          if (e.key === 'Enter') {
                                                            e.preventDefault();
                                                            handleSaveEditFollowUp(lead);
                                                          } else if (e.key === 'Escape') {
                                                            setEditingFollowUp(null);
                                                          }
                                                        }}
                                                        placeholder="Follow-up note..."
                                                        className="flex-1 px-3 py-1.5 bg-white border border-primary/40 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                                      />
                                                      <div className="flex items-center gap-1 justify-end shrink-0">
                                                        <button
                                                          type="button"
                                                          onClick={() => handleSaveEditFollowUp(lead)}
                                                          className="p-1.5 text-green-600 bg-green-50 hover:bg-green-100 rounded-lg transition-colors cursor-pointer"
                                                          title="Save follow-up"
                                                        >
                                                          <Check className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => setEditingFollowUp(null)}
                                                          className="p-1.5 text-gray-500 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer"
                                                          title="Cancel edit"
                                                        >
                                                          <X className="w-4 h-4" />
                                                        </button>
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <>
                                                      <div className="flex items-center justify-between gap-2 mb-1">
                                                        <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                                                          <Clock className="w-3.5 h-3.5" /> {fu?.date ? formatDate(fu.date, dateFormat) : '—'}
                                                        </div>
                                                        {canCreateEditLeads && (
                                                          <div className="flex items-center gap-1">
                                                            <button
                                                              type="button"
                                                              onClick={() => handleStartEditFollowUp(lead.id, idx, fu)}
                                                              className="p-1 text-gray-400 hover:text-primary hover:bg-primary/10 rounded-md transition-colors cursor-pointer"
                                                              title="Edit follow-up"
                                                            >
                                                              <Edit className="w-3.5 h-3.5" />
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => handleDeleteFollowUp(lead, idx)}
                                                              className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                                              title="Delete follow-up"
                                                            >
                                                              <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                          </div>
                                                        )}
                                                      </div>
                                                      {fu?.note && String(fu.note).trim() ? (
                                                        <p className="text-sm text-gray-700 whitespace-pre-wrap">{fu.note}</p>
                                                      ) : (
                                                        <p className="text-sm text-gray-400 italic">No note recorded</p>
                                                      )}
                                                    </>
                                                  )}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <p className="text-sm text-gray-500 italic">No follow-up history available for this lead.</p>
                                      )}
                                    </div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                    Company Name
                  </label>
                  <input type="text" value={formData.company} onChange={e => setFormData({...formData, company: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="Acme Corp" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
                    Contact Person
                  </label>
                  <input type="text" value={formData.contact} onChange={e => setFormData({...formData, contact: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="John Doe" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Phone</label>
                  <input type="tel" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800" placeholder="+1 234-567-8900" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Source</label>
                  <SearchableSelect
                    value={formData.source}
                    onChange={val => setFormData({...formData, source: val})}
                    options={availableSources.map(s => ({ value: s, label: s }))}
                    placeholder="Select Source..."
                  />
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
                    options={availableStatuses.map(s => ({ value: s, label: s }))}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Follow-up Date</label>
                  <input 
                    type="date" 
                    max={getTodayIso()}
                    value={formData.followUpDate} 
                    onChange={e => {
                      const todayIso = getTodayIso();
                      if (e.target.value && e.target.value > todayIso) {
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
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Product</label>
                  <input
                    type="text"
                    value={formData.product}
                    onChange={e => setFormData({ ...formData, product: e.target.value })}
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800"
                    placeholder="e.g. Visiting Card, Brochure, Banner..."
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Description</label>
                  <textarea
                    rows={3}
                    value={formData.description}
                    onChange={e => setFormData({...formData, description: e.target.value})}
                    className="w-full px-3 py-2 bg-white/50 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all text-gray-800 resize-y"
                    placeholder="Enter lead requirements, project scope, or notes..."
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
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
                <button type="button" onClick={handleCloseModal} disabled={isSavingLead} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/50 rounded-xl transition-all border border-transparent hover:border-gray-200 disabled:opacity-50">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingLead} className="px-6 py-2 text-sm font-semibold text-white bg-primary hover:bg-primary rounded-xl transition-all shadow-md disabled:opacity-60 disabled:cursor-not-allowed">
                  {isSavingLead ? 'Saving...' : (editingLeadId ? 'Save Changes' : 'Create Lead')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View-Only Lead Card Modal */}
      {viewOnlyLead && (
        <LeadDetailsModal
          lead={viewOnlyLead}
          productName={getProductName(viewOnlyLead)}
          onClose={() => setViewOnlyLead(null)}
        />
      )}
    </div>
  );
}
