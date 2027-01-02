'use client';

/**
 * Add one board, step by step: where it is (map pin), what it is (format,
 * size, photos) and the asking price. Used by owners, and by admins adding a
 * board for an owner.
 */

import OwnerApprovalNotice from '@/components/owner/OwnerApprovalNotice';
import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { RoleGuard } from '@/components/layout/RoleGuard';
import { useDashboardRole } from '@/components/layout/DashboardLayout';
import { authedFetch } from '@/lib/api';
import { MVP_MODE } from '@/lib/mvp';
import { createNotification } from '@/lib/notifications';
import LocationPinPickerLoader from './LocationPinPickerLoader';
import LocationSearch from './LocationSearch';
import ListingPreview, { BoardScale } from './ListingPreview';
import SavedContacts from '@/components/admin/SavedContacts';
import { ownerContactKey } from '@/lib/owner-contacts';
import PriceChoiceField from '@/components/owner/PriceChoice';
import { loadMyPriceChoice, loadPriceChoices, saveMyPriceChoice, saveOwnerPriceChoice, type PriceChoice } from '@/lib/price-choice';
import OwnerPicker, { type OwnerAccount, type OwnerChoice } from '@/components/admin/OwnerPicker';

// ── Types ─────────────────────────────────────────────────────────────────────

type Step = 1 | 2 | 3;

type PhotoItem = {
  file: File;
  preview: string;
  uploading: boolean;
  url: string | null;
  error: string | null;
};

// ── Constants ─────────────────────────────────────────────────────────────────

const NIGERIAN_CITIES = [
  'Lagos', 'Abuja', 'Port Harcourt', 'Kano', 'Ibadan', 'Benin City', 'Enugu',
  'Aba', 'Warri', 'Onitsha', 'Kaduna', 'Jos', 'Ilorin', 'Calabar', 'Akure',
  'Uyo', 'Osogbo', 'Owerri', 'Maiduguri', 'Zaria', 'Abeokuta', 'Asaba',
  'Umuahia', 'Bauchi', 'Sokoto', 'Yola', 'Makurdi', 'Lokoja', 'Lafia', 'Gusau',
];

const NIGERIA_STATES = [
  'Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno',
  'Cross River','Delta','Ebonyi','Edo','Ekiti','Enugu','FCT','Gombe',
  'Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi','Kogi','Kwara','Lagos',
  'Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto',
  'Taraba','Yobe','Zamfara',
];

// Picking a city fills in its state (still editable).
const CITY_STATE: Record<string, string> = {
  Lagos: 'Lagos', Abuja: 'FCT', 'Port Harcourt': 'Rivers', Kano: 'Kano', Ibadan: 'Oyo', 'Benin City': 'Edo', Enugu: 'Enugu',
  Aba: 'Abia', Warri: 'Delta', Onitsha: 'Anambra', Kaduna: 'Kaduna', Jos: 'Plateau', Ilorin: 'Kwara', Calabar: 'Cross River', Akure: 'Ondo',
  Uyo: 'Akwa Ibom', Osogbo: 'Osun', Owerri: 'Imo', Maiduguri: 'Borno', Zaria: 'Kaduna', Abeokuta: 'Ogun', Asaba: 'Delta',
  Umuahia: 'Abia', Bauchi: 'Bauchi', Sokoto: 'Sokoto', Yola: 'Adamawa', Makurdi: 'Benue', Lokoja: 'Kogi', Lafia: 'Nasarawa', Gusau: 'Zamfara',
};

const FORMAT_OPTIONS = [
  {
    value: 'billboard',
    label: 'Billboard',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="4" y="6" width="32" height="20" rx="2" fill="currentColor" opacity="0.2"/>
        <rect x="4" y="6" width="32" height="20" rx="2" stroke="currentColor" strokeWidth="2"/>
        <line x1="12" y1="26" x2="12" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="28" y1="26" x2="28" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="8" y1="36" x2="32" y2="36" stroke="currentColor" strokeWidth="2"/>
      </svg>
    ),
    desc: 'Classic roadside billboard',
  },
  {
    value: 'unipole',
    label: 'Unipole',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="8" y="4" width="24" height="14" rx="2" fill="currentColor" opacity="0.2"/>
        <rect x="8" y="4" width="24" height="14" rx="2" stroke="currentColor" strokeWidth="2"/>
        <line x1="20" y1="18" x2="20" y2="38" stroke="currentColor" strokeWidth="3"/>
        <ellipse cx="20" cy="38" rx="8" ry="2" fill="currentColor" opacity="0.3"/>
      </svg>
    ),
    desc: 'Single pole, high visibility',
  },
  {
    value: 'gantry',
    label: 'Gantry',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="8" y="14" width="24" height="12" rx="1" fill="currentColor" opacity="0.2"/>
        <rect x="8" y="14" width="24" height="12" rx="1" stroke="currentColor" strokeWidth="2"/>
        <line x1="8" y1="14" x2="8" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="32" y1="14" x2="32" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="4" y1="36" x2="12" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="28" y1="36" x2="36" y2="36" stroke="currentColor" strokeWidth="2"/>
      </svg>
    ),
    desc: 'Spans across roadway',
  },
  {
    value: 'bridge_panel',
    label: 'Bridge Panel',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <path d="M4 20 Q20 8 36 20" stroke="currentColor" strokeWidth="2" fill="none"/>
        <rect x="12" y="20" width="16" height="10" rx="1" fill="currentColor" opacity="0.2"/>
        <rect x="12" y="20" width="16" height="10" rx="1" stroke="currentColor" strokeWidth="2"/>
        <line x1="4" y1="36" x2="36" y2="36" stroke="currentColor" strokeWidth="2"/>
      </svg>
    ),
    desc: 'Mounted on bridge / flyover',
  },
  {
    value: 'wall_drape',
    label: 'Wall Drape',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="6" y="4" width="8" height="36" rx="1" fill="currentColor" opacity="0.15"/>
        <rect x="6" y="4" width="8" height="36" rx="1" stroke="currentColor" strokeWidth="2"/>
        <rect x="14" y="8" width="20" height="26" rx="1" fill="currentColor" opacity="0.2"/>
        <rect x="14" y="8" width="20" height="26" rx="1" stroke="currentColor" strokeWidth="2"/>
      </svg>
    ),
    desc: 'Building facade drape',
  },
  {
    value: 'digital',
    label: 'LED / Digital',
    icon: (
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="4" y="6" width="32" height="20" rx="2" fill="currentColor" opacity="0.2"/>
        <rect x="4" y="6" width="32" height="20" rx="2" stroke="currentColor" strokeWidth="2"/>
        <circle cx="11" cy="12" r="1.5" fill="currentColor"/><circle cx="17" cy="12" r="1.5" fill="currentColor"/>
        <circle cx="23" cy="12" r="1.5" fill="currentColor"/><circle cx="29" cy="12" r="1.5" fill="currentColor"/>
        <circle cx="11" cy="19" r="1.5" fill="currentColor"/><circle cx="17" cy="19" r="1.5" fill="currentColor"/>
        <circle cx="23" cy="19" r="1.5" fill="currentColor"/><circle cx="29" cy="19" r="1.5" fill="currentColor"/>
        <line x1="20" y1="26" x2="20" y2="36" stroke="currentColor" strokeWidth="2"/>
        <line x1="13" y1="36" x2="27" y2="36" stroke="currentColor" strokeWidth="2"/>
      </svg>
    ),
    desc: 'LED / digital screen with rotating ads',
  },
];

const RATE_BENCHMARKS: Record<string, { label: string; min: number; max: number }[]> = {
  Lagos: [
    { label: 'VI / Ikoyi / Lekki', min: 2_000_000, max: 8_000_000 },
    { label: 'Lagos Island / Marina', min: 1_500_000, max: 5_000_000 },
    { label: 'Mainland (Ikeja / Surulere)', min: 800_000, max: 2_500_000 },
    { label: 'Outskirts / Satellite towns', min: 350_000, max: 900_000 },
  ],
  Abuja: [
    { label: 'Central Business District', min: 1_500_000, max: 4_000_000 },
    { label: 'Maitama / Asokoro / Garki', min: 1_000_000, max: 3_000_000 },
    { label: 'Wuse / Gwarinpa', min: 600_000, max: 1_800_000 },
  ],
  'Port Harcourt': [
    { label: 'GRA / Trans Amadi', min: 700_000, max: 2_000_000 },
    { label: 'Old GRA / Rumuola', min: 400_000, max: 1_200_000 },
  ],
  Kano: [
    { label: 'City Centre / Sabon Gari', min: 400_000, max: 1_200_000 },
    { label: 'Kano State Highway', min: 200_000, max: 700_000 },
  ],
};

const DEFAULT_BENCHMARK = [
  { label: 'Prime / Highway location', min: 300_000, max: 1_000_000 },
  { label: 'Secondary road', min: 150_000, max: 500_000 },
  { label: 'Residential area', min: 80_000, max: 250_000 },
];

function formatNaira(n: number) {
  if (n >= 1_000_000) return '₦' + (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return '₦' + (n / 1_000).toFixed(0) + 'K';
  return '₦' + n.toLocaleString('en-NG');
}

/** The owner's own price in full (formatNaira rounds ₦1,250,000 to ₦1.3M). */
const fullNaira = (n: number) => '₦' + Math.round(n).toLocaleString('en-NG');

// ── Sub-components ─────────────────────────────────────────────────────────────

function StepIndicator({ step }: { step: Step }) {
  const steps = [
    { n: 1, label: 'Location' },
    { n: 2, label: 'Board details' },
    { n: 3, label: 'Pricing' },
  ];
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0, marginBottom: '2.5rem' }}>
      {steps.map((s, i) => (
        <div key={s.n} style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 36, height: 36, borderRadius: '50%',
              background: step === s.n ? '#1B4F8A' : step > s.n ? '#10B981' : '#E2E8F0',
              color: step >= s.n ? '#fff' : '#94A3B8',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: step > s.n ? '1rem' : '0.875rem', fontWeight: 700,
              transition: 'all 0.2s',
              boxShadow: step === s.n ? '0 0 0 4px rgba(27,79,138,0.15)' : 'none',
            }}>
              {step > s.n ? '✓' : s.n}
            </div>
            <span style={{ fontSize: '0.6875rem', fontWeight: step === s.n ? 700 : 500, color: step === s.n ? '#1B4F8A' : step > s.n ? '#10B981' : '#94A3B8', whiteSpace: 'nowrap' }}>
              {s.label}
            </span>
          </div>
          {i < steps.length - 1 && (
            <div style={{ width: 80, height: 2, background: step > s.n ? '#10B981' : '#E2E8F0', margin: '0 8px', marginBottom: 24, transition: 'background 0.3s' }} />
          )}
        </div>
      ))}
    </div>
  );
}

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: 600, color: '#374151', marginBottom: 6 }}>
      {children}
      {required && <span style={{ color: '#EF4444', marginLeft: 2 }}>*</span>}
    </label>
  );
}

function Input({ value, onChange, type = 'text', placeholder, required, prefix }: {
  value: string; onChange: (v: string) => void; type?: string;
  placeholder?: string; required?: boolean; prefix?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', border: `1px solid ${focused ? '#1B4F8A' : '#E2E8F0'}`, borderRadius: 8, background: '#fff', transition: 'border-color 0.15s', overflow: 'hidden' }}>
      {prefix && (
        <span style={{ padding: '0 10px 0 12px', fontSize: '0.875rem', fontWeight: 600, color: '#64748B', borderRight: '1px solid #E2E8F0', background: '#F8FAFC', alignSelf: 'stretch', display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
          {prefix}
        </span>
      )}
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ flex: 1, padding: '10px 12px', border: 'none', outline: 'none', fontSize: '0.9375rem', fontFamily: 'inherit', color: '#0F172A', background: 'transparent', minWidth: 0 }}
      />
    </div>
  );
}

function Select({ value, onChange, options, placeholder }: {
  value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ position: 'relative', border: `1px solid ${focused ? '#1B4F8A' : '#E2E8F0'}`, borderRadius: 8, background: '#fff', transition: 'border-color 0.15s', overflow: 'hidden' }}>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ width: '100%', padding: '10px 36px 10px 12px', border: 'none', outline: 'none', fontSize: '0.9375rem', fontFamily: 'inherit', color: value ? '#0F172A' : '#94A3B8', background: 'transparent', appearance: 'none', cursor: 'pointer' }}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <svg style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="6 9 12 15 18 9"/>
      </svg>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

function PostBoardContent() {
  const router = useRouter();
  // Admins use this same form to add a board for an owner, or as unclaimed.
  const adminMode = useDashboardRole() === 'admin';
  const [owners, setOwners] = useState<OwnerAccount[]>([]);
  const [knownOwners, setKnownOwners] = useState<{ name: string; owner_key: string }[]>([]);
  const knownOwnerNames = useMemo(() => knownOwners.map(o => o.name), [knownOwners]);
  const [adminOwner, setAdminOwner] = useState<OwnerChoice>({ ownerId: null, ownerName: '' });
  const [adminSource, setAdminSource] = useState('');
  const [adminVerification, setAdminVerification] = useState<'pending' | 'verified'>('pending');
  const [area, setArea] = useState('');
  const [step, setStep] = useState<Step>(1);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<string | null>(null); // board id after success

  // Step 1: Location
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locating, setLocating] = useState(false);

  // Step 2: Board details
  const [format, setFormat] = useState('billboard');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [faceCount, setFaceCount] = useState(1);
  const [illuminated, setIlluminated] = useState(false);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 3: Pricing
  const [boardName, setBoardName] = useState('');
  const [askingRate, setAskingRate] = useState('');
  const [availableFrom, setAvailableFrom] = useState(new Date().toISOString().slice(0, 10));
  // Admin only (migration 049): the brand on the board now and when their campaign ends.
  const [currentBrand, setCurrentBrand] = useState('');
  const [brandEndsOn, setBrandEndsOn] = useState('');
  const autoAvailable = useRef<string | null>(null);
  function changeBrandEndsOn(v: string) {
    setBrandEndsOn(v);
    // Move "Available from" to the day after the campaign ends, unless it was set by hand.
    const today = new Date().toISOString().slice(0, 10);
    if (availableFrom === today || availableFrom === autoAvailable.current || !availableFrom) {
      const next = v ? new Date(Date.parse(v) + 86400000).toISOString().slice(0, 10) : today;
      autoAvailable.current = v ? next : null;
      setAvailableFrom(next);
    }
  }
  const [notes, setNotes] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  const [error, setError] = useState('');

  // "Do you want buyers to see your price?" One answer covers all the owner's
  // boards (071). null while loading or if the setting isn't available: then
  // nothing is asked and prices stay hidden.
  const [myChoice, setMyChoice] = useState<{ show: PriceChoice; canChange: boolean } | null>(null);
  const [ownerChoices, setOwnerChoices] = useState<Record<string, boolean> | null>(null);
  const [priceAnswer, setPriceAnswer] = useState<PriceChoice | undefined>(undefined); // undefined = not touched
  const [priceWarning, setPriceWarning] = useState('');
  const typedOwner = adminOwner.ownerName.trim().toLowerCase();
  const adminOwnerKey = adminOwner.ownerId ?? knownOwners.find(o => o.name.trim().toLowerCase() === typedOwner)?.owner_key ?? null;
  const savedChoice: PriceChoice = adminMode ? (adminOwnerKey ? ownerChoices?.[adminOwnerKey] ?? null : null) : myChoice?.show ?? null;
  const showPrices: PriceChoice = priceAnswer === undefined ? savedChoice : priceAnswer;
  const askPrice = adminMode ? !!ownerChoices && !!(adminOwner.ownerId || typedOwner) : !!myChoice?.canChange;

  // Pre-fill the sales contact from the owner's registered profile — still
  // editable per board in case a specific listing needs a different contact.
  useEffect(() => {
    if (adminMode) {
      supabase.rpc('admin_media_owners').then(({ data, error }) => { if (!error) setKnownOwners((data ?? []) as { name: string; owner_key: string }[]); });
      loadPriceChoices().then(setOwnerChoices);
      supabase.from('profiles').select('id, full_name, company_name, email').eq('role', 'owner').order('company_name')
        .then(({ data }) => setOwners(((data as { id: string; full_name: string | null; company_name: string | null; email: string | null }[]) || [])
          .map(o => ({ id: o.id, label: o.company_name || o.full_name || o.email || o.id, email: o.email }))));
      return;
    }
    loadMyPriceChoice().then(setMyChoice);
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data } = await supabase.from('profiles').select('sales_contact_name, phone, full_name').eq('id', user.id).single();
      if (data) {
        setContactName(prev => prev || data.sales_contact_name || data.full_name || '');
        setContactPhone(prev => prev || data.phone || '');
      }
    });
  }, [adminMode]);

  // ── GPS location ────────────────────────────────────────────────────────────

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLatitude(String(pos.coords.latitude.toFixed(6)));
        setLongitude(String(pos.coords.longitude.toFixed(6)));
        setLocating(false);
      },
      () => {
        setError('Could not get your location. Please enter coordinates manually or skip.');
        setLocating(false);
      },
    );
  }

  // ── Photo upload ────────────────────────────────────────────────────────────

  const handlePhotoSelect = useCallback(async (files: FileList | null) => {
    if (!files) return;
    const newPhotos: PhotoItem[] = [];
    for (let i = 0; i < Math.min(files.length, 5 - photos.length); i++) {
      const file = files[i];
      if (!file.type.startsWith('image/')) continue;
      const preview = URL.createObjectURL(file);
      newPhotos.push({ file, preview, uploading: true, url: null, error: null });
    }
    setPhotos(prev => [...prev, ...newPhotos]);

    // Upload each to Supabase Storage
    for (let i = 0; i < newPhotos.length; i++) {
      const item = newPhotos[i];
      const ext = item.file.name.split('.').pop() || 'jpg';
      const path = `boards/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { data, error: uploadError } = await supabase.storage
        .from('board-photos')
        .upload(path, item.file, { cacheControl: '3600', upsert: false });

      const url = data
        ? supabase.storage.from('board-photos').getPublicUrl(data.path).data.publicUrl
        : null;

      setPhotos(prev =>
        prev.map(p =>
          p.preview === item.preview
            ? { ...p, uploading: false, url, error: uploadError ? uploadError.message : null }
            : p
        )
      );
    }
  }, [photos.length]);

  function removePhoto(preview: string) {
    setPhotos(prev => {
      const removed = prev.find(p => p.preview === preview);
      if (removed) URL.revokeObjectURL(removed.preview);
      return prev.filter(p => p.preview !== preview);
    });
  }

  // ── Drag & drop ──────────────────────────────────────────────────────────────

  const [dragging, setDragging] = useState(false);

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    setDragging(true);
  }

  function handleDragLeave() {
    setDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    handlePhotoSelect(e.dataTransfer.files);
  }

  // ── Navigation ───────────────────────────────────────────────────────────────

  function nextStep() {
    setError('');
    if (step === 1) {
      if (adminMode && !adminSource.trim()) { setError('Add a source — where this board came from'); return; }
      if (!city) { setError('Please select a city'); return; }
      if (!address) { setError('Please enter a street address'); return; }
      setStep(2);
    } else if (step === 2) {
      if (!format) { setError('Please select a board format'); return; }
      if (!width || !height) { setError('Please enter the board dimensions'); return; }
      setStep(3);
    }
  }

  function prevStep() {
    setError('');
    setStep(prev => Math.max(1, prev - 1) as Step);
  }

  // ── Auto-name board from city + format ───────────────────────────────────────

  function autoName() {
    if (boardName) return;
    const fmt = FORMAT_OPTIONS.find(f => f.value === format)?.label || 'Board';
    if (city) setBoardName(`${city} ${fmt}`);
  }

  // ── Submit ───────────────────────────────────────────────────────────────────

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!boardName) { setError('Please give your board a name'); return; }
    // Admins may leave the rate blank: the board shows "Request quote".
    if (adminMode ? (askingRate && (isNaN(Number(askingRate)) || Number(askingRate) <= 0)) : (!askingRate || isNaN(Number(askingRate)))) {
      setError('Please enter a valid monthly rate'); return;
    }
    if (!adminMode && askPrice && showPrices === null) { setError('Choose whether buyers can see your price'); return; }
    if (photos.some(p => p.uploading)) { setError('Wait for the photos to finish uploading'); return; }

    setSubmitting(true);
    setPriceWarning('');

    // Save the answer before the board goes live, so a "no" never shows a price first.
    const answerChanged = askPrice && showPrices !== savedChoice;
    if (answerChanged && (!adminMode || adminOwnerKey)) {
      const err = adminMode ? await saveOwnerPriceChoice(adminOwnerKey!, showPrices) : await saveMyPriceChoice(showPrices === true);
      if (err) { setSubmitting(false); setError(`Your price answer was not saved, so the board was not added: ${err}`); return; }
      if (adminMode) setOwnerChoices(await loadPriceChoices());
      else setMyChoice(c => c && { ...c, show: showPrices });
    }

    if (adminMode) {
      const res = await authedFetch('/api/import-boards', {
        method: 'POST',
        body: JSON.stringify({
          admin: { ownerId: adminOwner.ownerId, ownerName: adminOwner.ownerId ? null : adminOwner.ownerName.trim() || null, source: adminSource.trim(), verification: adminVerification },
          rows: [{
            name: boardName.trim(), address: address.trim(), area: area.trim(), city, state: state || '',
            format, width: width ? parseFloat(width) : null, height: height ? parseFloat(height) : null,
            illuminated, asking_rate: askingRate ? parseFloat(askingRate) : null,
            latitude: latitude ? parseFloat(latitude) : null, longitude: longitude ? parseFloat(longitude) : null,
            notes: notes.trim(), face_count: faceCount, available_from: availableFrom || null,
            contact_name: contactName.trim() || null, contact_phone: contactPhone.trim() || null,
            current_brand: currentBrand.trim() || null, brand_ends_on: brandEndsOn || null,
            photo_urls: photos.filter(p => p.url).map(p => p.url as string),
          }],
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.inserted) { setSubmitting(false); setError(result.error || 'Could not save the board'); return; }
      // A brand-new owner has a record only once their first board is saved.
      if (answerChanged && !adminOwnerKey) {
        const { data: key } = result.ids?.[0] ? await supabase.rpc('board_owner_key', { p_board_id: result.ids[0] }) : { data: null };
        const err = key ? await saveOwnerPriceChoice(key as string, showPrices) : 'owner record not found';
        if (err) setPriceWarning(`The price answer was not saved (${err}). Prices stay hidden; set it on the Media owners page.`);
        const [{ data: fresh }, choices] = await Promise.all([supabase.rpc('admin_media_owners'), loadPriceChoices()]);
        if (fresh) setKnownOwners(fresh as { name: string; owner_key: string }[]);
        setOwnerChoices(choices);
      }
      setPriceAnswer(undefined);
      setSubmitting(false);
      setDone(result.ids?.[0] ?? 'added');
      return;
    }

    const { data: { session: pbSession } } = await supabase.auth.getSession();
    const uploadedPhotos = photos.filter(p => p.url).map(p => p.url as string);

    const payload = {
      name: boardName.trim(),
      format,
      address: address.trim(),
      city,
      state: state || null,
      area: area.trim() || null,
      width: width ? parseFloat(width) : null,
      height: height ? parseFloat(height) : null,
      face_count: faceCount,
      illuminated,
      asking_rate: parseFloat(askingRate),
      latitude: latitude ? parseFloat(latitude) : null,
      longitude: longitude ? parseFloat(longitude) : null,
      status: 'available',
      available_from: availableFrom || null,
      notes: notes.trim() || null,
      contact_name: contactName.trim() || null,
      contact_phone: contactPhone.trim() || null,
      photo_urls: uploadedPhotos.length > 0 ? uploadedPhotos : null,
      // A marketer or team admin lists boards for their owner company (035).
      owner_id: pbSession?.user?.id
        ? (((await supabase.rpc('owner_company_of', { p_uid: pbSession.user.id })).data as string | null) ?? pbSession.user.id)
        : null,
    };

    const { data, error: insertError } = await supabase
      .from('boards')
      .insert(payload)
      .select('id')
      .single();

    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    // Notify the owner that their board is live
    await createNotification({
      recipientRole: 'owner',
      type: 'new_booking',
      title: `Your board "${boardName.trim()}" is now live`,
      body: `Agencies in ${city} can now discover and make offers on your listing.`,
      link: '/dashboard/owner',
    });

    // Notify agencies that new inventory is available in this city
    await createNotification({
      recipientRole: 'agency',
      type: 'new_booking',
      title: `New board listed in ${city}`,
      body: `${boardName.trim()} — ${FORMAT_OPTIONS.find(f => f.value === format)?.label}${showPrices === true ? ` · ${fullNaira(parseFloat(askingRate))}/month` : ''}`,
      link: MVP_MODE ? `/boards/${data.id}` : '/dashboard/agency/marketplace',
    });

    setDone(data.id);
  }

  // ── Benchmarks for selected city ─────────────────────────────────────────────

  const benchmarks = RATE_BENCHMARKS[city] || DEFAULT_BENCHMARK;

  // ── Success screen ────────────────────────────────────────────────────────────

  if (done && adminMode) {
    const ownerLabel = adminOwner.ownerId
      ? `on ${owners.find(o => o.id === adminOwner.ownerId)?.label ?? 'the chosen owner'}'s account`
      : adminOwner.ownerName.trim() ? `unclaimed, owner: ${adminOwner.ownerName.trim()}` : 'unclaimed';
    return (
      <div data-admin-board-done style={{ maxWidth: 560, margin: '0 auto', textAlign: 'center', padding: '3rem 0' }}>
        <div style={{ width: 80, height: 80, borderRadius: '50%', background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', fontSize: '2.5rem', color: '#059669' }}>
          ✓
        </div>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#0F172A', margin: '0 0 8px', letterSpacing: '-0.025em' }}>
          Board added
        </h1>
        <p style={{ fontSize: '0.9375rem', color: '#64748B', margin: '0 0 32px', lineHeight: 1.6 }}>
          <strong style={{ color: '#0F172A' }}>{boardName}</strong> is live in the marketplace ({ownerLabel}
          {adminVerification === 'verified' ? ', verified by our team' : ', pending verification'}).
        </p>
        {priceWarning && <p role="alert" style={{ fontSize: '0.875rem', color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: '10px 14px', margin: '0 0 24px' }}>{priceWarning}</p>}
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          {done !== 'added' && (
            <a href={`/boards/${done}`} target="_blank" rel="noopener noreferrer"
              style={{ background: '#1B4F8A', color: '#fff', padding: '12px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600, textDecoration: 'none' }}>
              View board page
            </a>
          )}
          <button
            onClick={() => {
              setStep(1); setDone(null);
              setCity(''); setState(''); setArea(''); setAddress(''); setLatitude(''); setLongitude('');
              setFormat('billboard'); setWidth(''); setHeight(''); setFaceCount(1); setIlluminated(false); setPhotos([]);
              setBoardName(''); setAskingRate(''); setNotes(''); setContactName(''); setContactPhone('');
              setCurrentBrand(''); setBrandEndsOn(''); autoAvailable.current = null; setAvailableFrom(new Date().toISOString().slice(0, 10));
            }}
            style={{ background: '#fff', color: '#1B4F8A', border: '1.5px solid #1B4F8A', padding: '12px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            + Add another board
          </button>
        </div>
        <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: '16px 0 0' }}>The owner, source and verification stay set for the next board.</p>
      </div>
    );
  }

  if (done) {
    return (
      <div style={{ maxWidth: 560, margin: '0 auto', textAlign: 'center', padding: '3rem 0' }}>
        <div style={{ width: 80, height: 80, borderRadius: '50%', background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', fontSize: '2.5rem' }}>
          ✓
        </div>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#0F172A', margin: '0 0 8px', letterSpacing: '-0.025em' }}>
          Board listed successfully!
        </h1>
        <p style={{ fontSize: '0.9375rem', color: '#64748B', margin: '0 0 32px', lineHeight: 1.6 }}>
          Your board is now live in the marketplace. Agencies across Nigeria can discover and make offers on it.
        </p>
        {/* Share your listing */}
        <div style={{ background: '#F8FAFC', border: '1px solid #E8EDF2', borderRadius: 12, padding: '16px 20px', marginBottom: 20, textAlign: 'left' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 700, color: '#374151', margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Share your listing</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Hi! I just listed my ${FORMAT_OPTIONS.find(f => f.value === format)?.label} in ${city} on OOH Platform. ${boardName}${showPrices === true ? `, ${fullNaira(parseFloat(askingRate || '0'))}/month` : ''}. View it here: ${typeof window !== 'undefined' ? window.location.origin : ''}/marketplace`)}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px', borderRadius: 9, background: '#25D366', color: '#fff', textDecoration: 'none', fontSize: '0.875rem', fontWeight: 700, fontFamily: 'inherit' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
              Share on WhatsApp
            </a>
            <button
              onClick={() => { navigator.clipboard.writeText(`${typeof window !== 'undefined' ? window.location.origin : ''}/marketplace`); }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px', borderRadius: 9, background: '#fff', border: '1.5px solid #E2E8F0', color: '#374151', fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              Copy marketplace link
            </button>
          </div>
          <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '8px 0 0' }}>
            Send this to agencies directly — they can browse your board and make an offer on the platform
          </p>
        </div>

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={() => router.push('/dashboard/owner')}
            style={{ background: '#1B4F8A', color: '#fff', border: 'none', padding: '12px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            View My Boards
          </button>
          <button
            onClick={() => {
              setStep(1);
              setDone(null);
              setCity(''); setState(''); setAddress(''); setLatitude(''); setLongitude('');
              setFormat('billboard'); setWidth(''); setHeight(''); setFaceCount(1); setIlluminated(false); setPhotos([]);
              setBoardName(''); setAskingRate(''); setNotes(''); setArea('');
            }}
            style={{ background: '#fff', color: '#1B4F8A', border: '1.5px solid #1B4F8A', padding: '12px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            + Post Another Board
          </button>
        </div>

        {/* Tips */}
        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 12, padding: '20px 24px', marginTop: 32, textAlign: 'left' }}>
          <p style={{ fontSize: '0.875rem', fontWeight: 700, color: '#5B21B6', margin: '0 0 10px' }}>Tips to get more enquiries</p>
          <ul style={{ margin: 0, padding: '0 0 0 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {[
              'Add photos — listings with photos get 3× more offers',
              'Set a competitive asking rate (agencies expect to negotiate down 10–20%)',
              ...(MVP_MODE ? ['Reply to buyer requests quickly — fast answers win bookings'] : ['Keep your WhatsApp or phone number in the description so agencies can call']),
              'Update your board status to "Unavailable" when it\'s not available',
            ].map(tip => (
              <li key={tip} style={{ fontSize: '0.8125rem', color: '#6D28D9', lineHeight: 1.5 }}>{tip}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  // ── Wizard ────────────────────────────────────────────────────────────────────

  return (
    <div style={{ fontFamily: "'Inter', -apple-system, sans-serif" }}>
      <style>{`
        @keyframes fadeUp { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
        .step-enter { animation: fadeUp 0.25s ease forwards; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      {/* Page header */}
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          <button
            onClick={() => router.push(adminMode ? '/dashboard/admin?tab=inventory' : '/dashboard/owner')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8', padding: '2px 0', fontFamily: 'inherit', fontSize: '0.8125rem', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
            {adminMode ? 'Inventory' : 'My Boards'}
          </button>
        </div>
        <h1 style={{ fontSize: '1.375rem', fontWeight: 700, color: '#0F172A', letterSpacing: '-0.025em', margin: '0 0 4px' }}>
          {adminMode ? 'Add a board' : 'Post a board for rent'}
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>
            {adminMode ? 'Add one board with photos and full details, for an owner or as unclaimed' : 'List your OOH space and start receiving offers from agencies'}
          </p>
          <button
            onClick={() => router.push(adminMode ? '/dashboard/admin/import-boards' : '/dashboard/owner/import-boards')}
            style={{ padding: '5px 12px', borderRadius: 7, border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#475569', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
            Import many boards
          </button>
        </div>
      </div>

      {/* Card container */}
      <div className="pb-wrap">
        {!adminMode && <OwnerApprovalNotice />}
        {adminMode && (
          <div data-admin-board style={{ background: '#F8FAFC', border: '1px solid #E8EDF2', borderRadius: 16, padding: '1.25rem 1.5rem', marginBottom: 20 }}>
            <p style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0F172A', margin: '0 0 12px' }}>Adding as admin</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <FieldLabel>Owner</FieldLabel>
                <OwnerPicker owners={owners} knownNames={knownOwnerNames} value={adminOwner} onChange={v => { setAdminOwner(v); setPriceAnswer(undefined); }} />
                <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '4px 0 0' }}>
                  Pick their account if they have one; otherwise type their name and it’s kept for our team only
                </p>
              </div>
              <div>
                <FieldLabel required>Source</FieldLabel>
                <Input value={adminSource} onChange={v => { setAdminSource(v); setError(''); }} placeholder="e.g. Sule Outdoor deck, Nov 2026" />
              </div>
              <div>
                <FieldLabel>Verification</FieldLabel>
                <Select value={adminVerification} onChange={v => setAdminVerification(v as 'pending' | 'verified')}
                  options={[{ value: 'pending', label: 'Not yet verified' }, { value: 'verified', label: 'Verified by our team' }]} />
              </div>
            </div>
          </div>
        )}
        <StepIndicator step={step} />

        <div className="pb-cols">
        <div style={{ background: '#fff', border: '1px solid #E8EDF2', borderRadius: 16, padding: 'clamp(1.1rem, 4vw, 2rem)', minWidth: 0, boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>

          {/* ── Step 1: Location ── */}
          {step === 1 && (
            <div className="step-enter">
              <div style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Where is your board?</h2>
                <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>Agencies search by location — be as precise as possible</p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
                {/* City */}
                <div>
                  <FieldLabel required>City</FieldLabel>
                  <Select
                    value={city}
                    onChange={v => { setCity(v); if (CITY_STATE[v]) setState(CITY_STATE[v]); setError(''); }}
                    placeholder="Select city..."
                    options={NIGERIAN_CITIES.map(c => ({ value: c, label: c }))}
                  />
                </div>

                {/* State */}
                <div>
                  <FieldLabel>State</FieldLabel>
                  <Select
                    value={state}
                    onChange={setState}
                    placeholder="Select state..."
                    options={NIGERIA_STATES.map(s => ({ value: s, label: s === 'FCT' ? 'Abuja (FCT)' : s }))}
                  />
                </div>

                </div>

                {/* Map pin picker */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div>
                      <p style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#374151', margin: '0 0 2px' }}>Pin your board on the map</p>
                      <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: 0 }}>Search a place, paste GPS coordinates, tap the map or use your GPS</p>
                    </div>
                    <button
                      type="button"
                      onClick={useMyLocation}
                      disabled={locating}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1B4F8A', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: 8, fontSize: '0.75rem', fontWeight: 600, cursor: locating ? 'default' : 'pointer', fontFamily: 'inherit', opacity: locating ? 0.7 : 1, flexShrink: 0 }}
                    >
                      {locating ? (
                        <div style={{ width: 12, height: 12, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                      ) : (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
                        </svg>
                      )}
                      {locating ? 'Locating...' : 'Use my GPS'}
                    </button>
                  </div>
                  <div style={{ marginBottom: 10 }}>
                    <LocationSearch city={city} onPick={({ lat, lng, name }) => {
                      setLatitude(lat.toFixed(6));
                      setLongitude(lng.toFixed(6));
                      if (name) setAddress(prev => prev.trim() ? prev : name);
                      setError('');
                    }} />
                  </div>
                  <LocationPinPickerLoader
                    lat={latitude ? parseFloat(latitude) : null}
                    lng={longitude ? parseFloat(longitude) : null}
                    city={city}
                    onChange={(la, lo) => {
                      setLatitude(la.toFixed(6));
                      setLongitude(lo.toFixed(6));
                    }}
                    onClear={() => {
                      setLatitude('');
                      setLongitude('');
                    }}
                  />
                </div>

                {/* Area / neighbourhood — buyers filter by this */}
                <div>
                  <FieldLabel>Area</FieldLabel>
                  <Input value={area} onChange={setArea} placeholder="e.g. Lekki Phase 1, Ikeja GRA, Wuse II" />
                  <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '4px 0 0' }}>
                    Buyers filter the marketplace by area
                  </p>
                </div>

                {/* Street address */}
                <div>
                  <FieldLabel required>Street address / landmark</FieldLabel>
                  <Input
                    value={address}
                    onChange={v => { setAddress(v); setError(''); }}
                    placeholder="e.g. Along Eko Bridge, opposite GTBank HQ"
                  />
                  <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '4px 0 0' }}>
                    Include a nearby landmark so agencies can locate it easily
                  </p>
                </div>

              </div>
            </div>
          )}

          {/* ── Step 2: Board details ── */}
          {step === 2 && (
            <div className="step-enter">
              <div style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Tell us about your board</h2>
                <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>Format, size, and photos help agencies make better offers</p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
                {/* Format visual picker */}
                <div>
                  <FieldLabel required>Board format</FieldLabel>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 8 }}>
                    {FORMAT_OPTIONS.map(opt => (
                      <button
                        key={opt.value}
                        type="button"
                        data-format={opt.value}
                        onClick={() => { setFormat(opt.value); if (opt.value === 'digital') setIlluminated(true); }}
                        style={{
                          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
                          padding: '14px 8px',
                          border: `2px solid ${format === opt.value ? '#1B4F8A' : '#E2E8F0'}`,
                          borderRadius: 10,
                          background: format === opt.value ? '#EFF6FF' : '#fff',
                          cursor: 'pointer',
                          color: format === opt.value ? '#1B4F8A' : '#64748B',
                          transition: 'all 0.15s',
                          fontFamily: 'inherit',
                        }}
                      >
                        {opt.icon}
                        <span style={{ fontSize: '0.625rem', fontWeight: 700, textAlign: 'center', lineHeight: 1.3 }}>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                  {format && (
                    <p style={{ fontSize: '0.75rem', color: '#1B4F8A', margin: '6px 0 0', fontWeight: 500 }}>
                      {FORMAT_OPTIONS.find(f => f.value === format)?.desc}
                    </p>
                  )}
                </div>

                {/* Dimensions */}
                <div>
                  <FieldLabel required>Dimensions (metres)</FieldLabel>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'center' }}>
                    <Input value={width} onChange={setWidth} placeholder="Width" type="number" />
                    <span style={{ fontSize: '1.25rem', color: '#94A3B8', fontWeight: 300, textAlign: 'center' }}>×</span>
                    <Input value={height} onChange={setHeight} placeholder="Height" type="number" />
                  </div>
                  <BoardScale width={parseFloat(width)} height={parseFloat(height)} />
                </div>

                {/* Face count + Illuminated */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <FieldLabel>Number of faces</FieldLabel>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[1, 2, 3, 4].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setFaceCount(n)}
                          style={{
                            flex: 1, padding: '9px 0',
                            border: `2px solid ${faceCount === n ? '#1B4F8A' : '#E2E8F0'}`,
                            borderRadius: 8,
                            background: faceCount === n ? '#EFF6FF' : '#fff',
                            color: faceCount === n ? '#1B4F8A' : '#64748B',
                            fontSize: '0.9375rem', fontWeight: 700,
                            cursor: 'pointer', fontFamily: 'inherit',
                            transition: 'all 0.15s',
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <FieldLabel>Illuminated?</FieldLabel>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {[{ v: true, label: 'Yes — lit' }, { v: false, label: 'No' }].map(opt => (
                        <button
                          key={String(opt.v)}
                          type="button"
                          onClick={() => setIlluminated(opt.v)}
                          style={{
                            flex: 1, padding: '9px 0',
                            border: `2px solid ${illuminated === opt.v ? '#1B4F8A' : '#E2E8F0'}`,
                            borderRadius: 8,
                            background: illuminated === opt.v ? '#EFF6FF' : '#fff',
                            color: illuminated === opt.v ? '#1B4F8A' : '#64748B',
                            fontSize: '0.75rem', fontWeight: 600,
                            cursor: 'pointer', fontFamily: 'inherit',
                            transition: 'all 0.15s',
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Photo upload */}
                <div>
                  <FieldLabel>Photos (up to 5)</FieldLabel>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={e => handlePhotoSelect(e.target.files)}
                  />

                  {/* Drop zone */}
                  {photos.length < 5 && (
                    <div
                      role="button" tabIndex={0} aria-label="Add photos"
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      style={{
                        border: `2px dashed ${dragging ? '#1B4F8A' : '#E2E8F0'}`,
                        borderRadius: 10,
                        padding: '28px 20px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        background: dragging ? '#EFF6FF' : '#FAFBFF',
                        transition: 'all 0.15s',
                        marginBottom: photos.length > 0 ? 12 : 0,
                      }}
                    >
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={dragging ? '#1B4F8A' : '#94A3B8'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ margin: '0 auto 8px', display: 'block' }}>
                        <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>
                        <polyline points="21 15 16 10 5 21"/>
                      </svg>
                      <p style={{ fontSize: '0.875rem', fontWeight: 600, color: dragging ? '#1B4F8A' : '#374151', margin: '0 0 2px' }}>
                        {dragging ? 'Drop photos here' : 'Click to upload photos'}
                      </p>
                      <p style={{ fontSize: '0.75rem', color: '#94A3B8', margin: 0 }}>
                        PNG, JPG, WEBP · Max 10MB each · {5 - photos.length} remaining
                      </p>
                    </div>
                  )}

                  {/* Photo thumbnails */}
                  {photos.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                      {photos.map(p => (
                        <div key={p.preview} style={{ position: 'relative', aspectRatio: '1', borderRadius: 8, overflow: 'hidden', border: '1px solid #E2E8F0' }}>
                          <img src={p.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          {p.uploading && (
                            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <div style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                            </div>
                          )}
                          {p.error && (
                            <div style={{ position: 'absolute', inset: 0, background: 'rgba(239,68,68,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <span style={{ fontSize: '0.5625rem', color: '#fff', fontWeight: 700, textAlign: 'center', padding: '0 4px' }}>Upload failed</span>
                            </div>
                          )}
                          {!p.uploading && (
                            <button
                              type="button" aria-label="Remove photo"
                              onClick={() => removePhoto(p.preview)}
                              style={{ position: 'absolute', top: 3, right: 3, width: 26, height: 26, borderRadius: '50%', background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '0.625rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}
                            >
                              ×
                            </button>
                          )}
                          {p.url && (
                            <div style={{ position: 'absolute', bottom: 3, left: 3, width: 6, height: 6, borderRadius: '50%', background: '#10B981' }} />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '6px 0 0' }}>
                    The first photo is the one buyers see on the map and in search
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ── Step 3: Pricing ── */}
          {step === 3 && (
            <form onSubmit={handleSubmit} className="step-enter">
              <div style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>Set your asking price</h2>
                <p style={{ fontSize: '0.8125rem', color: '#94A3B8', margin: 0 }}>{adminMode ? 'Our team uses this rate when a buyer asks. Buyers see it only if the owner agreed.' : 'Our team uses your rate when a buyer asks. You choose below whether buyers see it.'}</p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {/* Board name */}
                <div>
                  <FieldLabel required>Board name / title</FieldLabel>
                  <Input
                    value={boardName}
                    onChange={setBoardName}
                    placeholder={`e.g. ${city || 'Lagos'} ${FORMAT_OPTIONS.find(f => f.value === format)?.label || 'Billboard'} — Lekki-Epe Expressway`}
                    required
                  />
                  {!boardName && city && (
                    <button type="button" onClick={autoName} style={{ fontSize: '0.6875rem', color: '#1B4F8A', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', marginTop: 4, padding: 0, fontFamily: 'inherit' }}>
                      Auto-fill name →
                    </button>
                  )}
                </div>

                {/* Sales contact name + WhatsApp / contact phone */}
                <div>
                {adminMode && (
                  <SavedContacts
                    ownerKey={ownerContactKey(adminOwner.ownerId, adminOwner.ownerName)}
                    ownerLabel={adminOwner.ownerId ? owners.find(o => o.id === adminOwner.ownerId)?.label ?? 'this owner' : adminOwner.ownerName.trim()}
                    name={contactName}
                    phone={contactPhone}
                    onUse={(n, ph) => { setContactName(n); setContactPhone(ph); }}
                  />
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                  <div>
                    <FieldLabel>Sales contact name</FieldLabel>
                    <Input
                      value={contactName}
                      onChange={setContactName}
                      placeholder="e.g. Chidi Okafor"
                    />
                  </div>
                  <div>
                    <FieldLabel>Contact WhatsApp / phone number</FieldLabel>
                    <Input
                      value={contactPhone}
                      onChange={setContactPhone}
                      placeholder="e.g. 08012345678"
                      type="tel"
                    />
                  </div>
                </div>
                </div>
                <div>
                  <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '4px 0 0' }}>
                    {adminMode
                      ? 'Saved against this owner so you can reuse it on their next board'
                      : 'Agencies will use this to call, WhatsApp, or SMS you directly about the board'}
                  </p>
                </div>

                {/* Monthly rate */}
                <div>
                  <FieldLabel required={!adminMode}>Monthly asking rate (₦)</FieldLabel>
                  {adminMode && <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '-2px 0 6px' }}>Leave blank if you don&apos;t have a rate — buyers will see &quot;Request quote&quot;.</p>}
                  <Input value={askingRate} onChange={setAskingRate} placeholder="e.g. 1500000" type="number" prefix="₦" />

                  {/* Rate benchmarks */}
                  <div style={{ background: '#F8FAFC', border: '1px solid #E8EDF2', borderRadius: 8, padding: '12px 14px', marginTop: 10 }}>
                    <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#374151', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {city || 'Nigerian'} market rates (monthly)
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {benchmarks.map(b => (
                        <div key={b.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: '0.75rem', color: '#64748B' }}>{b.label}</span>
                          <button
                            type="button"
                            onClick={() => setAskingRate(String(Math.round((b.min + b.max) / 2)))}
                            style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#1B4F8A', background: '#EFF6FF', border: 'none', padding: '3px 8px', borderRadius: 5, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                          >
                            {formatNaira(b.min)} – {formatNaira(b.max)}
                          </button>
                        </div>
                      ))}
                    </div>
                    <p style={{ fontSize: '0.6875rem', color: '#94A3B8', margin: '8px 0 0' }}>
                      Click a range to pre-fill the midpoint · Agencies typically negotiate 10–25% below asking
                    </p>
                  </div>
                </div>

                {askPrice && (
                  <PriceChoiceField
                    admin={adminMode}
                    legend={adminMode ? 'Does the owner want buyers to see their price?' : 'Do you want buyers to see your price?'}
                    hint={adminMode ? 'One answer covers all of this owner’s boards.' : 'One answer covers all your boards. You can change it any time on My boards.'}
                    value={!adminMode && showPrices === null ? undefined : showPrices}
                    onChange={setPriceAnswer}
                  />
                )}

                {/* Brand on the board now (admin only, optional) */}
                {adminMode && (
                  <div data-current-brand style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                    <div>
                      <FieldLabel>Brand on the board now (optional)</FieldLabel>
                      <Input value={currentBrand} onChange={setCurrentBrand} placeholder="e.g. MTN, Dangote, Indomie" />
                    </div>
                    <div>
                      <FieldLabel>Their campaign ends (optional)</FieldLabel>
                      <Input value={brandEndsOn} onChange={changeBrandEndsOn} type="date" />
                    </div>
                    <p style={{ gridColumn: '1 / -1', fontSize: '0.6875rem', color: '#94A3B8', margin: '-6px 0 0' }}>
                      For our team only. The end date moves &quot;Available from&quot; to the next day, so buyers see when it frees up.
                    </p>
                  </div>
                )}

                {/* Available from */}
                <div>
                  <FieldLabel>Available from</FieldLabel>
                  <Input value={availableFrom} onChange={setAvailableFrom} type="date" />
                </div>

                {/* Description */}
                <div>
                  <FieldLabel>Additional notes (optional)</FieldLabel>
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden', transition: 'border-color 0.15s' }}
                    onFocus={e => (e.currentTarget.style.borderColor = '#1B4F8A')}
                    onBlur={e => (e.currentTarget.style.borderColor = '#E2E8F0')}
                  >
                    <textarea
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="Any extra details agencies should know: traffic count, visibility range, nearby brands, contact for site visit..."
                      rows={4}
                      style={{ width: '100%', padding: '10px 12px', border: 'none', outline: 'none', fontSize: '0.875rem', fontFamily: 'inherit', color: '#0F172A', background: '#fff', resize: 'vertical', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>

                {/* Summary card */}
                {boardName && (askingRate || adminMode) && (
                  <div style={{ background: 'linear-gradient(135deg, #EFF6FF 0%, #EFF6FF 100%)', border: '1px solid #BFDBFE', borderRadius: 12, padding: '16px 18px' }}>
                    <p style={{ fontSize: '0.6875rem', fontWeight: 700, color: '#1B4F8A', textTransform: 'uppercase', letterSpacing: '0.07em', margin: '0 0 10px' }}>Your listing preview</p>
                    <p style={{ fontSize: '1rem', fontWeight: 700, color: '#0F172A', margin: '0 0 4px' }}>{boardName}</p>
                    <p style={{ fontSize: '0.8125rem', color: '#475569', margin: '0 0 10px' }}>
                      {FORMAT_OPTIONS.find(f => f.value === format)?.label} · {width}×{height}m · {faceCount} face{faceCount > 1 ? 's' : ''} · {illuminated ? 'Illuminated' : 'Not illuminated'}
                    </p>
                    <p style={{ fontSize: '0.8125rem', color: '#64748B', margin: '0 0 6px' }}>
                      📍 {[address, area, city, state].filter(Boolean).join(', ')}
                    </p>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                      {askingRate ? (<>
                        <span style={{ fontSize: '1.375rem', fontWeight: 800, color: '#1B4F8A', fontFamily: 'monospace' }}>
                          {fullNaira(parseFloat(askingRate) || 0)}
                        </span>
                        <span style={{ fontSize: '0.8125rem', color: '#64748B' }}>/month{showPrices === true ? '' : ', private: buyers see “Price on request”'}</span>
                      </>) : (
                        <span style={{ fontSize: '0.9375rem', fontWeight: 700, color: '#64748B' }}>Request quote</span>
                      )}
                    </div>
                    {photos.filter(p => p.url).length > 0 && (
                      <p style={{ fontSize: '0.6875rem', color: '#10B981', fontWeight: 600, margin: '6px 0 0' }}>
                        ✓ {photos.filter(p => p.url).length} photo{photos.filter(p => p.url).length > 1 ? 's' : ''} attached
                      </p>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* ── Error message ── */}
          {error && (
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 14px', marginTop: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              <p role="alert" style={{ fontSize: '0.8125rem', color: '#991B1B', margin: 0, fontWeight: 500 }}>{error}</p>
            </div>
          )}

          {/* ── Footer navigation ── */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2rem', paddingTop: '1.25rem', borderTop: '1px solid #F1F5F9' }}>
            {step > 1 ? (
              <button
                type="button"
                onClick={prevStep}
                style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: '1.5px solid #E2E8F0', color: '#64748B', padding: '10px 20px', borderRadius: 10, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6"/>
                </svg>
                Back
              </button>
            ) : (
              <span />
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={nextStep}
                style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1B4F8A', color: '#fff', border: 'none', padding: '10px 24px', borderRadius: 10, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Continue
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6"/>
                </svg>
              </button>
            ) : (
              <button
                type="submit"
                onClick={handleSubmit}
                disabled={submitting}
                style={{ display: 'flex', alignItems: 'center', gap: 8, background: submitting ? '#8FB0D3' : '#1B4F8A', color: '#fff', border: 'none', padding: '11px 28px', borderRadius: 10, fontSize: '0.9375rem', fontWeight: 700, cursor: submitting ? 'default' : 'pointer', fontFamily: 'inherit', boxShadow: '0 2px 8px rgba(27,79,138,0.25)' }}
              >
                {submitting ? (
                  <>
                    <div style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
                    Listing board...
                  </>
                ) : (
                  <>
                    {adminMode ? 'Add board' : 'List my board'}
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <ListingPreview
          name={boardName.trim()}
          place={[area.trim(), city].filter(Boolean).join(', ')}
          format={FORMAT_OPTIONS.find(f => f.value === format)?.label ?? ''}
          photo={photos[0]?.preview ?? null}
          width={parseFloat(width)} height={parseFloat(height)} lit={illuminated}
          price={showPrices === true && parseFloat(askingRate) > 0 ? `${fullNaira(parseFloat(askingRate))} a month` : 'Price on request'}
          checks={[
            { label: 'Pinned on the map', done: !!latitude && !!longitude },
            { label: 'Area, so buyers can filter to it', done: !!area.trim() },
            { label: 'Size', done: parseFloat(width) > 0 && parseFloat(height) > 0 },
            { label: 'At least one photo', done: photos.some(p => p.url) },
          ]}
        />
        </div>

        {/* Progress note */}
        <p style={{ textAlign: 'center', fontSize: '0.75rem', color: '#64748B', margin: '12px 0 0' }}>
          Step {step} of 3. Keep this page open until you finish.
        </p>
      </div>
    </div>
  );
}

export default function PostBoardPage() {
  return (
    <RoleGuard role={['owner', 'admin']}>
      <PostBoardContent />
    </RoleGuard>
  );
}
