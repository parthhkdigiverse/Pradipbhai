import { useEffect } from 'react';
import {
  X,
  Users,
  Calendar,
  Clock,
  User,
  Mail,
  Phone,
  Flame,
  Eye,
  FileText,
  History,
  Tag
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import { formatDate } from '../utils/dateFormatter';

interface LeadDetailsModalProps {
  lead: any | null;
  productName?: string;
  onClose: () => void;
}

const getStatusBadgeClasses = (status: string) => {
  switch (status) {
    case 'Client Won':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Client Lost':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Proposal Sent':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Contacted':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Follow Up':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Not Connected':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'On Hold':
      return 'bg-primary/10 text-primary border-primary/30';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const getPriorityBadgeClasses = (priority: string) => {
  switch (priority) {
    case 'High':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Low':
      return 'bg-slate-50 text-slate-600 border-slate-200';
    default:
      return 'bg-amber-50 text-amber-700 border-amber-200';
  }
};

export function LeadDetailsModal({ lead, productName, onClose }: LeadDetailsModalProps) {
  const { dateFormat } = useSettings();

  useEffect(() => {
    if (!lead) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lead, onClose]);

  if (!lead) return null;

  const status = lead.status === 'New' ? 'Lead' : (lead.status || 'Lead');
  const priority = lead.priority || (lead.isHot ? 'High' : 'Medium');
  const expectedIncome = Number(lead.expectedIncome ?? lead.expected_income ?? 0) || 0;
  const followUps: any[] = Array.isArray(lead.followUps) ? lead.followUps : [];

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div
        className="relative bg-white/95 backdrop-blur-xl rounded-[2rem] shadow-2xl border border-white/80 max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh] z-10 animate-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-gray-50/80 via-white to-gray-50/80 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center border border-primary/20 text-primary">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-gray-800 leading-tight">Lead Details</h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600 border border-gray-200">
                  <Eye className="w-3 h-3" /> View Only
                </span>
              </div>
              <p className="text-xs text-gray-500 font-mono">ID: {lead.id}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100/80 rounded-xl transition-colors cursor-pointer"
            title="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Main Company & Status Hero */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-primary/5 via-primary/2 to-transparent border border-primary/15">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold text-gray-900 leading-snug">{lead.company || 'Unnamed Lead'}</h2>
                {lead.isHot && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-600 border border-orange-200">
                    <Flame className="w-3 h-3 fill-orange-500 text-orange-500" />
                    Hot Lead
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${getStatusBadgeClasses(status)}`}>
                  {status}
                </span>
                <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${getPriorityBadgeClasses(priority)}`}>
                  {priority} Priority
                </span>
                {lead.category && (
                  <span className="px-2.5 py-1 rounded-lg text-xs font-bold border bg-purple-50 text-purple-700 border-purple-200 flex items-center gap-1">
                    <Tag className="w-3 h-3" />
                    {lead.category}
                  </span>
                )}
              </div>
            </div>

            {/* Highlight Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-primary/10 mt-3 text-center">
              <div className="bg-white/80 p-2.5 rounded-xl border border-gray-100 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">Expected Income</span>
                <span className="text-base font-extrabold text-emerald-600">₹{expectedIncome.toLocaleString()}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-gray-100 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">Source</span>
                <span className="text-sm font-bold text-gray-800 block truncate">{lead.source || '—'}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-gray-100 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">Product</span>
                <span className="text-sm font-bold text-gray-800 block truncate" title={productName || undefined}>{productName || '—'}</span>
              </div>
              <div className="bg-white/80 p-2.5 rounded-xl border border-gray-100 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">Follow-ups</span>
                <span className="text-base font-extrabold text-gray-800">{followUps.length}</span>
              </div>
            </div>
          </div>

          {/* Lead Description (View Only) */}
          <div className="p-4 rounded-2xl bg-gray-50/80 border border-gray-200/80 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
              <FileText className="w-4 h-4 text-primary" />
              <span>Lead Description</span>
            </div>
            {lead.description && String(lead.description).trim() ? (
              <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed font-medium">
                {lead.description}
              </p>
            ) : (
              <p className="text-sm text-gray-400 italic">No description added for this lead.</p>
            )}
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Contact Information Card */}
            <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-200/80 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
                <User className="w-4 h-4 text-primary" />
                <span>Contact Details</span>
              </div>
              <div className="space-y-2">
                <div>
                  <span className="text-[11px] text-gray-400 block">Contact Person</span>
                  <span className="text-sm font-bold text-gray-800">{lead.contact || '—'}</span>
                </div>
                <div className="pt-2 border-t border-gray-200/60 space-y-1.5 text-xs">
                  {lead.email && (
                    <div className="flex items-center gap-2 text-gray-700">
                      <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <a href={`mailto:${lead.email}`} className="hover:text-primary underline-offset-2 hover:underline truncate">
                        {lead.email}
                      </a>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-gray-700">
                    <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    {lead.phone ? (
                      <a href={`tel:${lead.phone}`} className="hover:text-primary underline-offset-2 hover:underline font-medium">
                        {lead.phone}
                      </a>
                    ) : (
                      <span className="text-gray-400 italic">No phone</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Timeline & Ownership Card */}
            <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-200/80 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
                <Calendar className="w-4 h-4 text-primary" />
                <span>Timeline & Ownership</span>
              </div>
              <div className="space-y-2">
                <div>
                  <span className="text-[11px] text-gray-400 block">Created Date</span>
                  <span className="text-sm font-bold text-gray-800">
                    {lead.date ? formatDate(lead.date, dateFormat) : '—'}
                  </span>
                </div>
                <div className="pt-2 border-t border-gray-200/60">
                  <span className="text-[11px] text-gray-400 block">Latest Follow-up</span>
                  <span className="text-xs font-semibold text-gray-700">
                    {followUps[0]?.date ? formatDate(followUps[0].date, dateFormat) : 'No follow-up logged'}
                  </span>
                </div>
                <div className="pt-2 border-t border-gray-200/60">
                  <span className="text-[11px] text-gray-400 block">Created By</span>
                  <span className="text-xs font-semibold text-gray-700">
                    {lead.createdByUserName || 'Admin'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Follow-up History */}
          <div className="p-4 rounded-2xl bg-gray-50/70 border border-gray-200/80 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-500 uppercase tracking-wider">
              <History className="w-4 h-4 text-primary" />
              <span>Follow-up History</span>
            </div>
            {followUps.length > 0 ? (
              <div className="space-y-2.5">
                {followUps.map((fu: any, idx: number) => (
                  <div key={idx} className="bg-white/90 border border-gray-200/70 rounded-xl p-3 shadow-2xs">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-primary mb-1">
                      <Clock className="w-3.5 h-3.5" />
                      {fu?.date ? formatDate(fu.date, dateFormat) : '—'}
                    </div>
                    <p className="text-xs text-gray-700 whitespace-pre-wrap leading-relaxed">
                      {fu?.note || <span className="text-gray-400 italic">No note recorded</span>}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400 italic">No follow-up history available for this lead.</p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex items-center justify-between flex-shrink-0">
          <p className="text-xs text-gray-400 font-medium">
            Read-only summary • All modifications are disabled
          </p>
          <button
            type="button"
            id="btn-close-lead-details"
            onClick={onClose}
            className="px-5 py-2 bg-gray-800 hover:bg-gray-900 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
