
import React, { useState, useMemo, useRef, useEffect } from 'react';
import type { Personnel, PersonnelEvent, Role, Course } from '../types';
import { getDiagramDayStatus } from '../utils/dateUtils';
import { SearchIcon, PencilIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon, EyeSlashIcon, PlusIcon } from '../components/icons';
import Modal from '../components/Modal';

interface DiagramaViewProps {
    personnel: Personnel[];
    courses: Course[];
    handleOpenPersonnelForm: (personnel: Personnel | null) => void;
    userRole: Role | null;
}

const EVENT_STYLES: { [key in Exclude<PersonnelEvent['type'], 'Franco'>]: string } = {
    'Operación': 'bg-orange-500 text-white',
    'Vacaciones': 'bg-green-500 text-white',
    'Compensatorio': 'bg-yellow-500 text-black',
    'Enfermedad': 'bg-purple-500 text-white',
};
const FRANCO_STYLE = 'bg-blue-600 text-white';

const SECTOR_ORDER = ['ODS', 'Convencional', 'Mantenimiento', 'Laboratorio', 'Jerarquico (10x5)', 'Jerarquico (5x2)', 'Pasante', 'Sin Sector'];
const DEFAULT_PERSONNEL_ORDER: { [key: string]: number } = {
    'Martínez, Eric': 1, 'Maldonado, Nicolas': 2, 'Huenchupan, Daian': 3,
    'Furlon, Jonatan': 1, 'Canosa, Gonzalo': 2,
};

const getSectorKey = (p: Personnel): string => {
    if (p.sector === 'Jerarquico') {
        return `Jerarquico (${p.diagramType || '10x5'})`;
    }
    return p.sector || 'Sin Sector';
};

const ReorderIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
    </svg>
);

const ArrowUpSmallIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
    </svg>
);

const ArrowDownSmallIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
);

const WINDOW_DAYS_BEFORE = 45;
const WINDOW_DAYS_AFTER = 45;

const normalizeDate = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const isSameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

const DoubleChevronLeftIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
        <path fillRule="evenodd" d="M15.707 15.707a1 1 0 01-1.414 0l-5-5a1 1 0 010-1.414l5-5a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 010 1.414zm-6 0a1 1 0 01-1.414 0l-5-5a1 1 0 010-1.414l5-5a1 1 0 011.414 1.414L5.414 10l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
    </svg>
);

const DoubleChevronRightIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
        <path fillRule="evenodd" d="M10.293 15.707a1 1 0 010-1.414L14.586 10l-4.293-4.293a1 1 0 111.414-1.414l5 5a1 1 0 010 1.414l-5 5a1 1 0 01-1.414 0zm-6 0a1 1 0 010-1.414L8.586 10 4.293 5.707a1 1 0 011.414-1.414l5 5a1 1 0 010 1.414l-5 5a1 1 0 01-1.414 0z" clipRule="evenodd" />
    </svg>
);

const DiagramaView: React.FC<DiagramaViewProps> = ({ personnel, courses, handleOpenPersonnelForm, userRole }) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [windowCenterDate, setWindowCenterDate] = useState<Date>(() => normalizeDate(new Date()));
    const [focusedDate, setFocusedDate] = useState<Date>(() => normalizeDate(new Date()));
    const [isHiddenModalOpen, setIsHiddenModalOpen] = useState(false);
    const [hiddenPersonnelIds, setHiddenPersonnelIds] = useState<Set<string>>(() => {
        try {
            const item = window.localStorage.getItem('hiddenPersonnelIds');
            return item ? new Set(JSON.parse(item)) : new Set();
        } catch (error) {
            console.error("Failed to parse hidden personnel from localStorage", error);
            return new Set();
        }
    });
    const [hideSectorHeaders, setHideSectorHeaders] = useState<boolean>(() => {
        try {
            return window.localStorage.getItem('diagramHideSectorHeaders') === 'true';
        } catch {
            return false;
        }
    });
    const [customOrderIds, setCustomOrderIds] = useState<string[]>(() => {
        try {
            const item = window.localStorage.getItem('diagramCustomOrder');
            const parsed = item ? JSON.parse(item) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });
    const [isReorderMode, setIsReorderMode] = useState(false);
    const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
    const [draggedPersonId, setDraggedPersonId] = useState<string | null>(null);
    const [dragOverInfo, setDragOverInfo] = useState<{ id: string; position: 'before' | 'after' } | null>(null);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const pendingScrollDateRef = useRef<Date | null>(normalizeDate(new Date()));
    const ignoreScrollUntilRef = useRef<number>(0);

    useEffect(() => {
        try {
            window.localStorage.setItem('hiddenPersonnelIds', JSON.stringify(Array.from(hiddenPersonnelIds)));
        } catch (error) {
            console.error("Failed to save hidden personnel to localStorage", error);
        }
    }, [hiddenPersonnelIds]);

    useEffect(() => {
        try {
            window.localStorage.setItem('diagramHideSectorHeaders', String(hideSectorHeaders));
        } catch (error) {
            console.error("Failed to save diagram sector header preference", error);
        }
    }, [hideSectorHeaders]);

    useEffect(() => {
        try {
            window.localStorage.setItem('diagramCustomOrder', JSON.stringify(customOrderIds));
        } catch (error) {
            console.error("Failed to save diagram custom order", error);
        }
    }, [customOrderIds]);

    useEffect(() => {
        if (!isReorderMode) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (selectedPersonId) {
                    setSelectedPersonId(null);
                } else {
                    setIsReorderMode(false);
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isReorderMode, selectedPersonId]);

    const handleHidePersonnel = (personnelId: string) => {
        setHiddenPersonnelIds(prev => new Set(prev).add(personnelId));
    };

    const handleUnhidePersonnel = (personnelId: string) => {
        setHiddenPersonnelIds(prev => {
            const newSet = new Set(prev);
            newSet.delete(personnelId);
            return newSet;
        });
    };

    const dates = useMemo(() => {
        const dateArray: Date[] = [];
        for (let i = -WINDOW_DAYS_BEFORE; i <= WINDOW_DAYS_AFTER; i++) {
            dateArray.push(addDays(windowCenterDate, i));
        }
        return dateArray;
    }, [windowCenterDate]);

    const monthGroups = useMemo(() => {
        const groups: { key: string; label: string; count: number }[] = [];
        dates.forEach(d => {
            const key = `${d.getFullYear()}-${d.getMonth()}`;
            const label = d.toLocaleString('es-ES', { month: 'long', year: 'numeric' });
            const last = groups[groups.length - 1];
            if (last && last.key === key) {
                last.count++;
            } else {
                groups.push({ key, label, count: 1 });
            }
        });
        return groups;
    }, [dates]);

    const sliderValue = useMemo(() => {
        const idx = dates.findIndex(d => isSameDay(d, focusedDate));
        if (idx !== -1) return idx;
        return focusedDate < dates[0] ? 0 : dates.length - 1;
    }, [dates, focusedDate]);

    const scrollToDayIndex = (index: number, behavior: ScrollBehavior = 'auto') => {
        const container = scrollContainerRef.current;
        if (!container) return;
        const targetTh = container.querySelector(`th[data-day-index="${index}"]`) as HTMLTableCellElement | null;
        if (!targetTh) return;
        const stickyTh = container.querySelector('th[data-sticky-col]') as HTMLTableCellElement | null;
        const stickyWidth = stickyTh ? stickyTh.offsetWidth : 200;
        const visibleWidth = container.clientWidth - stickyWidth;
        const targetScrollLeft = targetTh.offsetLeft - stickyWidth - (visibleWidth / 2) + (targetTh.offsetWidth / 2);
        ignoreScrollUntilRef.current = Date.now() + 250;
        container.scrollTo({ left: Math.max(0, targetScrollLeft), behavior });
    };

    const navigateToDate = (targetDate: Date, behavior: ScrollBehavior = 'auto') => {
        const normalized = normalizeDate(targetDate);
        setFocusedDate(normalized);
        const idx = dates.findIndex(d => isSameDay(d, normalized));
        if (idx >= 5 && idx <= dates.length - 6) {
            scrollToDayIndex(idx, behavior);
        } else {
            pendingScrollDateRef.current = normalized;
            setWindowCenterDate(normalized);
        }
    };

    const handleShiftDays = (delta: number) => {
        const newDate = addDays(focusedDate, delta);
        const idx = dates.findIndex(d => isSameDay(d, newDate));
        setFocusedDate(newDate);

        if (idx >= 5 && idx <= dates.length - 6) {
            const container = scrollContainerRef.current;
            const targetTh = container?.querySelector(`th[data-day-index="${idx}"]`) as HTMLTableCellElement | null;
            if (container && targetTh) {
                ignoreScrollUntilRef.current = Date.now() + 250;
                container.scrollBy({ left: delta * targetTh.offsetWidth, behavior: 'auto' });
            }
        } else {
            pendingScrollDateRef.current = newDate;
            setWindowCenterDate(newDate);
        }
    };

    const handlePreviousMonth = () => {
        const targetYear = focusedDate.getFullYear();
        const targetMonth = focusedDate.getMonth() - 1;
        const daysInTarget = new Date(targetYear, targetMonth + 1, 0).getDate();
        const targetDay = Math.min(focusedDate.getDate(), daysInTarget);
        navigateToDate(new Date(targetYear, targetMonth, targetDay));
    };

    const handleNextMonth = () => {
        const targetYear = focusedDate.getFullYear();
        const targetMonth = focusedDate.getMonth() + 1;
        const daysInTarget = new Date(targetYear, targetMonth + 1, 0).getDate();
        const targetDay = Math.min(focusedDate.getDate(), daysInTarget);
        navigateToDate(new Date(targetYear, targetMonth, targetDay));
    };

    const handleGoToToday = () => {
        navigateToDate(new Date());
    };

    const gridDays = useMemo(() => {
        const year = focusedDate.getFullYear();
        const month = focusedDate.getMonth();
        const firstDayOfMonth = new Date(year, month, 1);
        
        let startOffset = firstDayOfMonth.getDay() - 1;
        if (startOffset < 0) {
            startOffset = 6; 
        }

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const daysArray: { date: Date; dayNum: number; isPadding: boolean }[] = [];

        for (let i = 0; i < startOffset; i++) {
            daysArray.push({ date: new Date(), dayNum: 0, isPadding: true });
        }

        for (let i = 1; i <= daysInMonth; i++) {
            daysArray.push({
                date: new Date(year, month, i),
                dayNum: i,
                isPadding: false
            });
        }

        return daysArray;
    }, [focusedDate]);

    useEffect(() => {
        const pending = pendingScrollDateRef.current;
        if (!pending) return;
        const idx = dates.findIndex(d => isSameDay(d, pending));
        if (idx !== -1) {
            scrollToDayIndex(idx, 'auto');
            pendingScrollDateRef.current = null;
        }
    }, [dates]);

    const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const idx = parseInt(e.target.value, 10);
        const targetDate = dates[idx];
        if (!targetDate) return;
        setFocusedDate(targetDate);
        scrollToDayIndex(idx, 'auto');
    };

    const handleScroll = () => {
        if (Date.now() < ignoreScrollUntilRef.current) return;
        if (scrollTimeoutRef.current) return;

        scrollTimeoutRef.current = setTimeout(() => {
            if (Date.now() >= ignoreScrollUntilRef.current && scrollContainerRef.current) {
                const container = scrollContainerRef.current;
                const stickyTh = container.querySelector('th[data-sticky-col]') as HTMLTableCellElement | null;
                const stickyWidth = stickyTh ? stickyTh.offsetWidth : 200;
                const centerPosition = container.scrollLeft + stickyWidth + ((container.clientWidth - stickyWidth) / 2);

                const ths = container.querySelectorAll('th[data-day-index]');
                let closestIdx = -1;
                let minDistance = Infinity;

                ths.forEach(node => {
                    const th = node as HTMLTableCellElement;
                    const thCenter = th.offsetLeft + (th.offsetWidth / 2);
                    const distance = Math.abs(thCenter - centerPosition);
                    if (distance < minDistance) {
                        minDistance = distance;
                        closestIdx = parseInt(th.dataset.dayIndex || '-1', 10);
                    }
                });
                if (closestIdx >= 0 && dates[closestIdx]) {
                    setFocusedDate(dates[closestIdx]);
                }
            }
            scrollTimeoutRef.current = null;
        }, 100);
    };

    const filteredPersonnel = useMemo(() => {
        return personnel.filter(p =>
            !hiddenPersonnelIds.has(p.id) &&
            `${p.firstName} ${p.lastName}`.toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [personnel, searchTerm, hiddenPersonnelIds]);
    
    const hiddenPersonnelList = useMemo(() => {
        return personnel.filter(p => hiddenPersonnelIds.has(p.id))
            .sort((a,b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
    }, [personnel, hiddenPersonnelIds]);


    const sortByDefault = (list: Personnel[]) => {
        const groups: { [key: string]: Personnel[] } = {};
        list.forEach(p => {
            const key = getSectorKey(p);
            if (!groups[key]) groups[key] = [];
            groups[key].push(p);
        });
        for (const sector in groups) {
            groups[sector].sort((a, b) => {
                const nameA = `${a.lastName}, ${a.firstName}`;
                const nameB = `${b.lastName}, ${b.firstName}`;
                const orderA = DEFAULT_PERSONNEL_ORDER[nameA];
                const orderB = DEFAULT_PERSONNEL_ORDER[nameB];
                if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
                if (orderA !== undefined) return -1;
                if (orderB !== undefined) return 1;
                return nameA.localeCompare(nameB);
            });
        }
        return Object.entries(groups)
            .sort((a, b) => {
                const indexA = SECTOR_ORDER.indexOf(a[0]);
                const indexB = SECTOR_ORDER.indexOf(b[0]);
                return (indexA === -1 ? Infinity : indexA) - (indexB === -1 ? Infinity : indexB);
            })
            .flatMap(([, people]) => people);
    };

    const allOrderedPersonnel = useMemo(() => {
        const defaultList = sortByDefault(personnel);
        if (customOrderIds.length === 0) return defaultList;
        const orderMap = new Map<string, number>();
        customOrderIds.forEach((id, idx) => orderMap.set(id, idx));
        const defaultIndexMap = new Map<string, number>();
        defaultList.forEach((p, idx) => defaultIndexMap.set(p.id, idx));
        return [...defaultList].sort((a, b) => {
            const posA = orderMap.get(a.id);
            const posB = orderMap.get(b.id);
            if (posA !== undefined && posB !== undefined) return posA - posB;
            if (posA !== undefined) return -1;
            if (posB !== undefined) return 1;
            return (defaultIndexMap.get(a.id) ?? 0) - (defaultIndexMap.get(b.id) ?? 0);
        });
    }, [personnel, customOrderIds]);

    const orderedFlatPersonnel = useMemo(() => {
        const visibleIds = new Set(filteredPersonnel.map(p => p.id));
        return allOrderedPersonnel.filter(p => visibleIds.has(p.id));
    }, [allOrderedPersonnel, filteredPersonnel]);

    const groupedPersonnel = useMemo(() => {
        if (hideSectorHeaders) {
            return orderedFlatPersonnel.length > 0 ? [['', orderedFlatPersonnel] as [string, Personnel[]]] : [];
        }
        const groups: { [key: string]: Personnel[] } = {};
        orderedFlatPersonnel.forEach(p => {
            const key = getSectorKey(p);
            if (!groups[key]) {
                groups[key] = [];
            }
            groups[key].push(p);
        });
        return Object.entries(groups).sort((a, b) => {
            const indexA = SECTOR_ORDER.indexOf(a[0]);
            const indexB = SECTOR_ORDER.indexOf(b[0]);
            return (indexA === -1 ? Infinity : indexA) - (indexB === -1 ? Infinity : indexB);
        });
    }, [orderedFlatPersonnel, hideSectorHeaders]);

    const selectedPerson = useMemo(
        () => (selectedPersonId ? personnel.find(p => p.id === selectedPersonId) || null : null),
        [personnel, selectedPersonId]
    );

    const toggleReorderMode = () => {
        setIsReorderMode(prev => {
            if (prev) {
                setSelectedPersonId(null);
                setDraggedPersonId(null);
                setDragOverInfo(null);
            }
            return !prev;
        });
    };

    const movePerson = (sourceId: string, targetId: string, position: 'before' | 'after') => {
        if (sourceId === targetId) return;
        const fullList = allOrderedPersonnel.map(p => p.id);
        const sourceIndex = fullList.indexOf(sourceId);
        const targetIndex = fullList.indexOf(targetId);
        if (sourceIndex === -1 || targetIndex === -1) return;

        const sourcePerson = personnel.find(p => p.id === sourceId);
        const targetPerson = personnel.find(p => p.id === targetId);
        if (
            sourcePerson &&
            targetPerson &&
            getSectorKey(sourcePerson) !== getSectorKey(targetPerson) &&
            !hideSectorHeaders
        ) {
            setHideSectorHeaders(true);
        }

        fullList.splice(sourceIndex, 1);
        const newTargetIndex = fullList.indexOf(targetId);
        const insertIndex = position === 'before' ? newTargetIndex : newTargetIndex + 1;
        fullList.splice(insertIndex, 0, sourceId);
        setCustomOrderIds(fullList);
    };

    const handlePersonReorderClick = (clickedId: string) => {
        if (!isReorderMode) return;
        if (!selectedPersonId) {
            setSelectedPersonId(clickedId);
            return;
        }
        if (selectedPersonId === clickedId) {
            setSelectedPersonId(null);
            return;
        }
        const visibleIds = orderedFlatPersonnel.map(p => p.id);
        const sourceIdx = visibleIds.indexOf(selectedPersonId);
        const targetIdx = visibleIds.indexOf(clickedId);
        const position: 'before' | 'after' = sourceIdx > targetIdx ? 'before' : 'after';
        movePerson(selectedPersonId, clickedId, position);
        setSelectedPersonId(null);
    };

    const handlePlaceRelative = (targetId: string, position: 'before' | 'after') => {
        if (!selectedPersonId || selectedPersonId === targetId) return;
        movePerson(selectedPersonId, targetId, position);
        setSelectedPersonId(null);
    };

    const handleNudgePerson = (personId: string, direction: 'up' | 'down') => {
        const list = hideSectorHeaders
            ? orderedFlatPersonnel
            : (() => {
                const p = personnel.find(x => x.id === personId);
                if (!p) return [];
                const key = getSectorKey(p);
                return orderedFlatPersonnel.filter(x => getSectorKey(x) === key);
            })();
        const idx = list.findIndex(p => p.id === personId);
        if (idx === -1) return;
        if (direction === 'up' && idx > 0) {
            movePerson(personId, list[idx - 1].id, 'before');
        } else if (direction === 'down' && idx < list.length - 1) {
            movePerson(personId, list[idx + 1].id, 'after');
        }
    };

    const handleResetOrder = () => {
        setCustomOrderIds([]);
        setSelectedPersonId(null);
    };

    const handleRowDragStart = (e: React.DragEvent, personId: string) => {
        if (!isReorderMode) return;
        setDraggedPersonId(personId);
        setSelectedPersonId(null);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', personId);
    };

    const handleRowDragOver = (e: React.DragEvent, targetId: string) => {
        if (!isReorderMode || !draggedPersonId || draggedPersonId === targetId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const position: 'before' | 'after' = e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
        if (dragOverInfo?.id !== targetId || dragOverInfo?.position !== position) {
            setDragOverInfo({ id: targetId, position });
        }
    };

    const handleRowDrop = (e: React.DragEvent, targetId: string) => {
        if (!isReorderMode) return;
        e.preventDefault();
        const sourceId = draggedPersonId || e.dataTransfer.getData('text/plain');
        if (sourceId && sourceId !== targetId) {
            const position = dragOverInfo?.id === targetId ? dragOverInfo.position : 'before';
            movePerson(sourceId, targetId, position);
        }
        setDraggedPersonId(null);
        setDragOverInfo(null);
    };

    const handleRowDragEnd = () => {
        setDraggedPersonId(null);
        setDragOverInfo(null);
    };

    const getCellContent = (person: Personnel, date: Date) => {
        const dateStr = date.toISOString().split('T')[0];
        for (const event of person.events) {
            if (dateStr >= event.startDate && dateStr <= event.endDate) {
                return { text: event.type.charAt(0).toUpperCase(), style: EVENT_STYLES[event.type], title: event.type };
            }
        }
        const effectiveDiagramType = person.sector === 'Pasante' ? (person.diagramType || '30x30') : person.diagramType;
        const diagramStatus = getDiagramDayStatus(person.diagramStartDate, date, effectiveDiagramType);
        if (diagramStatus === 'Franco') {
            return { text: 'F', style: FRANCO_STYLE, title: 'Franco' };
        }
        return { text: '', style: 'bg-white dark:bg-gray-800', title: 'Día de diagrama' };
    };

    const isToday = (date: Date) => {
        const today = new Date();
        return date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
    };

    return (
        <div className="p-2 md:p-4 h-full flex flex-col overflow-hidden bg-gray-50 dark:bg-gray-900">
            <header className="flex flex-col lg:flex-row justify-between lg:items-center mb-3 md:mb-4 flex-shrink-0 gap-3">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 md:gap-4">
                    <h1 className="text-lg md:text-2xl font-bold truncate">Diagrama de Personal R&M</h1>
                    <div className="flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-gray-800 p-1.5 md:p-2 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
                        <button onClick={handlePreviousMonth} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-300 cursor-pointer" aria-label="Mes anterior" title="Mes anterior"><DoubleChevronLeftIcon /></button>
                        <button onClick={() => handleShiftDays(-1)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer" aria-label="Día anterior" title="Retroceder 1 día"><ChevronLeftIcon /></button>
                        <div className="flex flex-col items-center shrink-0 px-1">
                            <span className="font-semibold w-28 md:w-36 text-center capitalize text-xs md:text-sm leading-tight">
                                {focusedDate.toLocaleString('es-ES', { month: 'long', year: 'numeric' })}
                            </span>
                            <input 
                                type="range" 
                                min="0" 
                                max={Math.max(0, dates.length - 1)} 
                                value={sliderValue} 
                                onChange={handleSliderChange}
                                className="w-24 md:w-32 h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700 mt-1 accent-blue-600"
                                title="Deslizar días continuamente entre meses"
                            />
                            <span className="text-[10px] text-gray-400 dark:text-gray-500 leading-none mt-1 capitalize">
                                {focusedDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                            </span>
                        </div>
                        <button onClick={() => handleShiftDays(1)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer" aria-label="Día siguiente" title="Avanzar 1 día"><ChevronRightIcon /></button>
                        <button onClick={handleNextMonth} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-300 cursor-pointer" aria-label="Mes siguiente" title="Mes siguiente"><DoubleChevronRightIcon /></button>
                        <button
                            onClick={handleGoToToday}
                            className="ml-1 px-2 py-1 rounded text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition cursor-pointer"
                            title="Volver al día de hoy"
                        >
                            Hoy
                        </button>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-grow sm:flex-grow-0">
                        <input type="text" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Buscar persona..." className="w-full text-xs md:text-sm sm:w-48 md:w-64 p-2 pl-9 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 focus:outline-none" />
                        <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><SearchIcon /></div>
                    </div>
                    <button
                        onClick={() => setHideSectorHeaders(prev => !prev)}
                        className={`px-2.5 py-2 rounded-md text-xs md:text-sm font-medium flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap border ${
                            hideSectorHeaders
                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600'
                                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                        title={hideSectorHeaders ? 'Mostrar encabezados de sector' : 'Ocultar encabezados de sector'}
                    >
                        {hideSectorHeaders ? <EyeIcon /> : <EyeSlashIcon />}
                        <span>{hideSectorHeaders ? 'Mostrar sectores' : 'Ocultar sectores'}</span>
                    </button>
                    {userRole === 'Admin' && (
                        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                            <button
                                onClick={toggleReorderMode}
                                className={`px-2.5 py-2 rounded-md text-xs md:text-sm font-medium flex items-center justify-center gap-1.5 transition cursor-pointer flex-1 sm:flex-initial whitespace-nowrap border ${
                                    isReorderMode
                                        ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-sm'
                                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700'
                                }`}
                                title="Activar modo para reordenar personas en la lista"
                            >
                                <ReorderIcon />
                                <span>{isReorderMode ? 'Terminar orden' : 'Ordenar'}</span>
                            </button>
                            <button 
                                onClick={() => handleOpenPersonnelForm(null)} 
                                className="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-2 rounded-md text-xs md:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-sm transition duration-300 cursor-pointer flex-1 sm:flex-initial whitespace-nowrap"
                            >
                                <PlusIcon /> <span>Nuevo</span>
                            </button>
                            <button 
                                onClick={() => setIsHiddenModalOpen(true)}
                                disabled={hiddenPersonnelList.length === 0}
                                className="bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 px-2.5 py-2 rounded-md text-xs md:text-sm font-medium flex items-center justify-center gap-1.5 hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex-1 sm:flex-initial whitespace-nowrap">
                                <EyeIcon /> 
                                <span>Ocultos ({hiddenPersonnelList.length})</span>
                            </button>
                        </div>
                    )}
                    <div className="flex items-center gap-x-2 gap-y-1 text-[10px] md:text-xs flex-wrap md:ml-2">
                        <span className="flex items-center gap-1"><span className="h-3 w-3 bg-orange-500 rounded-sm"></span>O: Operación</span>
                        <span className="flex items-center gap-1"><span className="h-3 w-3 bg-blue-600 rounded-sm"></span>F: Franco</span>
                        <span className="flex items-center gap-1"><span className="h-3 w-3 bg-green-500 rounded-sm"></span>V: Vacaciones</span>
                        <span className="flex items-center gap-1"><span className="h-3 w-3 bg-yellow-500 rounded-sm"></span>C: Compensatorio</span>
                        <span className="flex items-center gap-1"><span className="h-3 w-3 bg-purple-500 rounded-sm"></span>E: Enfermedad</span>
                    </div>
                </div>
            </header>

            {isReorderMode && (
                <div className="mb-3 px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 flex flex-wrap items-center justify-between gap-2 text-xs md:text-sm flex-shrink-0">
                    <div className="flex items-center gap-2 text-blue-900 dark:text-blue-200 min-w-0">
                        <ReorderIcon />
                        {selectedPerson ? (
                            <span className="truncate">
                                Moviendo a <strong className="font-bold">{selectedPerson.lastName}, {selectedPerson.firstName}</strong> — Haz clic en otra persona para colocarlo ahí, o usa <strong>↑</strong> (antes) / <strong>↓</strong> (después).
                            </span>
                        ) : (
                            <span>
                                Selecciona una persona para moverla, usa las flechas <strong>↑/↓</strong> o arrástrala a su nueva posición.
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {selectedPerson && (
                            <button
                                onClick={() => setSelectedPersonId(null)}
                                className="px-2.5 py-1 rounded bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-medium cursor-pointer"
                            >
                                Cancelar selección
                            </button>
                        )}
                        {customOrderIds.length > 0 && (
                            <button
                                onClick={handleResetOrder}
                                className="px-2.5 py-1 rounded bg-white dark:bg-gray-800 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 text-xs font-medium cursor-pointer"
                            >
                                Restablecer orden
                            </button>
                        )}
                        <button
                            onClick={toggleReorderMode}
                            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                        >
                            Listo
                        </button>
                    </div>
                </div>
            )}

            {/* Vista Escritorio (Escondido en pantallas < lg) */}
            <div ref={scrollContainerRef} onScroll={handleScroll} className="hidden lg:block flex-grow overflow-auto custom-scrollbar border border-gray-200 dark:border-gray-700 rounded-lg shadow-md">
                <table className="min-w-full text-center text-xs border-collapse">
                    <thead className="sticky top-0 bg-gray-100 dark:bg-gray-800 z-10 shadow-sm">
                        <tr>
                            <th
                                rowSpan={2}
                                data-sticky-col="true"
                                className={`sticky left-0 bg-gray-100 dark:bg-gray-800 p-2 border-r border-b border-gray-200 dark:border-gray-700 ${isReorderMode ? 'min-w-[260px]' : 'min-w-[200px]'} z-20`}
                            >
                                Apellido y Nombre
                            </th>
                            {monthGroups.map((group, gIdx) => (
                                <th
                                    key={group.key}
                                    colSpan={group.count}
                                    className={`py-1 px-2 border-b border-gray-200 dark:border-gray-700 text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 bg-gray-200/70 dark:bg-gray-700/70 ${gIdx > 0 ? 'border-l-2 border-l-blue-500/70 dark:border-l-blue-400/60' : 'border-l border-l-gray-200 dark:border-l-gray-700'}`}
                                >
                                    {group.label}
                                </th>
                            ))}
                        </tr>
                        <tr data-day-header="true">
                            {dates.map((date, idx) => {
                                const isMonthStart = idx > 0 && date.getDate() === 1;
                                const isTodayCell = isToday(date);
                                const isFocusedCell = !isTodayCell && isSameDay(date, focusedDate);
                                return (
                                    <th
                                        key={date.toISOString()}
                                        data-day-index={idx}
                                        className={`p-1 border-b border-gray-200 dark:border-gray-700 min-w-[40px] ${isMonthStart ? 'border-l-2 border-l-blue-500/70 dark:border-l-blue-400/60' : 'border-l border-l-gray-200 dark:border-l-gray-700'} ${isTodayCell ? 'bg-red-500 text-white' : isFocusedCell ? 'bg-blue-100/80 dark:bg-blue-900/40 text-blue-700 dark:text-blue-200' : ''}`}
                                    >
                                        <div>{['D', 'L', 'M', 'M', 'J', 'V', 'S'][date.getDay()]}</div>
                                        <div className="font-bold text-base">{date.getDate()}</div>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {groupedPersonnel.map(([groupName, people]) => (
                            <React.Fragment key={groupName || '__all__'}>
                                {!hideSectorHeaders && groupName && (
                                    <tr className="bg-gray-200 dark:bg-gray-700/80">
                                        <td colSpan={dates.length + 1} className="sticky left-0 text-left p-1 pl-4 font-semibold text-gray-600 dark:text-gray-300 bg-gray-200 dark:bg-gray-700/80 border-r border-gray-200 dark:border-gray-700">Sector: {groupName}</td>
                                    </tr>
                                )}
                                {people.map(person => {
                                    const expired: string[] = [];
                                    const expiringSoon: string[] = [];
                                    
                                    const today = new Date();
                                    today.setHours(0, 0, 0, 0);

                                    const thirtyDaysFromNow = new Date();
                                    thirtyDaysFromNow.setDate(today.getDate() + 30);
                                    thirtyDaysFromNow.setHours(0, 0, 0, 0);

                                    person.courses?.forEach(pc => {
                                        if (!pc.expiryDate) return;
                                        const expiryDate = new Date(pc.expiryDate + 'T00:00:00');
                                        if (isNaN(expiryDate.getTime())) return;
                                        
                                        const courseName = courses.find(c => c.id === pc.courseId)?.name || 'Curso';

                                        if (expiryDate < today) {
                                            expired.push(`${courseName} (vencido el ${pc.expiryDate})`);
                                        } else if (expiryDate <= thirtyDaysFromNow) {
                                            expiringSoon.push(`${courseName} (vence el ${pc.expiryDate})`);
                                        }
                                    });

                                    const tooltipParts: string[] = [];
                                    if (hideSectorHeaders) {
                                        tooltipParts.push(`Sector: ${getSectorKey(person)}`);
                                    }
                                    if (expired.length > 0) {
                                        tooltipParts.push("❌ CURSOS VENCIDOS:");
                                        expired.forEach(c => tooltipParts.push(`• ${c}`));
                                    }
                                    if (expiringSoon.length > 0) {
                                        if (tooltipParts.length > 0) tooltipParts.push("");
                                        tooltipParts.push("🕒 CURSOS POR VENCER (30 DÍAS):");
                                        expiringSoon.forEach(c => tooltipParts.push(`• ${c}`));
                                    }
                                    
                                    const tooltipText = tooltipParts.length > 0
                                        ? tooltipParts.join('\n')
                                        : "Cursos al día / Vigentes";

                                    const nameColorClass = expired.length > 0
                                        ? 'text-red-600 dark:text-red-400 font-bold'
                                        : expiringSoon.length > 0
                                            ? 'text-yellow-600 dark:text-yellow-500 font-bold'
                                            : 'text-gray-900 dark:text-gray-100';

                                    const isSelected = isReorderMode && selectedPersonId === person.id;
                                    const isDropBefore = isReorderMode && dragOverInfo?.id === person.id && dragOverInfo.position === 'before';
                                    const isDropAfter = isReorderMode && dragOverInfo?.id === person.id && dragOverInfo.position === 'after';
                                    const isDragging = isReorderMode && draggedPersonId === person.id;

                                    const rowHighlightClass = isDropBefore
                                        ? 'shadow-[inset_0_3px_0_0_#3b82f6]'
                                        : isDropAfter
                                            ? 'shadow-[inset_0_-3px_0_0_#3b82f6]'
                                            : '';

                                    const stickyBgClass = isSelected
                                        ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100'
                                        : 'bg-white dark:bg-gray-800 group-hover:bg-gray-50 dark:group-hover:bg-gray-700';

                                    return (
                                        <tr
                                            key={person.id}
                                            className={`group ${isDragging ? 'opacity-40' : ''} ${rowHighlightClass}`}
                                            draggable={isReorderMode}
                                            onDragStart={(e) => handleRowDragStart(e, person.id)}
                                            onDragOver={(e) => handleRowDragOver(e, person.id)}
                                            onDrop={(e) => handleRowDrop(e, person.id)}
                                            onDragEnd={handleRowDragEnd}
                                        >
                                            <td
                                                onClick={() => isReorderMode && handlePersonReorderClick(person.id)}
                                                className={`sticky left-0 ${stickyBgClass} p-2 border-r border-b border-gray-200 dark:border-gray-700 text-left font-medium flex justify-between items-center gap-2 z-10 ${isReorderMode ? 'cursor-pointer select-none' : ''}`}
                                            >
                                                <div className="relative group/tooltip inline-flex items-center gap-2 min-w-0" title={tooltipText}>
                                                    {isReorderMode && (
                                                        <span className={`shrink-0 ${isSelected ? 'text-blue-600 dark:text-blue-300' : 'text-gray-400'}`}>
                                                            <ReorderIcon />
                                                        </span>
                                                    )}
                                                    <span className={`${isSelected ? 'text-blue-700 dark:text-blue-200 font-bold' : nameColorClass} truncate ${isReorderMode ? '' : 'hover:underline cursor-help'}`}>
                                                        {person.lastName}, {person.firstName}
                                                    </span>
                                                    {!isReorderMode && (expired.length > 0 || expiringSoon.length > 0) && (
                                                        <div className="pointer-events-none absolute left-0 bottom-full mb-2 hidden group-hover/tooltip:block bg-gray-900 dark:bg-gray-950 text-white text-[11px] rounded-lg p-3 shadow-xl border border-gray-700/80 z-50 min-w-[260px] max-w-[320px] whitespace-normal font-normal">
                                                            {expired.length > 0 && (
                                                                <div className="mb-2">
                                                                    <div className="text-red-400 font-bold mb-1">🔴 Vencidos:</div>
                                                                    <ul className="list-disc pl-4 space-y-0.5 text-gray-300">
                                                                        {expired.map((c, idx) => <li key={idx}>{c}</li>)}
                                                                    </ul>
                                                                </div>
                                                            )}
                                                            {expiringSoon.length > 0 && (
                                                                <div>
                                                                    <div className="text-yellow-400 font-bold mb-1">🟡 Por Vencer (30d):</div>
                                                                    <ul className="list-disc pl-4 space-y-0.5 text-gray-300">
                                                                        {expiringSoon.map((c, idx) => <li key={idx}>{c}</li>)}
                                                                    </ul>
                                                                </div>
                                                            )}
                                                            <div className="absolute top-full left-4 -mt-1 border-4 border-transparent border-t-gray-900 dark:border-t-gray-950"></div>
                                                        </div>
                                                    )}
                                                </div>
                                                {isReorderMode ? (
                                                    selectedPersonId && selectedPersonId !== person.id ? (
                                                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePlaceRelative(person.id, 'before')}
                                                                className="p-1 rounded bg-blue-100 hover:bg-blue-600 text-blue-700 hover:text-white dark:bg-blue-900/60 dark:hover:bg-blue-600 dark:text-blue-200 transition cursor-pointer"
                                                                title={`Colocar antes de ${person.lastName}, ${person.firstName}`}
                                                            >
                                                                <ArrowUpSmallIcon />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePlaceRelative(person.id, 'after')}
                                                                className="p-1 rounded bg-blue-100 hover:bg-blue-600 text-blue-700 hover:text-white dark:bg-blue-900/60 dark:hover:bg-blue-600 dark:text-blue-200 transition cursor-pointer"
                                                                title={`Colocar después de ${person.lastName}, ${person.firstName}`}
                                                            >
                                                                <ArrowDownSmallIcon />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleNudgePerson(person.id, 'up')}
                                                                className="p-1 rounded bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-200 transition cursor-pointer"
                                                                title="Subir una posición"
                                                            >
                                                                <ArrowUpSmallIcon />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleNudgePerson(person.id, 'down')}
                                                                className="p-1 rounded bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-200 transition cursor-pointer"
                                                                title="Bajar una posición"
                                                            >
                                                                <ArrowDownSmallIcon />
                                                            </button>
                                                        </div>
                                                    )
                                                ) : userRole === 'Admin' && (
                                                    <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                                        <button onClick={() => handleHidePersonnel(person.id)} className="text-gray-400 hover:text-red-500 text-xs cursor-pointer" title="Ocultar del diagrama"><EyeSlashIcon/></button>
                                                        <button onClick={() => handleOpenPersonnelForm(person)} className="text-gray-400 hover:text-blue-500 text-xs cursor-pointer" title="Editar"><PencilIcon/></button>
                                                    </div>
                                                )}
                                            </td>
                                            {dates.map((date, idx) => {
                                                const cell = getCellContent(person, date);
                                                const isMonthStart = idx > 0 && date.getDate() === 1;
                                                return <td key={date.toISOString()} title={cell.title} className={`p-2 border-b border-gray-200 dark:border-gray-700 ${isMonthStart ? 'border-l-2 border-l-blue-500/70 dark:border-l-blue-400/60' : 'border-l border-l-gray-200 dark:border-l-gray-700'} font-bold transition-colors ${cell.style} ${isToday(date) ? 'outline outline-1 outline-red-500 -outline-offset-1' : ''}`}>{cell.text}</td>;
                                            })}
                                        </tr>
                                    );
                                })}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
                {groupedPersonnel.length === 0 && (<div className="p-8 text-center text-gray-500">No se encontró personal con los filtros aplicados.</div>)}
            </div>

            {/* Vista Móvil: Listado de tarjetas de personal con calendario mensual integrado */}
            <div className="lg:hidden flex-grow overflow-y-auto custom-scrollbar space-y-6 pb-6 pr-1">
                {groupedPersonnel.map(([groupName, people]) => (
                    <div key={groupName || '__all__'} className="space-y-3">
                        {!hideSectorHeaders && groupName && (
                            <h2 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider pl-1 border-l-2 border-blue-500 ml-1">
                                Sector: {groupName}
                            </h2>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 px-1">
                            {people.map(person => {
                                const expired: string[] = [];
                                const expiringSoon: string[] = [];
                                
                                const today = new Date();
                                today.setHours(0, 0, 0, 0);

                                const thirtyDaysFromNow = new Date();
                                thirtyDaysFromNow.setDate(today.getDate() + 30);
                                thirtyDaysFromNow.setHours(0, 0, 0, 0);

                                person.courses?.forEach(pc => {
                                    if (!pc.expiryDate) return;
                                    const expiryDate = new Date(pc.expiryDate + 'T00:00:00');
                                    if (isNaN(expiryDate.getTime())) return;
                                    
                                    const courseName = courses.find(c => c.id === pc.courseId)?.name || 'Curso';

                                    if (expiryDate < today) {
                                        expired.push(`${courseName} (vencido el ${pc.expiryDate})`);
                                    } else if (expiryDate <= thirtyDaysFromNow) {
                                        expiringSoon.push(`${courseName} (vence el ${pc.expiryDate})`);
                                    }
                                });

                                const nameColorClass = expired.length > 0
                                    ? 'text-red-600 dark:text-red-400 font-black'
                                    : expiringSoon.length > 0
                                        ? 'text-yellow-600 dark:text-yellow-500 font-bold'
                                        : 'text-gray-900 dark:text-gray-100';

                                return (
                                    <div
                                        key={person.id}
                                        onClick={() => isReorderMode && handlePersonReorderClick(person.id)}
                                        className={`bg-white dark:bg-gray-800 border rounded-xl p-4 shadow-sm hover:shadow-md transition-all space-y-3 ${
                                            isReorderMode && selectedPersonId === person.id
                                                ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-50/40 dark:bg-blue-950/30'
                                                : 'border-gray-200 dark:border-gray-700'
                                        } ${isReorderMode ? 'cursor-pointer select-none' : ''}`}
                                    >
                                        <div className="flex justify-between items-start gap-2">
                                            <div className="min-w-0">
                                                <h3 className={`${nameColorClass} text-sm font-bold truncate`}>
                                                    {person.lastName}, {person.firstName}
                                                </h3>
                                                <p className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">
                                                    {hideSectorHeaders ? `${getSectorKey(person)} · ` : ''}Diagrama: {person.sector === 'Pasante' ? (person.diagramType || '30x30') : (person.diagramType || 'Sin asignar')}
                                                </p>
                                            </div>
                                            {isReorderMode ? (
                                                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                    {selectedPersonId && selectedPersonId !== person.id ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePlaceRelative(person.id, 'before')}
                                                                className="p-1.5 rounded bg-blue-100 hover:bg-blue-600 text-blue-700 hover:text-white dark:bg-blue-900/60 dark:hover:bg-blue-600 dark:text-blue-200 transition cursor-pointer"
                                                                title={`Colocar antes de ${person.lastName}, ${person.firstName}`}
                                                            >
                                                                <ArrowUpSmallIcon />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePlaceRelative(person.id, 'after')}
                                                                className="p-1.5 rounded bg-blue-100 hover:bg-blue-600 text-blue-700 hover:text-white dark:bg-blue-900/60 dark:hover:bg-blue-600 dark:text-blue-200 transition cursor-pointer"
                                                                title={`Colocar después de ${person.lastName}, ${person.firstName}`}
                                                            >
                                                                <ArrowDownSmallIcon />
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleNudgePerson(person.id, 'up')}
                                                                className="p-1.5 rounded bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-200 transition cursor-pointer"
                                                                title="Subir una posición"
                                                            >
                                                                <ArrowUpSmallIcon />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleNudgePerson(person.id, 'down')}
                                                                className="p-1.5 rounded bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-200 transition cursor-pointer"
                                                                title="Bajar una posición"
                                                            >
                                                                <ArrowDownSmallIcon />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            ) : userRole === 'Admin' && (
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <button onClick={() => handleHidePersonnel(person.id)} className="text-gray-400 hover:text-red-500 p-1.5 text-sm cursor-pointer rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors" title="Ocultar del diagrama"><EyeSlashIcon/></button>
                                                    <button onClick={() => handleOpenPersonnelForm(person)} className="text-gray-400 hover:text-blue-500 p-1.5 text-sm cursor-pointer rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors" title="Editar"><PencilIcon/></button>
                                                </div>
                                            )}
                                        </div>

                                        {/* Estado de Capacitaciones y Cursos (Mobile Friendly) */}
                                        {(expired.length > 0 || expiringSoon.length > 0) && (
                                            <div className="text-[10px] p-2 bg-red-50/50 dark:bg-red-950/10 border border-red-100/40 dark:border-red-900/20 rounded-lg space-y-1.5">
                                                {expired.length > 0 && (
                                                    <div>
                                                        <div className="text-red-600 dark:text-red-400 font-bold flex items-center gap-1">
                                                            <span>🔴 Cursos vencidos ({expired.length}):</span>
                                                        </div>
                                                        <ul className="list-disc pl-4 space-y-0.5 text-gray-500 dark:text-gray-400">
                                                            {expired.map((c, i) => <li key={i}>{c}</li>)}
                                                        </ul>
                                                    </div>
                                                )}
                                                {expiringSoon.length > 0 && (
                                                    <div>
                                                        <div className="text-yellow-600 dark:text-yellow-500 font-bold flex items-center gap-1">
                                                            <span>🟡 Cursos por vencer ({expiringSoon.length}):</span>
                                                        </div>
                                                        <ul className="list-disc pl-4 space-y-0.5 text-gray-500 dark:text-gray-400">
                                                            {expiringSoon.map((c, i) => <li key={i}>{c}</li>)}
                                                        </ul>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* Calendario Estilo Cuadrícula de 7 Columnas */}
                                        <div className="pt-1">
                                            <div className="grid grid-cols-7 gap-1 text-center text-[9px] font-extrabold text-gray-400 dark:text-gray-500 uppercase mb-1">
                                                <div>Lun</div>
                                                <div>Mar</div>
                                                <div>Mié</div>
                                                <div>Jue</div>
                                                <div>Vie</div>
                                                <div>Sáb</div>
                                                <div>Dom</div>
                                            </div>
                                            <div className="grid grid-cols-7 gap-1">
                                                {gridDays.map((day, dIdx) => {
                                                    if (day.isPadding) {
                                                        return <div key={`pad-${dIdx}`} className="aspect-square bg-gray-50/40 dark:bg-gray-800/20 rounded-lg"></div>;
                                                    }

                                                    const cell = getCellContent(person, day.date);
                                                    const dayIsToday = isToday(day.date);

                                                    return (
                                                        <div 
                                                            key={day.date.toISOString()}
                                                            title={`${day.date.toLocaleDateString('es-ES')}: ${cell.title}`}
                                                            className={`aspect-square flex flex-col items-center justify-center rounded-lg font-bold relative transition-colors ${cell.style} ${dayIsToday ? 'outline outline-2 outline-red-500 z-10' : ''}`}
                                                        >
                                                            <span className="text-[10px] md:text-sm">{day.dayNum}</span>
                                                            {cell.text && (
                                                                <span className="text-[8px] absolute bottom-0.5 font-extrabold opacity-95">{cell.text}</span>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
                {groupedPersonnel.length === 0 && (
                    <div className="p-8 text-center text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-805 rounded-xl border border-gray-200 dark:border-gray-700/50">
                        No se encontró personal con los filtros aplicados.
                    </div>
                )}
            </div>
            
            <Modal isOpen={isHiddenModalOpen} onClose={() => setIsHiddenModalOpen(false)}>
                <div className="bg-white dark:bg-gray-800 p-6 rounded-xl shadow-md w-full max-w-lg max-h-[80vh] flex flex-col">
                    <h2 className="text-xl font-bold mb-4 text-gray-800 dark:text-gray-100">Personal Oculto</h2>
                    <div className="flex-grow overflow-y-auto custom-scrollbar pr-2">
                        {hiddenPersonnelList.length > 0 ? (
                            <ul className="space-y-2">
                                {hiddenPersonnelList.map(person => (
                                    <li key={person.id} className="flex justify-between items-center bg-gray-100 dark:bg-gray-700 p-2 rounded-md">
                                        <span className="font-medium">{person.lastName}, {person.firstName}</span>
                                        <button 
                                            onClick={() => handleUnhidePersonnel(person.id)}
                                            className="text-green-600 dark:text-green-400 hover:text-green-800 dark:hover:text-green-300 flex items-center gap-1 text-sm font-semibold"
                                            title="Volver a mostrar en el diagrama"
                                        >
                                            <EyeIcon /> Mostrar
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-gray-500 dark:text-gray-400">No hay personal oculto.</p>
                        )}
                    </div>
                    <div className="mt-6 flex justify-end">
                        <button onClick={() => setIsHiddenModalOpen(false)} className="bg-gray-500 text-white py-2 px-6 rounded-lg hover:bg-gray-600 transition">Cerrar</button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
export default DiagramaView;