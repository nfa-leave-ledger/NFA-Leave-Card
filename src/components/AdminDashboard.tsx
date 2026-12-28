import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Crown,
  Droplets,
  MapPin,
  Moon,
  Pencil,
  Phone,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Wind,
} from 'lucide-react';
import type {
  AdminRecord,
  Employee,
  EmployeeSectionCode,
  UserProfile,
} from '../types/leave';
import {
  CALENDAR_WEEKDAYS,
  buildMonthGrid,
  formatDateKey,
  mapEmployeeLeavesToCalendar,
} from '../utils/calendarHelpers';
import { normalizeEmail } from '../utils/firestorePayloads';
import { formatLeaveBalance, summarizeLeaveBalances } from '../utils/leaveCalculator';
import {
  formatHolidayKindLabel,
  formatHolidayShortDate,
  getPhilippineHolidayForDate,
  getPhilippineHolidaysForMonth,
  isProclaimedHolidayYear,
} from '../utils/philippineHolidays';
import { getSafeAvatarSrc } from '../utils/profileHelpers';
import {
  NFA_SECTIONS,
  getSectionDefinition,
  groupEmployeesBySection,
  resolveEmployeeSection,
} from '../utils/sections';
import {
  NFA_WEATHER_PRESETS,
  type SavedWeatherPreference,
  type WeatherReport,
  doesCachedReportMatchPreference,
  fetchGoogleWeatherReport,
  isWeatherReportStale,
  loadCachedWeatherReport,
  loadWeatherLocationPreference,
  requestBrowserCoordinates,
  saveWeatherLocationPreference,
} from '../utils/weatherApi';

function formatWeatherUpdatedTime(isoString: string | undefined): string {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const isSameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (isSameDay) {
    return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function renderFallbackWeatherIcon(conditionType: string, isDaytime: boolean) {
  switch (conditionType) {
    case 'THUNDERSTORM':
      return <CloudLightning className="w-7 h-7 text-amber-600" aria-hidden="true" />;
    case 'RAIN':
      return <CloudRain className="w-7 h-7 text-sky-700" aria-hidden="true" />;
    case 'DRIZZLE':
      return <CloudDrizzle className="w-7 h-7 text-sky-600" aria-hidden="true" />;
    case 'FOG':
      return <CloudFog className="w-7 h-7 text-slate-600" aria-hidden="true" />;
    case 'CLOUDY':
      return <Cloud className="w-7 h-7 text-slate-600" aria-hidden="true" />;
    case 'PARTLY_CLOUDY':
    case 'MOSTLY_CLEAR':
      return isDaytime ? (
        <CloudSun className="w-7 h-7 text-sky-700" aria-hidden="true" />
      ) : (
        <Moon className="w-7 h-7 text-indigo-600" aria-hidden="true" />
      );
    case 'CLEAR':
      return isDaytime ? (
        <Sun className="w-7 h-7 text-amber-500" aria-hidden="true" />
      ) : (
        <Moon className="w-7 h-7 text-indigo-600" aria-hidden="true" />
      );
    default:
      return <CloudSun className="w-7 h-7 text-sky-700" aria-hidden="true" />;
  }
}

interface AdminDashboardProps {
  currentUserEmail: string;
  currentProfile: UserProfile;
  employees: Employee[];
  admins: AdminRecord[];
  profilesByEmail: Record<string, UserProfile | null>;
  isOnline: boolean;
  isBusy: boolean;
  onOpenEmployeeCard: (employeeId: string) => void;
  onEditEmployee: (employee: Employee) => void;
  onDeleteEmployee: (employee: Employee) => void | Promise<void>;
  onOpenEmployeeQr: (employee?: Employee) => void;
  onAddEmployee: () => void;
  onScanFullLeaveCard?: () => void;
  onOpenAdminAccess: () => void;
  onOpenAdminSettings: () => void;
}

export function AdminDashboard({
  currentUserEmail,
  currentProfile,
  employees,
  admins,
  profilesByEmail,
  isOnline,
  isBusy,
  onOpenEmployeeCard,
  onEditEmployee,
  onDeleteEmployee,
  onOpenEmployeeQr,
  onAddEmployee,
  onScanFullLeaveCard,
  onOpenAdminAccess,
  onOpenAdminSettings,
}: AdminDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<'ALL' | EmployeeSectionCode>('ALL');
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [isDeletingEmployee, setIsDeletingEmployee] = useState(false);

  useEffect(() => {
    if (!employeeToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeletingEmployee) {
        setEmployeeToDelete(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [employeeToDelete, isDeletingEmployee]);

  // Calendar state
  const now = useMemo(() => new Date(), []);
  const [calendarYear, setCalendarYear] = useState(() => now.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(() => now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState(() =>
    formatDateKey(now.getFullYear(), now.getMonth(), now.getDate()),
  );

  // Weather state
  const [weatherPref, setWeatherPref] = useState<SavedWeatherPreference>(() =>
    loadWeatherLocationPreference(),
  );
  const [weatherReport, setWeatherReport] = useState<WeatherReport | null>(() => {
    const initialPref = loadWeatherLocationPreference();
    const cached = loadCachedWeatherReport();
    return doesCachedReportMatchPreference(cached, initialPref) ? cached : null;
  });
  const [isLoadingWeather, setIsLoadingWeather] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [brokenWeatherIcon, setBrokenWeatherIcon] = useState(false);
  const weatherRequestIdRef = useRef(0);
  const weatherPrefRef = useRef(weatherPref);
  const weatherReportRef = useRef(weatherReport);
  weatherPrefRef.current = weatherPref;
  weatherReportRef.current = weatherReport;

  const loadWeather = useCallback(async (pref: SavedWeatherPreference) => {
    const requestId = ++weatherRequestIdRef.current;
    setIsLoadingWeather(true);
    setWeatherError(null);
    setBrokenWeatherIcon(false);
    try {
      const report = await fetchGoogleWeatherReport({
        label: pref.label,
        latitude: pref.latitude,
        longitude: pref.longitude,
      });
      if (weatherRequestIdRef.current === requestId) {
        setWeatherReport(report);
      }
    } catch (err) {
      if (weatherRequestIdRef.current === requestId) {
        setWeatherError(
          err instanceof Error ? err.message : 'Unable to retrieve live weather right now.',
        );
      }
    } finally {
      if (weatherRequestIdRef.current === requestId) {
        setIsLoadingWeather(false);
      }
    }
  }, []);

  useEffect(() => {
    const latestPref = loadWeatherLocationPreference();
    setWeatherPref(latestPref);
    if (!isOnline) {
      return;
    }
    void loadWeather(latestPref);
  }, [isOnline, loadWeather]);

  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState !== 'visible' || !isOnline) {
        return;
      }
      if (isWeatherReportStale(weatherReportRef.current)) {
        void loadWeather(weatherPrefRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [isOnline, loadWeather]);

  const handleSelectWeatherPreset = (presetId: string) => {
    const preset = NFA_WEATHER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextPref: SavedWeatherPreference = {
      mode: 'preset',
      presetId: preset.id,
      label: preset.city,
      latitude: preset.latitude,
      longitude: preset.longitude,
    };
    saveWeatherLocationPreference(nextPref);
    setWeatherPref(nextPref);
    if (!doesCachedReportMatchPreference(weatherReportRef.current, nextPref)) {
      setWeatherReport(null);
    }
    if (isOnline) {
      void loadWeather(nextPref);
    }
  };

  const handleUseMyLocation = async () => {
    setIsLocating(true);
    setWeatherError(null);
    try {
      const coords = await requestBrowserCoordinates();
      const nextPref: SavedWeatherPreference = {
        mode: 'custom',
        presetId: 'gps',
        label: `Current Location (${coords.latitude.toFixed(2)}, ${coords.longitude.toFixed(2)})`,
        latitude: coords.latitude,
        longitude: coords.longitude,
      };
      saveWeatherLocationPreference(nextPref);
      setWeatherPref(nextPref);
      setWeatherReport(null);
      if (isOnline) {
        await loadWeather(nextPref);
      }
    } catch (err) {
      setWeatherError(
        err instanceof Error ? err.message : 'Unable to determine your browser location.',
      );
    } finally {
      setIsLocating(false);
    }
  };

  // Employees sorted by section + search/filter
  const allSectionGroups = useMemo(
    () => groupEmployeesBySection(employees, { includeEmptyStandardSections: true }),
    [employees],
  );

  const filteredEmployees = useMemo(() => {
    const queryLower = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      const sectionCode = resolveEmployeeSection(emp);
      if (selectedSection !== 'ALL' && sectionCode !== selectedSection) {
        return false;
      }
      if (!queryLower) return true;
      return (
        emp.name.toLowerCase().includes(queryLower) ||
        emp.cardNumber.toLowerCase().includes(queryLower) ||
        emp.position.toLowerCase().includes(queryLower) ||
        emp.directorateOffice.toLowerCase().includes(queryLower) ||
        sectionCode.toLowerCase().includes(queryLower)
      );
    });
  }, [employees, searchQuery, selectedSection]);

  const visibleGroups = useMemo(() => {
    const grouped = groupEmployeesBySection(filteredEmployees);
    if (selectedSection !== 'ALL') {
      return grouped.filter((g) => g.code === selectedSection);
    }
    return grouped;
  }, [filteredEmployees, selectedSection]);

  // Calendar mapping
  const eventsByDate = useMemo(() => mapEmployeeLeavesToCalendar(employees), [employees]);
  const monthCells = useMemo(
    () => buildMonthGrid(calendarYear, calendarMonth, now),
    [calendarYear, calendarMonth, now],
  );
  const monthHeading = useMemo(
    () =>
      new Date(calendarYear, calendarMonth, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
    [calendarYear, calendarMonth],
  );
  const selectedDayEvents = eventsByDate[selectedDateKey] ?? [];
  const selectedDayHoliday = useMemo(
    () => getPhilippineHolidayForDate(selectedDateKey),
    [selectedDateKey],
  );
  const monthHolidays = useMemo(
    () => getPhilippineHolidaysForMonth(calendarYear, calendarMonth),
    [calendarYear, calendarMonth],
  );
  const selectedDayReadable = useMemo(() => {
    const [y, m, d] = selectedDateKey.split('-').map((n) => Number.parseInt(n, 10));
    if (!y || !m || !d) return selectedDateKey;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }, [selectedDateKey]);

  const handleShiftMonth = (delta: number) => {
    const next = new Date(calendarYear, calendarMonth + delta, 1);
    setCalendarYear(next.getFullYear());
    setCalendarMonth(next.getMonth());
  };

  const handleJumpToToday = () => {
    const today = new Date();
    setCalendarYear(today.getFullYear());
    setCalendarMonth(today.getMonth());
    setSelectedDateKey(formatDateKey(today.getFullYear(), today.getMonth(), today.getDate()));
  };

  const normalizedSelfEmail = normalizeEmail(currentUserEmail);
  const isCurrentPrimary = admins.some(
    (a) => a.isPrimary && normalizeEmail(a.email) === normalizedSelfEmail,
  );
  const totalLeaveEntries = useMemo(
    () => employees.reduce((sum, emp) => sum + emp.entries.length, 0),
    [employees],
  );

  return (
    <div className="space-y-5" data-testid="admin-dashboard">
      {/* Top Overview Header Card */}
      <section className="bg-white border border-slate-200 rounded-xl px-4 sm:px-6 py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>National Food Authority</span>
            <span aria-hidden="true">·</span>
            <span>{isCurrentPrimary ? 'Primary Administrator' : 'Administrator Workspace'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {employees.length} {employees.length === 1 ? 'Employee' : 'Employees'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {totalLeaveEntries} Leave Entries
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            Welcome back, {currentProfile.displayName}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Manage branch sections, monitor recorded leave dates, check live local weather, and update your administrator profile.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAddEmployee}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] active:bg-[#162D4A] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>Add Employee</span>
          </button>

          {onScanFullLeaveCard && (
            <button
              type="button"
              onClick={onScanFullLeaveCard}
              disabled={isBusy}
              data-testid="dashboard-scan-leave-card-button"
              aria-label="Scan any employee leave card"
              title="Scan any employee leave card (create, append, or replace)"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanLine className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
              <span>Scan Leave Card</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenEmployeeQr()}
            disabled={isBusy}
            data-testid="dashboard-employee-qr-button"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
            <span>Employee QR</span>
          </button>

          <button
            type="button"
            onClick={onOpenAdminSettings}
            disabled={isBusy}
            data-testid="dashboard-settings-button"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            onClick={onOpenAdminAccess}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
            <span>Manage Admins</span>
          </button>
        </div>
      </section>

      {/* Light-Colored Branch Sections Strip */}
      <section aria-label="Branch Sections Overview">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          {NFA_SECTIONS.map((sec) => {
            const count =
              allSectionGroups.find((g) => g.code === sec.code)?.employees.length ?? 0;
            const isSelected = selectedSection === sec.code;
            return (
              <button
                key={sec.code}
                type="button"
                onClick={() =>
                  setSelectedSection((prev) => (prev === sec.code ? 'ALL' : sec.code))
                }
                aria-pressed={isSelected}
                data-testid={`section-summary-${sec.code}`}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  sec.surfaceBgClass
                } ${sec.surfaceBorderClass} ${
                  isSelected
                    ? 'ring-2 ring-[#1E3A5F]/40 shadow-xs'
                    : 'hover:brightness-[0.98]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs font-bold tracking-wide ${sec.codeTextClass}`}>
                    {sec.code}
                  </span>
                  <span
                    className={`text-lg font-mono font-bold tabular-nums ${sec.titleTextClass}`}
                  >
                    {count}
                  </span>
                </div>
                <p
                  className={`mt-1 text-xs font-semibold leading-snug line-clamp-2 ${sec.titleTextClass}`}
                >
                  {sec.name}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Workspace Split: Left = Section-Sorted Employees | Right = Weather + Calendar + Admins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Main Column (Employees Sorted by Section) */}
        <section
          aria-label="Employees by Section"
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden min-w-0"
        >
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Employees by Branch Section
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sorted alphabetically within each light-coded NFA branch section.
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, card #, position..."
                  aria-label="Search employees"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedSection('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedSection === 'ALL'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                All Sections ({employees.length})
              </button>
              {allSectionGroups.map((group) => (
                <button
                  key={group.code || 'UNASSIGNED'}
                  type="button"
                  onClick={() => setSelectedSection(group.code)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedSection === group.code
                      ? group.code
                        ? getSectionDefinition(group.code).activeTabClass
                        : 'bg-slate-200 text-slate-900 border-slate-300'
                      : `${group.surfaceBgClass} ${group.surfaceBorderClass} ${group.codeTextClass}`
                  }`}
                >
                  {group.code || 'Unassigned'} ({group.employees.length})
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {employees.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <Users className="w-8 h-8 text-slate-300 mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-700">
                  No employees recorded yet
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Create your first employee leave card and assign it to AGS, BSM, FIN, FM, OBM, or QA.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={onAddEmployee}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A5F] rounded-lg hover:bg-[#294973] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add First Employee</span>
                  </button>
                  {onScanFullLeaveCard && (
                    <button
                      type="button"
                      onClick={onScanFullLeaveCard}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Scan Leave Card</span>
                    </button>
                  )}
                </div>
              </div>
            ) : visibleGroups.length === 0 ? (
              <div className="py-10 text-center space-y-2.5">
                <p className="text-sm font-medium text-slate-700">
                  No employees match the selected section or search query.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedSection('ALL');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#1E3A5F] bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              visibleGroups.map((group) => (
                <div
                  key={group.code || 'UNASSIGNED'}
                  data-testid={`section-group-${group.code || 'UNASSIGNED'}`}
                  className={`rounded-xl border ${group.surfaceBorderClass} ${group.surfaceBgClass} overflow-hidden`}
                >
                  <div
                    className={`px-4 py-2.5 border-b ${group.surfaceBorderClass} ${group.headerBgClass} flex items-center justify-between gap-3`}
                  >
                    <div className="min-w-0">
                      <h3 className={`text-sm font-bold truncate ${group.titleTextClass}`}>
                        {group.code ? `${group.code} — ${group.name}` : group.name}
                      </h3>
                      <p className="text-[11px] text-slate-600 truncate">
                        {group.description}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${group.codeTextClass}`}
                    >
                      {group.employees.length}{' '}
                      {group.employees.length === 1 ? 'employee' : 'employees'}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200/70 bg-white/80">
                    {group.employees.map((emp) => {
                      const summary = summarizeLeaveBalances(
                        emp.initialVlBalance,
                        emp.initialSlBalance,
                        emp.entries,
                      );
                      const linked = emp.employeeEmail
                        ? profilesByEmail[normalizeEmail(emp.employeeEmail)] ?? null
                        : null;
                      const avatarSrc = getSafeAvatarSrc(
                        linked?.customPhotoURL,
                        linked?.photoURL,
                      );

                      return (
                        <div
                          key={emp.id}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-white transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {avatarSrc ? (
                              <img
                                src={avatarSrc}
                                alt={emp.name}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div
                                className={`w-9 h-9 rounded-full border ${group.surfaceBorderClass} ${group.headerBgClass} ${group.titleTextClass} text-xs font-bold flex items-center justify-center shrink-0`}
                              >
                                {emp.name.slice(0, 1).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-sm font-semibold text-slate-900 truncate">
                                  {emp.name}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                                  #{emp.cardNumber || '—'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 truncate">
                                {emp.position}
                                {emp.directorateOffice ? ` · ${emp.directorateOffice}` : ''}
                                {emp.employmentStatus ? ` · ${emp.employmentStatus}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between sm:flex-nowrap sm:justify-end gap-x-2 sm:gap-x-3 gap-y-2 shrink-0">
                            <div className="flex items-center gap-2 sm:gap-3 text-left sm:text-right">
                              <div>
                                <span className="block text-[10px] font-medium text-slate-500">
                                  VL
                                </span>
                                <span className="text-xs font-mono font-semibold tabular-nums text-[#1E3A5F]">
                                  {formatLeaveBalance(summary.vlBalance)}
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] font-medium text-slate-500">
                                  SL
                                </span>
                                <span className="text-xs font-mono font-semibold tabular-nums text-emerald-700">
                                  {formatLeaveBalance(summary.slBalance)}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 sm:gap-1.5 ml-auto sm:ml-0">
                              <button
                                type="button"
                                onClick={() => onOpenEmployeeQr(emp)}
                                disabled={isBusy}
                                aria-label={`Generate QR code for ${emp.name}`}
                                title="Employee QR code"
                                data-testid={`dashboard-qr-employee-${emp.id}`}
                                className="inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-1.5 sm:px-2 text-xs font-medium text-[#1E3A5F] bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditEmployee(emp)}
                                disabled={isBusy}
                                aria-label={`Edit details for ${emp.name}`}
                                title="Edit employee details"
                                className="inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-1.5 sm:px-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEmployeeToDelete(emp)}
                                disabled={isBusy}
                                aria-label={`Delete ${emp.name}`}
                                title="Delete employee"
                                data-testid={`dashboard-delete-employee-${emp.id}`}
                                className="inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-1.5 sm:px-2 text-xs font-medium text-red-600 bg-white border border-red-200 rounded-md hover:bg-red-50 hover:text-red-700 hover:border-red-300 disabled:opacity-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenEmployeeCard(emp.id)}
                                aria-label={`Open leave card for ${emp.name}`}
                                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 text-xs font-semibold text-[#1E3A5F] bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:border-[#1E3A5F]/40 whitespace-nowrap cursor-pointer"
                              >
                                <span>
                                  Open<span className="hidden sm:inline"> Card</span>
                                </span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Right Rail: Real-Time Weather + Calendar + Admin Profiles */}
        <div className="lg:col-span-4 space-y-5 min-w-0">
          {/* 1. Real-Time Weather Update */}
          <section
            aria-label="Real-time weather update"
            data-testid="dashboard-weather-card"
            className="bg-sky-50/50 border border-sky-200 rounded-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-sky-200 bg-sky-100/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CloudSun className="w-4 h-4 text-sky-800 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold text-sky-950 truncate">
                  Real-Time Weather
                </h2>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleUseMyLocation()}
                  disabled={isLocating || isLoadingWeather || !isOnline}
                  aria-label="Use my current location for weather"
                  title="Use current GPS location"
                  className="inline-flex items-center gap-1 min-h-[32px] px-2 py-1 text-[11px] font-medium text-sky-900 bg-white/90 border border-sky-200 rounded-md hover:bg-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isLocating ? 'Locating...' : 'GPS'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadWeather(weatherPref)}
                  disabled={isLoadingWeather || !isOnline}
                  aria-label="Refresh weather"
                  title="Refresh live weather"
                  className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] text-sky-900 bg-white/90 border border-sky-200 rounded-md hover:bg-white disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingWeather ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3.5 bg-white/80">
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                <label htmlFor="dashboard-weather-preset" className="sr-only">
                  Select weather branch location
                </label>
                <select
                  id="dashboard-weather-preset"
                  value={weatherPref.mode === 'preset' ? weatherPref.presetId : 'custom'}
                  onChange={(e) => handleSelectWeatherPreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-400"
                >
                  {weatherPref.mode === 'custom' && (
                    <option value="custom">{weatherPref.label}</option>
                  )}
                  {NFA_WEATHER_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              {weatherError && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900"
                >
                  {weatherError}
                </div>
              )}

              {isLoadingWeather && !weatherReport ? (
                <div className="py-5 text-center text-xs text-slate-500">
                  Loading real-time weather data...
                </div>
              ) : weatherReport ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-3xl font-mono font-bold tabular-nums text-slate-900 leading-none">
                        {weatherReport.temperatureC !== null
                          ? `${Math.round(weatherReport.temperatureC)}°C`
                          : '—'}
                      </p>
                      <p className="text-xs font-semibold text-slate-700 mt-1.5 truncate">
                        {weatherReport.conditionText}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {weatherReport.locationLabel}
                        {weatherReport.feelsLikeC !== null
                          ? ` · Feels like ${Math.round(weatherReport.feelsLikeC)}°C`
                          : ''}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {isLoadingWeather
                          ? 'Refreshing latest forecast...'
                          : (() => {
                              const updatedStr = formatWeatherUpdatedTime(
                                weatherReport.fetchedAtIso || weatherReport.observedAtIso,
                              );
                              return updatedStr ? `Updated ${updatedStr}` : '';
                            })()}
                      </p>
                    </div>

                    <div className="w-14 h-14 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                      {weatherReport.iconUrl && !brokenWeatherIcon ? (
                        <img
                          src={weatherReport.iconUrl}
                          alt={weatherReport.conditionText}
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenWeatherIcon(true)}
                          className="w-10 h-10 object-contain"
                        />
                      ) : (
                        renderFallbackWeatherIcon(
                          weatherReport.conditionType,
                          weatherReport.isDaytime,
                        )
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-xs">
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Droplets className="w-3 h-3 text-sky-700" aria-hidden="true" />
                        <span>Humidity</span>
                      </span>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                        {weatherReport.humidityPercent !== null
                          ? `${weatherReport.humidityPercent}%`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Wind className="w-3 h-3 text-sky-700" aria-hidden="true" />
                        <span>Wind</span>
                      </span>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                        {weatherReport.windKph !== null
                          ? `${Math.round(weatherReport.windKph)} km/h`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Rain Risk</span>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                        {weatherReport.rainChancePercent !== null
                          ? `${weatherReport.rainChancePercent}%`
                          : '—'}
                      </p>
                    </div>
                  </div>

                  {weatherReport.forecastDays.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        3-Day Outlook
                      </p>
                      <div className="divide-y divide-slate-100">
                        {weatherReport.forecastDays.map((day) => (
                          <div
                            key={day.dateKey || day.dateLabel}
                            className="py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-medium text-slate-700 truncate">
                              {day.dateLabel}
                            </span>
                            <span className="text-[11px] text-slate-500 truncate flex-1 text-center">
                              {day.conditionText}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900 shrink-0">
                              {day.maxTempC !== null ? `${Math.round(day.maxTempC)}°` : '—'}
                              <span className="text-slate-400 font-normal">
                                {day.minTempC !== null ? ` / ${Math.round(day.minTempC)}°` : ''}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!isOnline && (
                    <p className="text-[11px] text-slate-500">
                      Showing last cached forecast while offline.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500 py-3 text-center">
                  Connect to load real-time local weather.
                </p>
              )}
            </div>
          </section>

          {/* 2. Interactive Leave Calendar + Monthly Philippine Holidays Box */}
          <div className="space-y-4">
            <section
              aria-label="Leave calendar"
              data-testid="dashboard-calendar-card"
              className="bg-amber-50/40 border border-amber-200 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-amber-200 bg-amber-100/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarIcon className="w-4 h-4 text-amber-900 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-amber-950 truncate">{monthHeading}</h2>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleShiftMonth(-1)}
                    aria-label="Previous month"
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center bg-white/90 border border-amber-200 text-amber-900 rounded-md hover:bg-white cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleJumpToToday}
                    className="min-h-[32px] px-2.5 text-[11px] font-semibold bg-white/90 border border-amber-200 text-amber-900 rounded-md hover:bg-white whitespace-nowrap cursor-pointer"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShiftMonth(1)}
                    aria-label="Next month"
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center bg-white/90 border border-amber-200 text-amber-900 rounded-md hover:bg-white cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 bg-white/85 space-y-3">
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500">
                  {CALENDAR_WEEKDAYS.map((day) => (
                    <div key={day} className="py-1">
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {monthCells.map((cell) => {
                    const events = eventsByDate[cell.dateKey] ?? [];
                    const hasAbsence = events.some((ev) => ev.isLeaveAbsence);
                    const holiday = getPhilippineHolidayForDate(cell.dateKey);
                    const isSelected = cell.dateKey === selectedDateKey;
                    const ariaParts = [`${cell.dateKey}`];
                    if (holiday) {
                      ariaParts.push(`${holiday.name} (${formatHolidayKindLabel(holiday.kind)})`);
                    }
                    ariaParts.push(`${events.length} leave records`);

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        data-date={cell.dateKey}
                        data-holiday={holiday ? 'true' : undefined}
                        onClick={() => setSelectedDateKey(cell.dateKey)}
                        aria-label={ariaParts.join(', ')}
                        aria-pressed={isSelected}
                        title={
                          holiday
                            ? `${holiday.name} (${formatHolidayKindLabel(holiday.kind)})`
                            : undefined
                        }
                        className={`relative min-h-[38px] p-1 rounded-lg border text-center flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                          isSelected
                            ? holiday
                              ? 'bg-[#1E3A5F] text-white border-red-500 ring-2 ring-red-400'
                              : 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                            : holiday
                              ? cell.isCurrentMonth
                                ? 'bg-red-50 text-red-800 border-red-400 font-semibold hover:bg-red-100/80'
                                : 'bg-red-50/45 text-red-400 border-red-200 hover:bg-red-50'
                              : cell.isToday
                                ? 'bg-amber-100/90 text-amber-950 border-amber-300 font-semibold'
                                : cell.isCurrentMonth
                                  ? events.length > 0
                                    ? hasAbsence
                                      ? 'bg-rose-50/90 text-rose-950 border-rose-200 hover:bg-rose-100/70'
                                      : 'bg-emerald-50/80 text-emerald-950 border-emerald-200 hover:bg-emerald-100/70'
                                    : 'bg-white text-slate-700 border-slate-100 hover:bg-slate-50'
                                  : 'bg-slate-50/50 text-slate-400 border-transparent hover:bg-slate-100/60'
                        }`}
                      >
                        <span className="text-xs font-mono tabular-nums leading-none">
                          {cell.day}
                        </span>
                        {events.length > 0 && (
                          <span
                            className={`text-[9px] font-mono leading-none ${
                              isSelected
                                ? 'text-sky-100'
                                : holiday
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {events.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Compact holiday legend */}
                <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs bg-red-50 border border-red-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span>PH Holiday (no work)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs bg-amber-100 border border-amber-300 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Today</span>
                  </span>
                </div>

                <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                  <p className="text-xs font-semibold text-slate-800">{selectedDayReadable}</p>
                  {selectedDayHoliday && (
                    <div
                      data-testid="selected-date-holiday"
                      className="px-2.5 py-2 rounded-lg bg-red-50 border border-red-300 text-red-900"
                    >
                      <p className="text-xs font-semibold leading-snug">
                        {selectedDayHoliday.name}
                      </p>
                      <p className="text-[11px] text-red-700 mt-0.5">
                        {formatHolidayKindLabel(selectedDayHoliday.kind)} · Excluded from leave count
                      </p>
                    </div>
                  )}
                  {selectedDayEvents.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No employee leave ledger entries recorded for this date.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                      {selectedDayEvents.map((ev) => {
                        const theme = getSectionDefinition(ev.section);
                        return (
                          <li
                            key={ev.id}
                            className={`px-2.5 py-2 rounded-lg border ${theme.surfaceBorderClass} ${theme.surfaceBgClass} flex items-center justify-between gap-2`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {ev.employeeName}
                              </p>
                              <p className="text-[11px] text-slate-600 truncate">
                                {ev.section || 'Unassigned'} · {ev.particulars}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenEmployeeCard(ev.employeeId)}
                              className="px-2 py-1 text-[11px] font-semibold text-[#1E3A5F] bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Card
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            {/* Separate Monthly Philippine Holidays Box */}
            <section
              aria-label={`Philippine holidays in ${monthHeading}`}
              data-testid="dashboard-holidays-card"
              className="bg-red-50/40 border border-red-200 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-red-200 bg-red-100/60 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-red-950 truncate">
                  Philippine Holidays — {monthHeading}
                </h3>
                <span className="text-[11px] font-mono font-semibold text-red-800 shrink-0">
                  {monthHolidays.length}
                </span>
              </div>
              <div className="p-3 bg-white/90">
                {monthHolidays.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    No proclaimed Philippine holidays in {monthHeading}.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {monthHolidays.map((h) => {
                      const isPicked = selectedDateKey === h.date;
                      return (
                        <li key={h.date}>
                          <button
                            type="button"
                            onClick={() => setSelectedDateKey(h.date)}
                            className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-start justify-between gap-2.5 transition-colors cursor-pointer ${
                              isPicked
                                ? 'bg-red-100 border-red-400 text-red-950'
                                : 'bg-red-50/60 border-red-200 text-slate-800 hover:bg-red-100/60 hover:border-red-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-red-950 leading-snug">
                                {h.name}
                              </p>
                              <p className="text-[11px] text-red-700 mt-0.5">
                                {formatHolidayKindLabel(h.kind)}
                              </p>
                            </div>
                            <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums bg-white border border-red-300 text-red-800 rounded shrink-0">
                              {formatHolidayShortDate(h.date)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {calendarYear === 2027 && (
                  <p className="mt-2 pt-2 border-t border-red-100 text-[10px] text-slate-500">
                    Eid&apos;l Fitr and Eid&apos;l Adha for 2027 will be included once officially proclaimed.
                  </p>
                )}
                {!isProclaimedHolidayYear(calendarYear) && (
                  <p className="mt-2 pt-2 border-t border-red-100 text-[10px] text-slate-500">
                    Showing fixed, Holy Week, and National Heroes Day holidays (movable proclamations pending).
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* 3. Admin Profiles Directory */}
          <section
            aria-label="Administrator profiles"
            data-testid="dashboard-admins-card"
            className="bg-violet-50/40 border border-violet-200 rounded-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-violet-200 bg-violet-100/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-violet-900 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold text-violet-950 truncate">
                  Admin Profiles ({admins.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenAdminSettings}
                className="px-2.5 py-1 text-[11px] font-semibold text-violet-950 bg-white/90 border border-violet-200 rounded-md hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Edit My Info
              </button>
            </div>

            <div className="divide-y divide-slate-200/80 bg-white/85">
              {admins.map((admin) => {
                const emailKey = normalizeEmail(admin.email);
                const linked =
                  emailKey === normalizedSelfEmail
                    ? currentProfile
                    : (profilesByEmail[emailKey] ?? null);
                const displayName =
                  linked?.displayName || admin.displayName || admin.email.split('@')[0];
                const avatarSrc = getSafeAvatarSrc(linked?.customPhotoURL, linked?.photoURL);
                const isSelf = emailKey === normalizedSelfEmail;

                return (
                  <div
                    key={admin.id}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt={displayName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-violet-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-violet-100 border border-violet-200 text-violet-950 text-xs font-bold flex items-center justify-center shrink-0">
                          {displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {displayName}
                          </span>
                          {admin.isPrimary && (
                            <Crown
                              className="w-3.5 h-3.5 text-amber-600 shrink-0"
                              aria-label="Primary Administrator"
                            />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 break-all">
                          {admin.email}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5 truncate">
                          {admin.isPrimary ? 'Primary Admin' : 'Co-Admin'}
                          {isSelf ? ' · You' : ''}
                          {linked?.contactNumber ? (
                            <span className="font-mono tabular-nums">
                              {' · '}
                              {linked.contactNumber}
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    {isSelf && (
                      <button
                        type="button"
                        onClick={onOpenAdminSettings}
                        aria-label="Open settings for your admin profile"
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-[11px] font-medium text-violet-950 bg-violet-50 border border-violet-200 rounded-md hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Phone className="w-3 h-3" aria-hidden="true" />
                        <span>Settings</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {employeeToDelete && (
        <div
          className="no-print fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-delete-employee-title"
          data-testid="dashboard-delete-confirm-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isDeletingEmployee) {
              setEmployeeToDelete(null);
            }
          }}
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h2
                    id="dashboard-delete-employee-title"
                    className="text-base font-bold text-slate-900"
                  >
                    Delete Employee?
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Are you sure you want to permanently delete{' '}
                    <span className="font-semibold text-slate-900">{employeeToDelete.name}</span>
                    {employeeToDelete.cardNumber ? ` (Card #${employeeToDelete.cardNumber})` : ''}?
                    {employeeToDelete.entries.length > 0
                      ? ` This will also remove ${employeeToDelete.entries.length} ${
                          employeeToDelete.entries.length === 1 ? 'leave entry' : 'leave entries'
                        }.`
                      : ''}{' '}
                    This action cannot be undone.
                  </p>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingEmployee}
                onClick={() => setEmployeeToDelete(null)}
                data-testid="dashboard-delete-cancel-button"
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingEmployee}
                data-testid="dashboard-delete-confirm-button"
                onClick={() => {
                  const target = employeeToDelete;
                  setIsDeletingEmployee(true);
                  void Promise.resolve(onDeleteEmployee(target)).finally(() => {
                    setIsDeletingEmployee(false);
                    setEmployeeToDelete(null);
                  });
                }}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isDeletingEmployee ? 'Deleting...' : 'Delete Employee'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
