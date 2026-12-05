import React, { useRef, useState, useEffect } from 'react';
import {
  BellRing,
  CheckCircle2,
  MapPin,
  Phone,
  Mail,
  UserCheck,
  Loader2,
  X,
  Camera,
} from 'lucide-react';
import { StudentGender, StudentLevel, StudentProfile } from '../types';
import {
  WORDSPRING_DEPARTMENTS,
  formatStudentEmailName,
  getLevelDisplayLabel,
  getZoneDisplayLabel,
} from '../utils/marketplace';
import { readImageFileAsDataUrl } from '../utils/imageUpload';
import { SCHOOL_LOGO_SRC } from '../utils/introTypewriter';

interface CompleteRegistrationModalProps {
  isOpen: boolean;
  email: string;
  initialProfile: StudentProfile;
  onComplete: (updated: StudentProfile) => Promise<void> | void;
  onSwitchEmail: () => void;
  onClose?: () => void;
}

const LEVELS: StudentLevel[] = ['ND1', 'ND2', 'HND1', 'HND2'];

export const CompleteRegistrationModal: React.FC<CompleteRegistrationModalProps> = ({
  isOpen,
  email,
  initialProfile,
  onComplete,
  onSwitchEmail,
  onClose,
}) => {
  const [name, setName] = useState(initialProfile.name || formatStudentEmailName(email));
  const [gender, setGender] = useState<StudentGender | ''>(initialProfile.gender || '');
  const [level, setLevel] = useState<StudentLevel | ''>(initialProfile.level || '');
  const [matricNumber, setMatricNumber] = useState(initialProfile.matricNumber || '');
  const [department, setDepartment] = useState(initialProfile.department || 'Business & Trades');
  const [hostelZone, setHostelZone] = useState(initialProfile.hostelZone || 'School Hostel');
  const [roomNumber, setRoomNumber] = useState(initialProfile.roomNumber || '');
  const [phone, setPhone] = useState(initialProfile.phone || '');
  const [avatarUrl, setAvatarUrl] = useState(initialProfile.avatarUrl);
  const [hasCustomAvatar, setHasCustomAvatar] = useState(Boolean(initialProfile.hasCustomAvatar));
  const [isReadingAvatar, setIsReadingAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const isSameEmail =
        initialProfile.email?.toLowerCase() === email.toLowerCase() &&
        initialProfile.registrationCompleted;
      setName(isSameEmail ? initialProfile.name : formatStudentEmailName(email));
      setGender(isSameEmail ? initialProfile.gender : '');
      setLevel(isSameEmail ? initialProfile.level : '');
      setMatricNumber(isSameEmail ? initialProfile.matricNumber : '');
      setDepartment(initialProfile.department || 'Business & Trades');
      setHostelZone(initialProfile.hostelZone || 'School Hostel');
      setRoomNumber(isSameEmail ? initialProfile.roomNumber : '');
      setPhone(isSameEmail ? initialProfile.phone : '');
      setAvatarUrl(initialProfile.avatarUrl);
      setHasCustomAvatar(Boolean(initialProfile.hasCustomAvatar));
      setError(null);
    }
  }, [isOpen, email, initialProfile]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your full member name.');
      return;
    }
    if (!gender) {
      setError('Please select your gender (Male or Female).');
      return;
    }
    if (!level) {
      setError('Please select your Wordspring member group.');
      return;
    }
    if (!matricNumber.trim() || matricNumber.trim().length < 5) {
      setError('Please enter your valid Wordspring Member ID / Fellowship Code.');
      return;
    }
    if (!roomNumber.trim()) {
      setError('Please enter your Church Pickup or Home Address.');
      return;
    }
    if (!phone.trim() || phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 11-digit phone number.');
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await onComplete({
        ...initialProfile,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        gender,
        level,
        matricNumber: matricNumber.trim().toUpperCase(),
        department,
        hostelZone,
        roomNumber: roomNumber.trim(),
        phone: phone.trim(),
        avatarUrl,
        hasCustomAvatar,
        registrationCompleted: true,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setIsReadingAvatar(true);
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 480);
      setAvatarUrl(dataUrl);
      setHasCustomAvatar(true);
    } catch (err: any) {
      setError(err?.message || 'Could not load profile photo from your phone.');
    } finally {
      setIsReadingAvatar(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Complete Your Member Registration"
    >
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 dark:border-[#1E2E7A] max-h-[94vh] flex flex-col">
        {/* Top Header */}
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b-2 border-[#4CC417] text-white px-5 py-4 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0B1340] border border-[#4CC417]/60 flex items-center justify-center flex-shrink-0 overflow-hidden">
              <img
                src={SCHOOL_LOGO_SRC}
                alt="Wordspring Church Logo"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-heading font-extrabold text-base sm:text-lg text-white truncate">
                Complete Your Registration
              </h2>
              <p className="text-xs text-white/80 truncate">
                Registered with Gmail — add your Wordspring member details to finish
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={onSwitchEmail}
              className="text-[11px] font-bold bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-lg text-white transition cursor-pointer"
            >
              Switch Gmail
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-full hover:bg-white/20 text-white transition cursor-pointer"
                aria-label="Finish registration later"
                title="Finish later"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Popup Notification Alert Banner */}
        <div className="bg-[#EEF2FB] dark:bg-[#14205C] border-b border-[#C6D2EC] dark:border-[#24368A] px-5 py-3 flex items-start gap-2.5 flex-shrink-0">
          <BellRing className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0 mt-0.5 animate-bounce" />
          <div className="text-xs text-[#0B1340] dark:text-slate-100 leading-snug">
            <strong className="font-extrabold text-[#2A7D0E] dark:text-[#6BE33A]">Action Required:</strong> Gmail{' '}
            <span className="font-bold underline">{email}</span> selected! Complete your Wordspring member
            details below — <strong>Gender (Male/Female)</strong>,{' '}
            <strong>Member Group</strong>, and{' '}
            <strong>Member ID / Code</strong> — to activate your account.
          </div>
        </div>

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4 flex-1">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Selected Gmail */}
          <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#080E30] border border-[#C6D2EC] dark:border-[#1E2E7A] flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#0B1340] dark:text-white truncate">
              <Mail className="w-3.5 h-3.5 flex-shrink-0 text-[#0B1340] dark:text-[#6BE33A]" />
              <span className="truncate">{email}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2A7D0E] dark:text-[#6BE33A] bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 px-2 py-0.5 rounded-full flex-shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Gmail Chosen
            </span>
          </div>

          {/* Profile Photo Upload from Phone */}
          <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-[#EEF2FB]/70 dark:bg-[#080E30] border border-[#C6D2EC] dark:border-[#1E2E7A]">
            <img
              src={avatarUrl}
              alt="Profile preview"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border-2 border-white dark:border-[#24368A] shadow-xs flex-shrink-0 bg-white dark:bg-[#14205C]"
            />
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-[#0B1340] dark:text-slate-100">
                Profile Photo (Optional)
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Pick a photo from your phone gallery or camera
              </span>
            </div>
            <input
              ref={avatarFileRef}
              type="file"
              accept="image/*"
              aria-label="Choose registration profile photo from phone"
              onChange={handleAvatarUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={isReadingAvatar}
              onClick={() => avatarFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#14205C] hover:bg-[#ECFBE5] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] font-bold text-xs shadow-2xs transition cursor-pointer flex-shrink-0 disabled:opacity-60"
            >
              {isReadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              <span>{hasCustomAvatar ? 'Change Photo' : 'Add Photo'}</span>
            </button>
          </div>

          {/* Full Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Full Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Chinedu Okafor"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
            />
          </div>

          {/* Gender & Level */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                Gender *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['Male', 'Female'] as StudentGender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGender(g)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border-2 transition cursor-pointer ${
                      gender === g
                        ? 'border-[#4CC417] bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]'
                        : 'border-slate-200 dark:border-[#24368A] bg-slate-50 dark:bg-[#14205C] text-slate-700 dark:text-slate-200 hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/60'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                Member Group *
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLevel(lvl)}
                    className={`py-2 px-1.5 rounded-xl text-[11px] font-extrabold border-2 transition cursor-pointer ${
                      level === lvl
                        ? 'border-[#0B1340] dark:border-[#4CC417] bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340]'
                        : 'border-slate-200 dark:border-[#24368A] bg-slate-50 dark:bg-[#14205C] text-slate-700 dark:text-slate-200 hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/60'
                    }`}
                  >
                    {getLevelDisplayLabel(lvl)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Member ID & Ministry */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Member ID / Code *
              </label>
              <input
                type="text"
                value={matricNumber}
                onChange={(e) => setMatricNumber(e.target.value)}
                placeholder="e.g. WS/MEM/25/0142"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-mono uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Ministry / Fellowship *
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              >
                {WORDSPRING_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Wordspring Zone, Address & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Wordspring Zone
              </label>
              <select
                value={hostelZone}
                onChange={(e) => setHostelZone(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              >
                <option value="School Hostel">{getZoneDisplayLabel('School Hostel')}</option>
                <option value="Main Gate">{getZoneDisplayLabel('Main Gate')}</option>
                <option value="Off-Campus Lodges">{getZoneDisplayLabel('Off-Campus Lodges')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Phone Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] absolute left-3 top-3" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="08123456789"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Church Pickup / Home Address *
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] absolute left-3 top-3" />
              <input
                type="text"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="e.g. Wordspring Welcome Desk or Grace Estate Zone 2"
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-3 rounded-xl border border-slate-300 dark:border-[#24368A] hover:bg-slate-50 dark:hover:bg-[#14205C] text-[#0B1340] dark:text-slate-200 font-bold text-xs sm:text-sm transition cursor-pointer flex-shrink-0"
              >
                Finish Later
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-3 px-5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] font-extrabold text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Completing Registration...</span>
                </>
              ) : (
                <>
                  <UserCheck className="w-4 h-4" />
                  <span>Complete Registration</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
