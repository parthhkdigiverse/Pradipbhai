import { useState, useRef, useEffect, useMemo, Fragment } from 'react';
import { useData } from '../context/DataContext';
import { useSettings } from '../context/SettingsContext';
import { formatDate } from '../utils/dateFormatter';
import { 
  Search, MessageSquare, Paperclip, Smile, Send, Check, CheckCheck, 
  Reply, Copy, Download, Trash2, Edit3, Star, MoreVertical, 
  X, FileText, Eye
} from 'lucide-react';

interface Attachment {
  name: string;
  url: string;
  type: 'image' | 'file';
  size?: string;
}

interface ReplyInfo {
  id: string | number;
  text: string;
  senderName: string;
}

interface Message {
  id: string | number;
  text: string;
  sender: 'me' | 'them';
  time: string;
  createdAt?: string | null;
  status?: 'sent' | 'delivered' | 'read';
  replyTo?: ReplyInfo | null;
  attachment?: Attachment | null;
  reactions?: Record<string, string[]>; // emoji -> array of user names/types
  isStarred?: boolean;
  isEdited?: boolean;
}



const COMMON_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉", "👏", "✅"];

export function ChatPage() {
  const { staff, currentUser, fetchUnreadSummaries: refreshGlobalUnread, onlineUsers } = useData();
  const { dateFormat } = useSettings();
  const currentUserId = currentUser?.id || localStorage.getItem('userId') || '';

  const parseTimestampDate = (createdAt?: string | null, fallbackId?: string | number): Date | null => {
    if (createdAt) {
      const d = new Date(createdAt);
      if (!isNaN(d.getTime())) return d;
    }
    if (typeof fallbackId === 'number' && fallbackId > 1600000000000) {
      const d = new Date(fallbackId);
      if (!isNaN(d.getTime())) return d;
    }
    return null;
  };

  const getLocalDayKey = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const formatChatDividerLabel = (d: Date): string => {
    const dayKey = getLocalDayKey(d);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
    const formatted = formatDate(dayKey, dateFormat);
    if (dayKey === getLocalDayKey(today)) return `Today · ${weekday}, ${formatted}`;
    if (dayKey === getLocalDayKey(yesterday)) return `Yesterday · ${weekday}, ${formatted}`;
    return `${weekday}, ${formatted}`;
  };

  const formatContactSidebarTime = (createdAt?: string | null, fallbackTime?: string, lastMsg?: Message): string => {
    const d = parseTimestampDate(createdAt || lastMsg?.createdAt, lastMsg?.id);
    if (!d) return fallbackTime || '';
    const dayKey = getLocalDayKey(d);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (dayKey === getLocalDayKey(today)) {
      return fallbackTime || d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (dayKey === getLocalDayKey(yesterday)) {
      return 'Yesterday';
    }
    return formatDate(dayKey, dateFormat);
  };
  const currentUserEmail = (currentUser?.email || localStorage.getItem('userEmail') || '').toLowerCase().trim();
  const isRootAdmin = currentUserId === 'super-admin' || currentUserId === 'emp-admin' || 
    currentUserEmail === 'admin@alphacreative.com' || currentUserEmail === 'admin@alpha.com';

  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [contactSummaries, setContactSummaries] = useState<Record<string, { lastMessage: string; time: string; createdAt?: string; sender?: string; unread?: number }>>({});

  const getContactLastActivityMs = (contactId: string | number): number => {
    const sId = String(contactId);
    const summary = contactSummaries[sId] || 
      (sId === 'emp-admin' ? contactSummaries['super-admin'] : 
      (sId === 'super-admin' ? contactSummaries['emp-admin'] : null));
    let summaryTime = 0;
    if (summary?.createdAt) {
      const parsed = new Date(summary.createdAt).getTime();
      if (!isNaN(parsed)) summaryTime = parsed;
    }
    
    const msgList = messages[sId] || 
      (sId === 'emp-admin' ? messages['super-admin'] : 
      (sId === 'super-admin' ? messages['emp-admin'] : null)) || [];
    let lastMsgTime = 0;
    if (msgList.length > 0) {
      const lastMsg = msgList[msgList.length - 1];
      if ((lastMsg as any).createdAt) {
        const parsed = new Date((lastMsg as any).createdAt).getTime();
        if (!isNaN(parsed)) lastMsgTime = parsed;
      } else if (typeof lastMsg.id === 'number' && lastMsg.id > 1600000000000) {
        lastMsgTime = lastMsg.id;
      }
    }

    return Math.max(summaryTime, lastMsgTime);
  };

  const onlineUserSet = useMemo(
    () => new Set((onlineUsers || []).map(u => String(u || '').trim().toLowerCase()).filter(Boolean)),
    [onlineUsers]
  );

  const isStaffOnline = (s: any): boolean => {
    const sId = String(s?.id || '').trim().toLowerCase();
    const sEmail = String(s?.email || '').trim().toLowerCase();
    if (sId && onlineUserSet.has(sId)) return true;
    if (sEmail && onlineUserSet.has(sEmail)) return true;
    if (
      (sId === 'emp-admin' || sId === 'super-admin' || sEmail === 'admin@alphacreative.com' || sEmail === 'admin@alpha.com') &&
      (onlineUserSet.has('emp-admin') ||
        onlineUserSet.has('super-admin') ||
        onlineUserSet.has('admin@alphacreative.com') ||
        onlineUserSet.has('admin@alpha.com'))
    ) {
      return true;
    }
    return false;
  };

  const MOCK_CONTACTS = useMemo(() => {
    return staff
      .filter(s => {
        // Exclude current user from their own contact list
        if (s.id === currentUserId) return false;
        if (currentUserEmail && s.email?.toLowerCase().trim() === currentUserEmail) return false;

        // If currently logged in as the root super-admin account, hide the duplicate root placeholder
        if (isRootAdmin && (s.id === 'emp-admin' || s.id === 'super-admin' || s.email?.toLowerCase().trim() === 'admin@alphacreative.com' || s.email?.toLowerCase().trim() === 'admin@alpha.com')) {
          return false;
        }

        return true;
      })
      .map((s: any) => {
        const summary =
          contactSummaries[s.id] ||
          (s.id === 'emp-admin' ? contactSummaries['super-admin'] : (s.id === 'super-admin' ? contactSummaries['emp-admin'] : null));
        return {
          id: s.id,
          name: s.name,
          email: s.email || '',
          role: s.role || 'Staff',
          type: 'team',
          status: isStaffOnline(s) ? 'online' : 'offline',
          lastMessage: summary?.lastMessage || 'No messages yet',
          time: summary?.time || '',
          createdAt: summary?.createdAt || null,
          unread: summary?.unread || 0,
          avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(s.name)}&background=random`
        };
      })
      .sort((a, b) => {
        const timeA = getContactLastActivityMs(a.id);
        const timeB = getContactLastActivityMs(b.id);
        if (timeA !== timeB) {
          return timeB - timeA; // Descending: Most recent message on top!
        }
        return a.name.localeCompare(b.name);
      });
  }, [staff, currentUserId, currentUserEmail, isRootAdmin, contactSummaries, messages, onlineUserSet]);

  const [activeContactId, setActiveContactId] = useState<string | number | null>(null);
  const [messageText, setMessageText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [showSearchInChat, setShowSearchInChat] = useState(false);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  
  // Interactive features states
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | number | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [activeMenuMsgId, setActiveMenuMsgId] = useState<string | number | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const prevScrollStateRef = useRef<{ contactId: string | number | null; msgCount: number; attCount: number }>({
    contactId: null,
    msgCount: 0,
    attCount: 0,
  });

  const activeContact = MOCK_CONTACTS.find(c => c.id === activeContactId);
  
  const rawMessages = activeContactId ? (
    messages[activeContactId] || 
    (activeContactId === 'emp-admin' ? messages['super-admin'] : (activeContactId === 'super-admin' ? messages['emp-admin'] : [])) || 
    []
  ) : [];
  
  const currentMessages = rawMessages.filter(m => {
    if (showStarredOnly && !m.isStarred) return false;
    if (chatSearchQuery.trim() && !m.text.toLowerCase().includes(chatSearchQuery.toLowerCase())) return false;
    return true;
  });

  const filteredContacts = MOCK_CONTACTS.filter(c => 
    c.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const showToast = (msg: string, kind: 'success' | 'error' = 'success') => {
    setToastType(kind);
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Sync active contact thread globally so DataContext suppresses unread bumps while focused on it
  useEffect(() => {
    if (activeContactId) {
      (window as any).__activeChatThread = {
        contactId: activeContactId,
        email: activeContact?.email || '',
      };
    } else {
      delete (window as any).__activeChatThread;
    }
    return () => {
      delete (window as any).__activeChatThread;
    };
  }, [activeContactId, activeContact?.email]);

  // Focus the chat message input directly when a conversation is opened or reply/edit is triggered
  useEffect(() => {
    if (!activeContactId) return;
    const raf = requestAnimationFrame(() => {
      messageInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [activeContactId, replyingTo, editingMsgId]);

  const updateMessagesForKey = (
    targetKey: string | number,
    updater: (list: Message[]) => Message[]
  ) => {
    const keyStr = String(targetKey);
    setMessages(prev => {
      const currentList =
        prev[keyStr] ||
        (keyStr === 'emp-admin' ? prev['super-admin'] : (keyStr === 'super-admin' ? prev['emp-admin'] : undefined)) ||
        [];
      const updated = updater(currentList);
      const next: Record<string, Message[]> = { ...prev, [keyStr]: updated };
      if (keyStr === 'emp-admin') next['super-admin'] = updated;
      if (keyStr === 'super-admin') next['emp-admin'] = updated;
      return next;
    });
  };

  const updateSummaryForKey = (
    targetKey: string | number,
    summary: { lastMessage: string; time: string; createdAt?: string; sender?: string; unread?: number } | undefined
  ) => {
    const keyStr = String(targetKey);
    setContactSummaries(prev => {
      const next = { ...prev };
      if (summary === undefined) {
        delete next[keyStr];
        if (keyStr === 'emp-admin') delete next['super-admin'];
        if (keyStr === 'super-admin') delete next['emp-admin'];
      } else {
        next[keyStr] = summary;
        if (keyStr === 'emp-admin') next['super-admin'] = summary;
        if (keyStr === 'super-admin') next['emp-admin'] = summary;
      }
      return next;
    });
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    const prev = prevScrollStateRef.current;
    const contactChanged = prev.contactId !== activeContactId;
    const newMessageAdded = rawMessages.length > prev.msgCount;
    const attachmentAdded = pendingAttachments.length > prev.attCount;

    if (contactChanged || newMessageAdded || attachmentAdded) {
      scrollToBottom();
    }

    prevScrollStateRef.current = {
      contactId: activeContactId,
      msgCount: rawMessages.length,
      attCount: pendingAttachments.length,
    };
  }, [activeContactId, rawMessages.length, pendingAttachments.length]);

  // Close menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (activeMenuMsgId !== null) {
        const target = e.target as HTMLElement;
        if (!target.closest('.msg-menu-container')) {
          setActiveMenuMsgId(null);
        }
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [activeMenuMsgId]);

  const getAuthHeaders = (): Record<string, string> => {
    const token = localStorage.getItem('authToken');
    return token ? { 'Authorization': `Bearer ${token}` } : {};
  };

  const areMessageListsEqual = (a: Message[], b: Message[]) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const m1 = a[i];
      const m2 = b[i];
      if (
        m1.id !== m2.id ||
        m1.text !== m2.text ||
        m1.sender !== m2.sender ||
        m1.status !== m2.status ||
        (m1.createdAt || '') !== (m2.createdAt || '') ||
        Boolean(m1.isEdited) !== Boolean(m2.isEdited) ||
        Boolean(m1.isStarred) !== Boolean(m2.isStarred) ||
        JSON.stringify(m1.reactions || {}) !== JSON.stringify(m2.reactions || {})
      ) {
        return false;
      }
    }
    return true;
  };

  const fetchRemoteMessages = async (contactId: string | number) => {
    try {
      const res = await fetch(`/api/chat/${contactId}`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setMessages(prev => {
            const keyStr = String(contactId);
            const existing =
              prev[keyStr] ||
              (keyStr === 'emp-admin' ? prev['super-admin'] : (keyStr === 'super-admin' ? prev['emp-admin'] : undefined)) ||
              [];
            const remoteIds = new Set(data.map((m: any) => m.id));
            const inFlight = existing.filter(m => typeof m.id === 'number' && !remoteIds.has(m.id));
            const merged = [...data, ...inFlight];
            if (areMessageListsEqual(existing, merged)) {
              return prev;
            }
            const next: Record<string, Message[]> = { ...prev, [keyStr]: merged };
            if (keyStr === 'emp-admin') next['super-admin'] = merged;
            if (keyStr === 'super-admin') next['emp-admin'] = merged;
            return next;
          });
        }
      }
    } catch (e) {
      console.warn("Could not fetch remote chat messages:", e);
    }
  };

  const fetchRecentSummaries = async () => {
    try {
      const res = await fetch('/api/chat/summary/recent', { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        setContactSummaries(data);
      }
    } catch {}
  };

  useEffect(() => {
    fetchRecentSummaries();
    const onFocus = () => {
      fetchRecentSummaries();
      if (activeContactId) {
        fetch(`/api/chat/${activeContactId}/read`, { method: 'POST', headers: getAuthHeaders() })
          .then(() => { if (refreshGlobalUnread) refreshGlobalUnread(); })
          .catch(() => {});
      } else if (refreshGlobalUnread) {
        refreshGlobalUnread();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshGlobalUnread, activeContactId]);

  // Request desktop notification permission on chat load
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  // Event-driven WebSocket listener: hooks into global WebSocket from DataContext
  useEffect(() => {
    const resolveWSContactKey = (contactId: any, altContactIds?: any[]): string => {
      const altList = (altContactIds || []).map(String);
      const contactIdStr = String(contactId || '').trim();
      const matched = MOCK_CONTACTS.find(c => {
        const cId = String(c.id).trim();
        const cEmail = (c.email || '').trim().toLowerCase();
        return cId === contactIdStr ||
          altList.includes(cId) ||
          (cEmail && (cEmail === contactIdStr.toLowerCase() || altList.includes(cEmail))) ||
          (cId === 'emp-admin' && (contactIdStr === 'super-admin' || altList.includes('super-admin'))) ||
          (cId === 'super-admin' && (contactIdStr === 'emp-admin' || altList.includes('emp-admin')));
      });
      return matched ? String(matched.id) : contactIdStr;
    };

    const isSameContactAsActive = (targetKey: string) => Boolean(activeContactId && (
      String(activeContactId) === String(targetKey) ||
      (String(activeContactId) === 'emp-admin' && String(targetKey) === 'super-admin') ||
      (String(activeContactId) === 'super-admin' && String(targetKey) === 'emp-admin')
    ));

    const updateContactMessages = (targetKey: string, updater: (list: Message[]) => Message[]) => {
      setMessages(prev => {
        const currentList = prev[targetKey] || [];
        const updated = updater(currentList);
        const next: Record<string, Message[]> = { ...prev, [targetKey]: updated };
        if (targetKey === 'emp-admin') next['super-admin'] = updated;
        if (targetKey === 'super-admin') next['emp-admin'] = updated;
        return next;
      });
    };

    const handleWSEvent = (e: any) => {
      try {
        const data = e.detail;
        if (!data) return;
        const { type, contactId, altContactIds, message, messageId } = data;
        const targetKey = resolveWSContactKey(contactId, altContactIds);

        if (type === 'new_message' && message) {
          const isViewingThis = isSameContactAsActive(targetKey);
          const effectiveMessage = (isViewingThis && message.sender === 'them')
            ? { ...message, status: 'read' as const }
            : message;

          updateContactMessages(targetKey, currentList => {
            if (currentList.some(m => m.id === effectiveMessage.id)) return currentList;
            return [...currentList, effectiveMessage];
          });

          // Update contact summary immediately with current timestamp for top ranking
          const nowIso = effectiveMessage.createdAt || new Date().toISOString();
          const nowTime = effectiveMessage.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

          setContactSummaries(prev => {
            const updatedSummary = {
              lastMessage: effectiveMessage.text || (effectiveMessage.attachment ? `📎 Attachment: ${effectiveMessage.attachment.name}` : 'Message'),
              time: nowTime,
              createdAt: nowIso,
              sender: effectiveMessage.sender || 'them',
              unread: isViewingThis ? 0 : (prev[targetKey]?.unread || 0) + (effectiveMessage.sender === 'them' ? 1 : 0)
            };
            const next = { ...prev, [targetKey]: updatedSummary };
            if (targetKey === 'emp-admin') next['super-admin'] = updatedSummary;
            if (targetKey === 'super-admin') next['emp-admin'] = updatedSummary;
            return next;
          });

          // Mark incoming message read immediately when focused and viewing that thread
          const isWindowFocused = typeof document === 'undefined' || (document.visibilityState === 'visible' && document.hasFocus());
          if (isViewingThis && message.sender === 'them' && isWindowFocused) {
            fetch(`/api/chat/${activeContactId}/read`, { method: 'POST', headers: getAuthHeaders() })
              .then(() => { if (refreshGlobalUnread) refreshGlobalUnread(); })
              .catch(() => {});
          }
        } else if (type === 'update_message' && message) {
          updateContactMessages(targetKey, currentList =>
            currentList.map(m => m.id === message.id ? { ...m, ...message } : m)
          );
        } else if (type === 'delete_message' && messageId) {
          updateContactMessages(targetKey, currentList =>
            currentList.filter(m => m.id !== messageId)
          );
          fetchRecentSummaries();
        } else if (type === 'messages_read') {
          updateContactMessages(targetKey, currentList =>
            currentList.map(m => m.sender === 'me' && m.status !== 'read' ? { ...m, status: 'read' } : m)
          );
        }
      } catch (e) {
        console.warn("Error processing app_ws_event in ChatPage", e);
      }
    };

    window.addEventListener('app_ws_event', handleWSEvent);
    return () => window.removeEventListener('app_ws_event', handleWSEvent);
  }, [MOCK_CONTACTS, activeContactId, refreshGlobalUnread]);

  // Fetch conversation on selection + gentle fallback sync only while tab is visible
  useEffect(() => {
    if (!activeContactId) return;
    fetchRemoteMessages(activeContactId);
    if (refreshGlobalUnread) refreshGlobalUnread();

    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchRemoteMessages(activeContactId);
        fetchRecentSummaries();
      }
    }, 15000);

    return () => clearInterval(interval);
  }, [activeContactId, refreshGlobalUnread]);

  // Handle Send or Update Message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!messageText.trim() && pendingAttachments.length === 0) || !activeContactId) return;

    if (editingMsgId !== null) {
      const targetKey = String(activeContactId);
      const prevMessagesSnapshot = [...rawMessages];
      const nextText = messageText;
      updateMessagesForKey(targetKey, list =>
        list.map(m => (m.id === editingMsgId ? { ...m, text: nextText, isEdited: true } : m))
      );
      try {
        const res = await fetch(`/api/chat/message/${editingMsgId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ text: nextText })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.detail || `HTTP ${res.status}`);
        }
        setEditingMsgId(null);
        setMessageText("");
        showToast("Message edited");
      } catch (err: any) {
        console.warn("Failed to edit chat message:", err);
        updateMessagesForKey(targetKey, () => prevMessagesSnapshot);
        showToast(err?.message ? `Edit failed: ${err.message}` : "Failed to edit message", "error");
      }
      return;
    }

    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const attachmentsToSend: (Attachment | null)[] = pendingAttachments.length > 0 ? pendingAttachments : [null];
    const targetContactId = String(activeContactId);
    const prevSummarySnapshot = contactSummaries[targetContactId];
    const textToSend = messageText;
    const attachmentsBackup = [...pendingAttachments];
    const replyPayload = replyingTo ? {
      id: replyingTo.id,
      text: replyingTo.text || (replyingTo.attachment ? `[${replyingTo.attachment.type}] ${replyingTo.attachment.name}` : ""),
      senderName: replyingTo.sender === "me" ? "Me" : activeContact?.name || "Them"
    } : null;

    setMessageText("");
    setPendingAttachments([]);
    setReplyingTo(null);
    setEmojiPickerOpen(false);

    for (let idx = 0; idx < attachmentsToSend.length; idx++) {
      const att = attachmentsToSend[idx];
      const payload = {
        text: idx === 0 ? textToSend : "",
        sender: "me" as const,
        time: timeStr,
        status: "sent" as const,
        attachment: att,
        replyTo: idx === 0 ? replyPayload : null,
      };

      const nowIso = new Date().toISOString();
      const tempMsg: Message = {
        id: Date.now() + idx,
        ...payload,
        createdAt: nowIso,
      };

      updateMessagesForKey(targetContactId, list => [...list, tempMsg]);
      updateSummaryForKey(targetContactId, {
        lastMessage: payload.text || (att ? `📎 Attachment: ${att.name}` : 'Message'),
        time: timeStr,
        createdAt: nowIso,
        sender: 'me',
        unread: 0
      });

      try {
        const res = await fetch(`/api/chat/${targetContactId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.detail || `HTTP ${res.status}`);
        }
        const result = await res.json();
        updateMessagesForKey(targetContactId, currentList => {
          if (currentList.some(m => m.id === result.id)) {
            return currentList.filter(m => m.id !== tempMsg.id);
          }
          return currentList.map(m => (m.id === tempMsg.id ? result : m));
        });
      } catch (err: any) {
        console.warn("Failed to send chat message:", err);
        updateMessagesForKey(targetContactId, list => list.filter(m => m.id !== tempMsg.id));
        updateSummaryForKey(targetContactId, prevSummarySnapshot);
        if (idx === 0 && textToSend) {
          setMessageText(prev => prev || textToSend);
        }
        if (att && attachmentsBackup[idx]) {
          setPendingAttachments(prev => [...prev, attachmentsBackup[idx]]);
        }
        showToast(err?.message ? `Send failed: ${err.message}` : "Failed to send message", "error");
      }
    }
  };

  // Drag and Drop Files
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB limit per file

  const processFiles = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const rejected: string[] = [];
    const validFiles = fileArray.filter(file => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        rejected.push(file.name);
        return false;
      }
      return true;
    });

    if (rejected.length > 0) {
      showToast(`Skipped ${rejected.join(', ')}: exceeds 5 MB limit`, 'error');
    }

    let loadedCount = 0;
    validFiles.forEach(file => {
      const isImg = file.type.startsWith('image/');
      const sizeMb = file.size < 1024 * 1024
        ? `${Math.max(1, Math.round(file.size / 1024))} KB`
        : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
      
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string;
        if (dataUrl) {
          setPendingAttachments(prev => [
            ...prev,
            {
              name: file.name,
              url: dataUrl,
              type: isImg ? 'image' : 'file',
              size: sizeMb
            }
          ]);
          loadedCount++;
          if (loadedCount === validFiles.length && rejected.length === 0) {
            showToast(`Added ${loadedCount} attachment(s)`);
          }
        }
      };
      reader.onerror = () => {
        showToast(`Failed to read attachment "${file.name}"`, 'error');
      };
      reader.readAsDataURL(file);
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  // Paste handler
  const handlePaste = (e: React.ClipboardEvent) => {
    if (e.clipboardData.files && e.clipboardData.files.length > 0) {
      e.preventDefault();
      processFiles(e.clipboardData.files);
    }
  };

  // File Upload via Button
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      e.target.value = '';
    }
  };

  // Copy Message Text
  const handleCopyMessage = (msg: Message) => {
    const content = msg.text || msg.attachment?.url || "";
    navigator.clipboard.writeText(content);
    showToast("Copied to clipboard!");
    setActiveMenuMsgId(null);
  };

  // Delete Message
  const handleDeleteMessage = async (msgId: number | string) => {
    if (!activeContactId) return;
    const targetKey = String(activeContactId);
    const prevMessagesSnapshot = [...rawMessages];
    updateMessagesForKey(targetKey, list => list.filter(m => m.id !== msgId));
    setActiveMenuMsgId(null);
    try {
      const res = await fetch(`/api/chat/message/${msgId}`, { method: 'DELETE', headers: getAuthHeaders() });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `HTTP ${res.status}`);
      }
      showToast("Message deleted");
    } catch (err: any) {
      console.warn("Failed to delete chat message:", err);
      updateMessagesForKey(targetKey, () => prevMessagesSnapshot);
      showToast(err?.message ? `Delete failed: ${err.message}` : "Failed to delete message", "error");
    }
  };

  // Toggle Starred
  const handleToggleStar = async (msgId: number | string) => {
    if (!activeContactId) return;
    const targetKey = String(activeContactId);
    const targetMsg = rawMessages.find(m => m.id === msgId);
    const prevStarState = Boolean(targetMsg?.isStarred);
    const newStarState = !prevStarState;

    updateMessagesForKey(targetKey, list =>
      list.map(m => (m.id === msgId ? { ...m, isStarred: newStarState } : m))
    );
    setActiveMenuMsgId(null);
    try {
      const res = await fetch(`/api/chat/message/${msgId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ isStarred: newStarState })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `HTTP ${res.status}`);
      }
      showToast("Updated starred status");
    } catch (err: any) {
      console.warn("Failed to star chat message:", err);
      updateMessagesForKey(targetKey, list =>
        list.map(m => (m.id === msgId ? { ...m, isStarred: prevStarState } : m))
      );
      showToast(err?.message ? `Star update failed: ${err.message}` : "Failed to update star status", "error");
    }
  };

  // React to Message (persisted to backend & synced via WebSocket)
  const handleAddReaction = async (msgId: string | number, emoji: string) => {
    if (!activeContactId) return;
    const targetKey = String(activeContactId);
    const reactorKey = currentUser?.name || currentUserId || 'me';
    const targetMsg = rawMessages.find(m => m.id === msgId);
    if (!targetMsg) return;

    const prevReactions = targetMsg.reactions || {};
    const currentReactions = { ...prevReactions };
    const users = currentReactions[emoji] || [];
    if (users.includes(reactorKey) || users.includes('me')) {
      currentReactions[emoji] = users.filter(u => u !== reactorKey && u !== 'me');
      if (currentReactions[emoji].length === 0) delete currentReactions[emoji];
    } else {
      currentReactions[emoji] = [...users, reactorKey];
    }

    updateMessagesForKey(targetKey, list =>
      list.map(m => (m.id === msgId ? { ...m, reactions: currentReactions } : m))
    );
    setActiveMenuMsgId(null);

    if (typeof msgId === 'string') {
      try {
        const res = await fetch(`/api/chat/message/${msgId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ reactions: currentReactions })
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch (err) {
        console.warn("Failed to persist chat reaction:", err);
        updateMessagesForKey(targetKey, list =>
          list.map(m => (m.id === msgId ? { ...m, reactions: prevReactions } : m))
        );
        showToast("Failed to update reaction", "error");
      }
    }
  };

  // Download / Save file
  const handleDownloadAttachment = (att: Attachment) => {
    const a = document.createElement('a');
    a.href = att.url;
    a.download = att.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="w-full h-[calc(100vh-8.5rem)] min-h-[620px] flex gap-5 relative">
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className={`fixed top-20 right-10 px-4 py-2.5 rounded-xl shadow-xl z-50 text-xs font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-top-3 backdrop-blur-md ${
          toastType === 'error' ? 'bg-rose-700/95 text-white' : 'bg-gray-900/90 text-white'
        }`}>
          <Check className={`w-4 h-4 ${toastType === 'error' ? 'text-rose-200' : 'text-emerald-400'}`} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxImage && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setLightboxImage(null)}>
          <div className="relative max-w-4xl max-h-[90vh]" onClick={e => e.stopPropagation()}>
            <img src={lightboxImage} alt="Enlarged preview" className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain" />
            <button 
              onClick={() => setLightboxImage(null)} 
              className="absolute -top-12 right-0 p-2 text-white/80 hover:text-white bg-white/10 rounded-full transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
            <button
              onClick={() => handleDownloadAttachment({ name: 'image.png', url: lightboxImage, type: 'image' })}
              className="absolute bottom-4 right-4 bg-white/20 hover:bg-white/30 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 backdrop-blur-md transition-all shadow-lg"
            >
              <Download className="w-4 h-4" /> Save Image
            </button>
          </div>
        </div>
      )}

      {/* Left Pane - Contact List */}
      <div className="w-1/3 max-w-[340px] glass-panel border border-white/60 rounded-3xl flex flex-col overflow-hidden shadow-sm shrink-0">
        <div className="p-5 border-b border-white/40 bg-white/20">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-black text-gray-800 tracking-tight">Chats</h2>
            <div className="flex items-center gap-1">
              <button 
                onClick={() => setShowStarredOnly(!showStarredOnly)} 
                title="Starred Messages" 
                className={`p-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                  showStarredOnly ? 'bg-amber-500 text-white shadow-md' : 'text-gray-500 hover:bg-white/50'
                }`}
              >
                <Star className="w-4 h-4 fill-current" />
              </button>
            </div>
          </div>
          
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input 
              type="text" 
              placeholder="Search chats..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white/60 border border-white/60 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 shadow-inner"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredContacts.length > 0 ? (
            filteredContacts.map(contact => {
              const contactMsgs = messages[contact.id] || [];
              const lastMsgObj = contactMsgs[contactMsgs.length - 1];
              const displayLastMsg = lastMsgObj ? (lastMsgObj.text || (lastMsgObj.attachment ? `📷 Attachment` : '')) : contact.lastMessage;
              const sidebarTimeLabel = formatContactSidebarTime(lastMsgObj?.createdAt || contact.createdAt, lastMsgObj?.time || contact.time, lastMsgObj);
              
              return (
                <button 
                  key={contact.id}
                  onClick={() => {
                    setActiveContactId(contact.id);
                    setReplyingTo(null);
                    setEditingMsgId(null);
                    setContactSummaries(prev => prev[contact.id]?.unread ? {
                      ...prev,
                      [contact.id]: { ...prev[contact.id], unread: 0 }
                    } : prev);
                    requestAnimationFrame(() => messageInputRef.current?.focus());
                  }}
                  className={`w-full flex items-center gap-3 p-3 rounded-2xl transition-all ${
                    activeContactId === contact.id ? 'bg-primary/10 border-primary/40 shadow-sm' : 'hover:bg-white/40 border-transparent'
                  } border`}
                >
                  <div className="relative">
                    <img src={contact.avatar} alt={contact.name} className="w-12 h-12 rounded-full border-2 border-white object-cover shadow-sm" />
                    {contact.status === 'online' && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white bg-emerald-500" title="Online"></span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 text-left">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <h4 className={`text-sm font-bold truncate ${activeContactId === contact.id ? 'text-primary' : 'text-gray-800'}`}>{contact.name}</h4>
                      <span className="text-[10px] font-semibold text-gray-400 shrink-0" title={contact.time}>{sidebarTimeLabel}</span>
                    </div>
                    {contact.email && (
                      <p className="text-[10px] text-gray-400 truncate -mt-0.5 mb-0.5">{contact.email}</p>
                    )}
                    <p className="text-xs text-gray-500 truncate font-medium">{displayLastMsg}</p>
                  </div>
                  {contact.unread > 0 && (
                    <div className="w-5 h-5 bg-primary rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 shadow-sm">
                      {contact.unread}
                    </div>
                  )}
                </button>
              );
            })
          ) : (
            <div className="text-center py-10 text-gray-400 text-sm font-medium">
              No chats found.
            </div>
          )}
        </div>
      </div>

      {/* Right Pane - Active Conversation Window */}
      {activeContact ? (
        <div 
          ref={chatContainerRef}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="flex-1 glass-panel border border-white/60 rounded-3xl flex flex-col overflow-hidden shadow-sm relative"
        >
          {/* Drag & Drop Visual Backdrop */}
          {isDragging && (
            <div className="absolute inset-0 bg-primary/20 backdrop-blur-md z-40 flex flex-col items-center justify-center border-4 border-dashed border-primary rounded-3xl animate-in fade-in duration-150">
              <div className="p-6 bg-white rounded-3xl shadow-2xl flex flex-col items-center gap-3">
                <Paperclip className="w-12 h-12 text-primary animate-bounce" />
                <h3 className="text-lg font-black text-gray-800">Drop files here to send</h3>
                <p className="text-xs text-gray-500 font-medium">Images & Documents supported</p>
              </div>
            </div>
          )}

          {/* WhatsApp Header (Clean & Functional: Search in chat, Starred filter toggle) */}
          <div className="px-6 py-4 border-b border-white/40 bg-white/30 flex items-center justify-between shrink-0 backdrop-blur-md z-10">
            <div className="flex items-center gap-3">
              <div className="relative">
                <img src={activeContact.avatar} alt={activeContact.name} className="w-10 h-10 rounded-full border-2 border-white shadow-sm" />
                {activeContact.status === 'online' && (
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white bg-emerald-500"></span>
                )}
              </div>
              <div>
                <h3 className="text-base font-black text-gray-800 flex items-center gap-2">
                  {activeContact.name}
                </h3>
                <p className={`text-[11px] font-bold tracking-wide ${activeContact.status === 'online' ? 'text-emerald-600' : 'text-gray-400'}`}>
                  {activeContact.status === 'online' ? 'Online' : 'Offline'}
                </p>
              </div>
            </div>

            {/* Top Bar Actions (WhatsApp Search & Filters) */}
            <div className="flex items-center gap-2">
              {showSearchInChat ? (
                <div className="flex items-center gap-2 bg-white/80 border border-white/80 rounded-xl px-3 py-1 shadow-inner animate-in fade-in slide-in-from-right-2">
                  <Search className="w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search in chat..."
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    className="bg-transparent border-none text-xs focus:outline-none w-36 text-gray-800 font-medium"
                    autoFocus
                  />
                  <button onClick={() => { setShowSearchInChat(false); setChatSearchQuery(""); }} className="text-gray-400 hover:text-gray-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button 
                  onClick={() => setShowSearchInChat(true)}
                  className="p-2 text-gray-500 hover:text-primary hover:bg-white/50 rounded-xl transition-all"
                  title="Search messages"
                >
                  <Search className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Chat Messages Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-gradient-to-b from-white/10 to-white/20">
            {currentMessages.length > 0 ? (
              currentMessages.map((msg, msgIdx) => {
                const isMe = msg.sender === "me";
                const isMenuOpen = activeMenuMsgId === msg.id;
                const msgDateObj = parseTimestampDate(msg.createdAt, msg.id);
                const msgDayKey = msgDateObj ? getLocalDayKey(msgDateObj) : null;
                const prevMsg = msgIdx > 0 ? currentMessages[msgIdx - 1] : null;
                const prevDateObj = prevMsg ? parseTimestampDate(prevMsg.createdAt, prevMsg.id) : null;
                const prevDayKey = prevDateObj ? getLocalDayKey(prevDateObj) : null;
                const showDateDivider = Boolean(msgDateObj && msgDayKey !== prevDayKey);
                const fullDateTitle = msgDateObj
                  ? `${msgDateObj.toLocaleDateString('en-US', { weekday: 'short' })}, ${formatDate(msgDayKey!, dateFormat)} • ${msg.time}`
                  : msg.time;

                return (
                  <Fragment key={msg.id}>
                    {showDateDivider && msgDateObj && (
                      <div className="flex justify-center my-3 sticky top-1 z-10 pointer-events-none">
                        <span className="px-3.5 py-1 rounded-full text-[11px] font-bold text-gray-600 bg-white/85 backdrop-blur-md border border-white shadow-sm">
                          {formatChatDividerLabel(msgDateObj)}
                        </span>
                      </div>
                    )}
                  <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} group relative animate-in fade-in slide-in-from-bottom-2 duration-200`}>
                    {/* Message Bubble Container */}
                    <div className="relative flex items-center max-w-[75%] gap-2 msg-menu-container">
                      
                      {/* Action Menu Trigger (Visible on Hover / Click) */}
                      <div className={`flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity ${isMe ? 'order-first' : 'order-last'}`}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveMenuMsgId(isMenuOpen ? null : msg.id);
                          }}
                          className="p-1.5 text-gray-400 hover:text-gray-700 bg-white/60 rounded-lg backdrop-blur-sm shadow-sm hover:bg-white transition-all"
                          title="Message Options"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Dropdown Options Box */}
                      {isMenuOpen && (
                        <div className={`absolute top-8 ${isMe ? 'right-0' : 'left-0'} z-30 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 w-44 space-y-1 animate-in fade-in zoom-in-95`}>
                          
                          {/* Quick Emoji Reaction Row */}
                          <div className="flex items-center justify-between p-1.5 bg-gray-50 rounded-xl mb-1 border border-gray-100 overflow-x-auto">
                            {COMMON_EMOJIS.slice(0, 5).map(emoji => (
                              <button
                                key={emoji}
                                onClick={() => handleAddReaction(msg.id, emoji)}
                                className="hover:scale-125 transition-transform text-sm p-1 rounded hover:bg-white"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>

                          <button
                            onClick={() => { setReplyingTo(msg); setActiveMenuMsgId(null); }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary rounded-xl transition-all"
                          >
                            <Reply className="w-3.5 h-3.5" /> Reply
                          </button>

                          <button
                            onClick={() => handleCopyMessage(msg)}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary rounded-xl transition-all"
                          >
                            <Copy className="w-3.5 h-3.5" /> Copy Text
                          </button>

                          <button
                            onClick={() => handleToggleStar(msg.id)}
                            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary rounded-xl transition-all"
                          >
                            <Star className={`w-3.5 h-3.5 ${msg.isStarred ? 'fill-amber-400 text-amber-500' : ''}`} /> 
                            {msg.isStarred ? 'Unstar' : 'Star Message'}
                          </button>

                          {msg.attachment && (
                            <button
                              onClick={() => { handleDownloadAttachment(msg.attachment!); setActiveMenuMsgId(null); }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary rounded-xl transition-all"
                            >
                              <Download className="w-3.5 h-3.5" /> Download File
                            </button>
                          )}

                          {isMe && (
                            <>
                              <button
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setMessageText(msg.text);
                                  setActiveMenuMsgId(null);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-primary/10 hover:text-primary rounded-xl transition-all"
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Edit Message
                              </button>

                              <button
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {/* Main Message Content */}
                      <div className={`px-4 py-3 rounded-2xl shadow-sm relative ${
                        isMe 
                          ? 'bg-primary text-white rounded-br-sm' 
                          : 'bg-white text-gray-800 rounded-bl-sm border border-white/80'
                      }`}>

                        {/* Quoted / Replied Snippet */}
                        {msg.replyTo && (
                          <div className={`mb-2 p-2 rounded-xl text-xs border-l-4 ${
                            isMe 
                              ? 'bg-white/15 border-white text-white/90' 
                              : 'bg-gray-100 border-primary text-gray-700'
                          }`}>
                            <p className="font-bold text-[10px] opacity-80">{msg.replyTo.senderName}</p>
                            <p className="truncate font-medium">{msg.replyTo.text}</p>
                          </div>
                        )}

                        {/* Attachment Content (Images / Documents) */}
                        {msg.attachment && (
                          <div className="mb-2">
                            {msg.attachment.type === 'image' ? (
                              <div className="relative group/img overflow-hidden rounded-xl cursor-pointer" onClick={() => setLightboxImage(msg.attachment!.url)}>
                                <img src={msg.attachment.url} alt={msg.attachment.name} className="max-w-xs max-h-60 rounded-xl object-cover" />
                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white font-bold text-xs">
                                  <Eye className="w-4 h-4" /> View
                                </div>
                              </div>
                            ) : (
                              <div className={`flex items-center gap-3 p-3 rounded-xl border ${
                                isMe ? 'bg-white/10 border-white/20 text-white' : 'bg-gray-50 border-gray-200 text-gray-800'
                              }`}>
                                <FileText className="w-8 h-8 shrink-0 opacity-80" />
                                <div className="flex-1 min-w-0 text-left">
                                  <p className="text-xs font-bold truncate">{msg.attachment.name}</p>
                                  <p className="text-[10px] opacity-75">{msg.attachment.size || 'Document'}</p>
                                </div>
                                <button
                                  onClick={() => handleDownloadAttachment(msg.attachment!)}
                                  className={`p-2 rounded-lg transition-colors ${
                                    isMe ? 'hover:bg-white/20 text-white' : 'hover:bg-gray-200 text-gray-700'
                                  }`}
                                  title="Download File"
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Message Text */}
                        {msg.text && (
                          <p className="text-sm font-medium leading-relaxed whitespace-pre-wrap break-words">{msg.text}</p>
                        )}

                        {/* Bottom Status / Meta Line inside bubble */}
                        <div className="flex items-center justify-end gap-1.5 mt-1">
                          {msg.isStarred && <Star className={`w-3 h-3 ${isMe ? 'fill-white text-white' : 'fill-amber-400 text-amber-500'}`} />}
                          {msg.isEdited && <span className="text-[9px] opacity-75 italic">edited</span>}
                          <span
                            className={`text-[10px] font-semibold ${isMe ? 'text-white/80' : 'text-gray-400'}`}
                            title={fullDateTitle}
                          >
                            {msg.time}
                          </span>
                          {isMe && (
                            <span className="text-white/90">
                              {msg.status === 'read' ? (
                                <CheckCheck className="w-3.5 h-3.5 text-sky-200" />
                              ) : msg.status === 'delivered' ? (
                                <CheckCheck className="w-3.5 h-3.5 opacity-80" />
                              ) : (
                                <Check className="w-3.5 h-3.5 opacity-80" />
                              )}
                            </span>
                          )}
                        </div>

                      </div>

                    </div>

                    {/* Reactions Pill Display below bubble */}
                    {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                      <div className={`flex items-center gap-1 mt-1 ${isMe ? 'mr-2' : 'ml-2'}`}>
                        {Object.entries(msg.reactions).map(([emoji, users]) => (
                          <button
                            key={emoji}
                            onClick={() => handleAddReaction(msg.id, emoji)}
                            className="bg-white/90 border border-gray-200 shadow-sm rounded-full px-2 py-0.5 text-xs font-bold flex items-center gap-1 hover:scale-105 transition-transform"
                          >
                            <span>{emoji}</span>
                            <span className="text-[10px] text-gray-500">{users.length}</span>
                          </button>
                        ))}
                      </div>
                    )}

                  </div>
                  </Fragment>
                );
              })
            ) : (
              <div className="h-full flex items-center justify-center text-center">
                <div>
                  <div className="w-16 h-16 bg-white/50 rounded-full flex items-center justify-center mx-auto mb-3 shadow-inner">
                    <MessageSquare className="w-8 h-8 text-gray-300" />
                  </div>
                  <h4 className="text-gray-700 font-bold mb-1">No messages found</h4>
                  <p className="text-gray-400 text-sm">Send a message or drag & drop files to start</p>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Pending Attachments Bar */}
          {pendingAttachments.length > 0 && (
            <div className="px-4 py-2 bg-white/80 border-t border-white/60 flex items-center gap-2 overflow-x-auto">
              <span className="text-xs font-bold text-gray-500 shrink-0">Attachments:</span>
              {pendingAttachments.map((att, index) => (
                <div key={index} className="relative group bg-white border border-gray-200 rounded-xl px-3 py-1.5 flex items-center gap-2 shadow-sm shrink-0">
                  {att.type === 'image' ? (
                    <img src={att.url} alt={att.name} className="w-6 h-6 rounded object-cover" />
                  ) : (
                    <FileText className="w-4 h-4 text-primary" />
                  )}
                  <span className="text-xs font-medium text-gray-700 max-w-[120px] truncate">{att.name}</span>
                  <button 
                    onClick={() => setPendingAttachments(prev => prev.filter((_, i) => i !== index))}
                    className="text-gray-400 hover:text-rose-500 rounded-full p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Reply Banner Above Input */}
          {replyingTo && (
            <div className="px-5 py-2.5 bg-primary/10 border-t border-primary/20 flex items-center justify-between animate-in slide-in-from-bottom-2">
              <div className="flex items-center gap-2 min-w-0">
                <Reply className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0 text-xs">
                  <span className="font-bold text-primary">Replying to {replyingTo.sender === "me" ? "yourself" : activeContact.name}:</span>
                  <p className="text-gray-600 truncate font-medium">{replyingTo.text || (replyingTo.attachment ? `[Attachment]` : "")}</p>
                </div>
              </div>
              <button onClick={() => setReplyingTo(null)} className="text-gray-400 hover:text-gray-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Editing Banner */}
          {editingMsgId && (
            <div className="px-5 py-2.5 bg-amber-50 border-t border-amber-200 flex items-center justify-between animate-in slide-in-from-bottom-2">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <Edit3 className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-bold text-amber-800">Editing message</span>
              </div>
              <button onClick={() => { setEditingMsgId(null); setMessageText(""); }} className="text-gray-400 hover:text-gray-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* WhatsApp Chat Input Footer */}
          <div className="p-4 bg-white/40 border-t border-white/50 shrink-0 relative">

            {/* Emoji Selector Popover */}
            {emojiPickerOpen && (
              <div className="absolute bottom-20 left-4 bg-white rounded-2xl shadow-2xl border border-gray-100 p-3 z-30 w-64 animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100">
                  <span className="text-xs font-bold text-gray-500">Pick Emoji</span>
                  <button onClick={() => setEmojiPickerOpen(false)} className="text-gray-400 hover:text-gray-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-2 max-h-44 overflow-y-auto">
                  {COMMON_EMOJIS.map(emoji => (
                    <button
                      key={emoji}
                      onClick={() => {
                        setMessageText(prev => prev + emoji);
                        setEmojiPickerOpen(false);
                        requestAnimationFrame(() => messageInputRef.current?.focus());
                      }}
                      className="text-xl p-2 hover:bg-gray-100 rounded-xl transition-transform hover:scale-110"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSendMessage} className="flex items-center gap-2 bg-white/80 p-2 rounded-2xl shadow-sm border border-white">
              
              {/* Paperclip File Upload */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                multiple
                className="hidden"
              />
              <button 
                type="button" 
                onClick={() => fileInputRef.current?.click()}
                className="p-2 text-gray-500 hover:text-primary hover:bg-white rounded-xl transition-all shrink-0"
                title="Attach file (or drag & drop / paste)"
              >
                <Paperclip className="w-5 h-5" />
              </button>

              {/* Multiline Textarea Input (Shift+Enter for newline, Enter to send) */}
              <textarea 
                ref={messageInputRef}
                rows={1}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder={editingMsgId ? "Edit your message... (Shift+Enter for new line)" : "Type a message... (Shift+Enter for new line)"} 
                className="flex-1 bg-transparent border-none focus:outline-none text-sm px-2 text-gray-800 font-medium placeholder-gray-400 resize-none max-h-32 min-h-[40px] py-2 overflow-y-auto"
              />

              {/* Emoji Button */}
              <button 
                type="button" 
                onClick={() => setEmojiPickerOpen(!emojiPickerOpen)}
                className={`p-2 rounded-xl transition-all shrink-0 ${emojiPickerOpen ? 'text-primary bg-primary/10' : 'text-gray-500 hover:text-gray-700 hover:bg-white'}`}
                title="Add emoji"
              >
                <Smile className="w-5 h-5" />
              </button>

              {/* Submit Button */}
              <button 
                type="submit" 
                disabled={!messageText.trim() && pendingAttachments.length === 0}
                className="p-2.5 bg-primary hover:bg-primary/90 disabled:bg-gray-300 text-white rounded-xl transition-all shrink-0 shadow-md group"
                title={editingMsgId ? "Save edit" : "Send message"}
              >
                {editingMsgId ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                )}
              </button>
            </form>

          </div>

        </div>
      ) : (
        <div className="flex-1 glass-panel border border-white/60 rounded-3xl flex flex-col items-center justify-center text-center shadow-sm">
          <MessageSquare className="w-16 h-16 text-gray-300 mb-4" />
          <h2 className="text-xl font-bold text-gray-700 mb-2">Your Messages</h2>
          <p className="text-gray-500 text-sm max-w-sm">Select a conversation from the left to view messages and chat in real-time.</p>
        </div>
      )}

    </div>
  );
}
