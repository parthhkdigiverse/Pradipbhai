import { useState, useRef, useEffect, useMemo } from 'react';
import { useData } from '../context/DataContext';
import { User, Mail, Phone, MapPin, Building, Shield, Save, Clock, Camera, RefreshCw, AlertCircle, CheckCircle } from 'lucide-react';

export function ProfilePage() {
  const { workLogs, staff, currentUser: ctxCurrentUser, currentUserRole, updateStaff } = useData();
  const storedEmail = localStorage.getItem('userEmail') || '';
  const currentUser = useMemo(() => {
    return (
      staff.find(
        (s) =>
          (ctxCurrentUser?.id && s.id === ctxCurrentUser.id) ||
          (ctxCurrentUser?.email && s.email?.toLowerCase() === ctxCurrentUser.email.toLowerCase()) ||
          (storedEmail && s.email?.toLowerCase() === storedEmail.toLowerCase())
      ) || null
    );
  }, [staff, ctxCurrentUser?.id, ctxCurrentUser?.email, storedEmail]);

  const effectiveEmail = currentUser?.email || ctxCurrentUser?.email || storedEmail || '';
  const userKey = currentUser?.id || ctxCurrentUser?.id || effectiveEmail || 'user';

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [avatarUrl, setAvatarUrl] = useState<string>(() => {
    return (
      localStorage.getItem(`user_avatar_${userKey}`) ||
      (currentUser as any)?.avatarUrl ||
      (currentUser as any)?.avatar_url ||
      `https://i.pravatar.cc/150?u=${effectiveEmail || userKey}`
    );
  });

  const [formData, setFormData] = useState({
    name: currentUser?.name || ctxCurrentUser?.name || 'User',
    email: effectiveEmail,
    phone: currentUser?.phone || '',
    address: (currentUser as any)?.address || '',
    role: currentUser?.role || currentUserRole || 'Employee',
    department: (currentUser as any)?.department || ''
  });

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (isEditing) return;
    if (currentUser || ctxCurrentUser) {
      setFormData({
        name: currentUser?.name || ctxCurrentUser?.name || 'User',
        email: currentUser?.email || ctxCurrentUser?.email || storedEmail || '',
        phone: currentUser?.phone || '',
        address: (currentUser as any)?.address || '',
        role: currentUser?.role || ctxCurrentUser?.role || currentUserRole || 'Employee',
        department: (currentUser as any)?.department || ''
      });
      const resolvedAvatar =
        localStorage.getItem(`user_avatar_${userKey}`) ||
        (currentUser as any)?.avatarUrl ||
        (currentUser as any)?.avatar_url ||
        `https://i.pravatar.cc/150?u=${effectiveEmail || userKey}`;
      setAvatarUrl(resolvedAvatar);
    }
  }, [currentUser, ctxCurrentUser, currentUserRole, storedEmail, userKey, effectiveEmail, isEditing]);

  // Filter workLogs strictly to the currently logged-in user
  const myWorkLogs = useMemo(() => {
    const myId = (currentUser?.id || ctxCurrentUser?.id || '').trim();
    const myName = (currentUser?.name || ctxCurrentUser?.name || '').trim().toLowerCase();
    return (workLogs || []).filter((log: any) => {
      const logStaffId = log?.staffId ?? log?.staff_id;
      if (myId && logStaffId && String(logStaffId).trim() === myId) return true;
      const logName = (log?.userName || log?.staff_name || '').trim().toLowerCase();
      return Boolean(myName && logName && logName === myName);
    });
  }, [workLogs, currentUser?.id, currentUser?.name, ctxCurrentUser?.id, ctxCurrentUser?.name]);

  const totalTrackedSeconds = myWorkLogs.reduce((acc, log) => acc + (Number(log.duration) || 0), 0);
  const totalTrackedHours = (totalTrackedSeconds / 3600).toFixed(1);

  const compressImage = (file: File, maxWidth = 300, quality = 0.8): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } else {
            resolve(e.target?.result as string);
          }
        };
        img.onerror = () => reject(new Error("Failed to load image"));
        img.src = e.target?.result as string;
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const result = await compressImage(file, 300, 0.8);
        setAvatarUrl(result);
        try {
          localStorage.setItem(`user_avatar_${userKey}`, result);
        } catch (storageErr) {
          console.warn("localStorage avatar set failed:", storageErr);
        }
        if (currentUser && updateStaff) {
          await updateStaff(currentUser.id, { avatarUrl: result, avatar_url: result });
        }
        window.dispatchEvent(new Event('avatarChanged'));
      } catch (err) {
        console.error("Avatar upload failed:", err);
      }
    }
  };

  const handleResetAvatar = async () => {
    const defaultUrl = `https://i.pravatar.cc/150?u=${effectiveEmail || userKey}`;
    setAvatarUrl(defaultUrl);
    try {
      localStorage.removeItem(`user_avatar_${userKey}`);
    } catch {}
    if (currentUser && updateStaff) {
      try {
        await updateStaff(currentUser.id, { avatarUrl: defaultUrl, avatar_url: defaultUrl });
      } catch (err) {
        console.error("Failed to reset avatar on server:", err);
      }
    }
    window.dispatchEvent(new Event('avatarChanged'));
  };

  const handleSaveProfile = async () => {
    if (!formData.name.trim()) {
      setSaveError('Full name is required.');
      return;
    }
    if (!currentUser?.id) {
      setSaveError('Unable to locate your staff record. Please refresh and try again.');
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      await updateStaff(currentUser.id, {
        name: formData.name.trim(),
        email: formData.email.trim() || null,
        phone: formData.phone.trim() || null,
        department: formData.department.trim() || null,
        address: formData.address.trim() || null,
      });
      setIsEditing(false);
      setSaveSuccess('Profile updated successfully.');
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save profile changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setSaveError(null);
    setFormData({
      name: currentUser?.name || ctxCurrentUser?.name || 'User',
      email: currentUser?.email || ctxCurrentUser?.email || storedEmail || '',
      phone: currentUser?.phone || '',
      address: (currentUser as any)?.address || '',
      role: currentUser?.role || ctxCurrentUser?.role || currentUserRole || 'Employee',
      department: (currentUser as any)?.department || ''
    });
  };

  return (
    <div className="w-full relative pb-10">
      <input 
        type="file" 
        ref={fileInputRef} 
        accept="image/*" 
        className="hidden" 
        onChange={handleFileSelect} 
      />

      {/* Banner & Avatar Container */}
      <div className="relative mb-16">
        <div className="h-48 rounded-3xl bg-primary relative overflow-hidden shadow-lg">
          <div className="absolute inset-0 bg-white/10 backdrop-blur-sm"></div>
          
          {/* Desktop Title (inside banner) */}
          <div className="absolute bottom-6 left-44 hidden md:block z-10">
            <h1 className="text-3xl font-bold text-white drop-shadow-md">{formData.name}</h1>
            <p className="text-white/90 font-medium drop-shadow-md flex items-center gap-2 mt-1">
              <Shield className="w-4 h-4" /> {formData.role}
            </p>
          </div>
        </div>
        
        {/* Avatar Container with Sleek Floating Camera Badge */}
        <div className="absolute -bottom-12 left-8 group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
          <div className="w-32 h-32 rounded-full overflow-hidden border-4 border-white shadow-xl bg-white relative">
            <img src={avatarUrl} alt="Profile" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
            
            {/* Subtle Hover Overlay */}
            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
              <Camera className="w-7 h-7 text-white drop-shadow-md" />
            </div>
          </div>

          {/* Camera Action Badge */}
          <button 
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center shadow-lg border-2 border-white hover:bg-primary-dark hover:scale-110 transition-all z-20 cursor-pointer"
            title="Change Profile Picture"
          >
            <Camera className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Title (visible only on small screens below the banner) */}
      <div className="md:hidden px-8 mb-8 text-center">
        <h1 className="text-2xl font-bold text-gray-800">{formData.name}</h1>
        <p className="text-gray-500 font-medium flex items-center justify-center gap-2">
          <Shield className="w-4 h-4 text-primary" /> {formData.role}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-10">
        
        {/* Left Column: Personal Info */}
        <div className="lg:col-span-2 space-y-6">
          <div className="glass-panel p-6 rounded-2xl">
            <div className="flex items-center justify-between mb-6 border-b border-gray-100 pb-4">
              <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                <User className="w-5 h-5 text-primary" /> Personal Information
              </h2>
              <div className="flex items-center gap-2">
                {localStorage.getItem(`user_avatar_${userKey}`) && (
                  <button
                    type="button"
                    onClick={handleResetAvatar}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-gray-500 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer flex items-center gap-1 border border-gray-200"
                    title="Remove custom photo"
                  >
                    <RefreshCw className="w-3 h-3" /> Reset Photo
                  </button>
                )}
                {isEditing ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      disabled={isSaving}
                      className="px-4 py-1.5 rounded-full text-sm font-bold bg-gray-100 text-gray-600 hover:bg-gray-200 transition-all cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveProfile}
                      disabled={isSaving}
                      className="px-4 py-1.5 rounded-full text-sm font-bold bg-primary text-white shadow-md shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <Save className="w-4 h-4" />
                      {isSaving ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setSaveError(null); setIsEditing(true); }}
                    className="px-4 py-1.5 rounded-full text-sm font-bold transition-all bg-gray-100 text-gray-600 hover:bg-gray-200 cursor-pointer"
                  >
                    Edit Profile
                  </button>
                )}
              </div>
            </div>

            {saveError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}
            {saveSuccess && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{saveSuccess}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                  <User className="w-3 h-3" /> Full Name
                </label>
                {isEditing ? (
                  <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary/50 outline-none" />
                ) : (
                  <p className="text-gray-800 font-medium px-1 py-2">{formData.name}</p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                  <Mail className="w-3 h-3" /> Email Address
                </label>
                {isEditing ? (
                  <input type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary/50 outline-none" />
                ) : (
                  <p className="text-gray-800 font-medium px-1 py-2">{formData.email}</p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                  <Phone className="w-3 h-3" /> Phone Number
                </label>
                {isEditing ? (
                  <input type="text" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary/50 outline-none" />
                ) : (
                  <p className="text-gray-800 font-medium px-1 py-2">{formData.phone || '—'}</p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                  <Building className="w-3 h-3" /> Department
                </label>
                {isEditing ? (
                  <input type="text" value={formData.department} onChange={e => setFormData({...formData, department: e.target.value})} placeholder="e.g. Operations & Design" className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary/50 outline-none" />
                ) : (
                  <p className="text-gray-800 font-medium px-1 py-2">{formData.department || '—'}</p>
                )}
              </div>
              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Address
                </label>
                {isEditing ? (
                  <input type="text" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} placeholder="Enter studio or home address" className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary/50 outline-none" />
                ) : (
                  <p className="text-gray-800 font-medium px-1 py-2">{formData.address || '—'}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Stats & Meta */}
        <div className="space-y-6">
          <div className="glass-panel p-6 rounded-2xl bg-gradient-to-br from-primary/10 to-indigo-50 border-none">
            <h2 className="text-lg font-bold text-primary mb-4">Activity Overview</h2>
            
            <div className="space-y-4">
              <div className="bg-white/60 p-4 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-primary uppercase tracking-wider mb-1">Total Hours Logged</p>
                  <p className="text-2xl font-black text-gray-800">{totalTrackedHours}h</p>
                </div>
                <div className="w-12 h-12 bg-primary/10 text-primary rounded-full flex items-center justify-center">
                  <Clock className="w-6 h-6" />
                </div>
              </div>
              
              <div className="bg-white/60 p-4 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-1">Total Sessions</p>
                  <p className="text-2xl font-black text-gray-800">{myWorkLogs.length}</p>
                </div>
                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center">
                  <Shield className="w-6 h-6" />
                </div>
              </div>

              <div className="bg-white/60 p-4 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-purple-600 uppercase tracking-wider mb-1">Current Status</p>
                  <p className="text-lg font-bold text-gray-800">
                    {currentUser?.status || 'Active'} ({currentUser?.role || currentUserRole || 'Staff'})
                  </p>
                </div>
                <div className="w-12 h-12 bg-purple-100 text-purple-600 rounded-full flex items-center justify-center">
                  <User className="w-6 h-6" />
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
