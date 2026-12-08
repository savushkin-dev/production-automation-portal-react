import {Navigation} from "../components/Navigation";
import {LeftNavigation} from "../components/leftNavigation/LeftNavigation";
import React, {useContext, useState, useRef, useCallback, useEffect} from "react";
import {ModalNotifyError} from "../components/modal/ModalNotifyError";
import {observer} from 'mobx-react-lite';
import {ModalNotify} from "../components/modal/ModalNotify";
import {useNavigate} from "react-router-dom";
import {Context} from "../index";
import moment from 'moment';
import 'moment/locale/ru';

import {
    DndContext,
    DragOverlay,
    PointerSensor,
    TouchSensor,
    useSensor,
    useSensors,
    useDraggable,
    useDroppable,
} from "@dnd-kit/core";
import {CSS} from "@dnd-kit/utilities";
import {BlueButton} from "../components/reportsConstruct/buttons/BlueButton";
import AsyncSelect from "react-select/async";
import {CustomStyle, CustomStyleMaterialSelect, CustomStyleWithoutRounded} from "../data/styleForSelect";
import Select from "react-select";
import EmployeeService from "../services/EmployeeService";

// ─────────────────────────────────────────────
// Хук drag-to-scroll
// ─────────────────────────────────────────────
function useDragScroll() {
    const ref = useRef(null);
    const drag = useRef({isDown: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0, moved: false});

    const onMouseDown = useCallback((e) => {
        if (e.button !== 0) return;
        const el = ref.current;
        if (!el) return;
        if (e.target.closest('[data-no-drag-scroll]')) return;

        drag.current = {
            isDown: true,
            startX: e.pageX,
            startY: e.pageY,
            scrollLeft: el.scrollLeft,
            scrollTop: el.scrollTop,
            moved: false,
        };
        el.style.cursor = 'grabbing';
        el.style.userSelect = 'none';

        const onMove = (ev) => {
            if (!drag.current.isDown) return;
            const dx = ev.pageX - drag.current.startX;
            const dy = ev.pageY - drag.current.startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.current.moved = true;
            el.scrollLeft = drag.current.scrollLeft - dx;
            el.scrollTop = drag.current.scrollTop - dy;
        };

        const onUp = () => {
            drag.current.isDown = false;
            el.style.cursor = '';
            el.style.userSelect = '';
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, []);

    const onClickCapture = useCallback((e) => {
        if (drag.current.moved) {
            e.stopPropagation();
            e.preventDefault();
            drag.current.moved = false;
        }
    }, []);

    return {ref, onMouseDown, onClickCapture};
}

// ─────────────────────────────────────────────
// Справочники оформления (только внешний вид, ключи — значения бэкенда)
// ─────────────────────────────────────────────
const SHIFT_TYPE_STYLES = {
    DAY: {code: 'Д', color: 'bg-yellow-100 text-yellow-700 border-yellow-400', dot: 'bg-yellow-400', cell: 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'},
    NIGHT: {code: 'Н', color: 'bg-zinc-200 text-zinc-700 border-zinc-400', dot: 'bg-indigo-400', cell: 'bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100'},
    'Б': {code: 'Б', color: 'bg-rose-100 text-rose-700 border-rose-300'},
    'О': {code: 'О', color: 'bg-sky-100 text-sky-700 border-sky-300'},
    'А': {code: 'А', color: 'bg-amber-100 text-amber-700 border-amber-300'},
    'ож': {code: 'ож', color: 'bg-indigo-100 text-indigo-700 border-indigo-300'},
};

const ABSENCE_LABELS = {
    'Б': 'Больничный',
    'О': 'Отпуск',
    'А': 'Неявка',
    'ож': 'Другое отсутствие',
};

const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const getShiftTypes = (shifts) => {
    const types = {};
    (shifts || []).forEach(s => {
        const style = SHIFT_TYPE_STYLES[s.type] || {code: s.type, color: 'bg-gray-100 text-gray-700 border-gray-300', dot: 'bg-gray-400', cell: ''};
        const label = s.type === 'DAY' ? 'Дневная' : s.type === 'NIGHT' ? 'Ночная' : s.type;
        types[s.type] = {
            ...style,
            label: `${label} ${s.start ? s.start.slice(0, 5) : ''}–${s.end ? s.end.slice(0, 5) : ''}`,
        };
    });
    return types;
};

const initialsOf = (fullName) => (fullName || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

// ─────────────────────────────────────────────
// Генерация опций для выбора месяца
// ─────────────────────────────────────────────
const generateMonthOptionsGrouped = (startYear = 2025, endYear = 2027) => {
    const groupedOptions = [];
    for (let year = startYear; year <= endYear; year++) {
        const yearOptions = [];
        for (let month = 0; month < 12; month++) {
            const date = moment({year, month});
            yearOptions.push({
                value: date.format('YYYY-MM'),
                label: date.format('MMMM YYYY'),
                shortLabel: date.format('MMMM'),
            });
        }
        groupedOptions.push({label: `${year} год`, options: yearOptions});
    }
    return groupedOptions;
};

const MONTH_OPTIONS_GROUPED = generateMonthOptionsGrouped(2025, 2027);

const findSelectedMonth = (groupedOptions, selectedValue) => {
    for (const group of groupedOptions) {
        const found = group.options.find(opt => opt.value === selectedValue);
        if (found) return found;
    }
    return null;
};

const selectStylesSmall = {
    ...CustomStyleMaterialSelect,
    container: (base) => ({...base, width: 150}),
};

// ─────────────────────────────────────────────
// Ячейка смены (вид «по линиям»)
// ─────────────────────────────────────────────
function ShiftCell({cellData, shiftType, selected, onClick}) {
    const isDay = shiftType === 'DAY';
    const style = SHIFT_TYPE_STYLES[shiftType] || {};

    if (!cellData) {
        return (
            <button
                onClick={onClick}
                className="w-full h-[30px] rounded border border-dashed border-gray-300 text-[11px] text-gray-400 hover:border-blue-400 hover:text-blue-600 transition-colors flex items-center justify-center gap-1"
            >
                <i className="fa-solid fa-plus text-[8px]"></i> {isDay ? 'Д' : 'Н'}
            </button>
        );
    }

    const missing = (cellData.staffCount || 0) - (cellData.employeeIds || []).length;

    return (
        <button
            onClick={onClick}
            className={`w-full h-[30px] rounded border text-[11px] font-medium px-1.5 flex items-center justify-between gap-1 transition-colors
                ${style.cell || 'bg-gray-50 border-gray-200'}
                ${selected ? 'ring-2 ring-blue-500 border-blue-400' : ''}`}
            title={`${cellData.crewName} · людей ${cellData.employeeIds.length}/${cellData.staffCount}${cellData.pinned ? ' · закреплена' : ''}`}
        >
            <span className="truncate">{cellData.crewName}</span>
            <span className="flex items-center gap-1 shrink-0">
                <span className={missing > 0 ? 'text-rose-600' : 'opacity-60'}>
                    {cellData.employeeIds.length}/{cellData.staffCount}
                </span>
                {cellData.pinned && <i className="fa-solid fa-lock text-[9px] text-gray-500"></i>}
            </span>
        </button>
    );
}

// ─────────────────────────────────────────────
// Ячейка сотрудника (вид «по сотрудникам»)
// ─────────────────────────────────────────────
function EmployeeDayCell({code, shiftTypes, selected, onClick, onContextMenu}) {
    const t = code ? shiftTypes[code] : null;
    const label = code === 'DAY' ? 'Д' : code === 'NIGHT' ? 'Н' : (t ? t.code : 'В');
    const color = t ? t.color : 'bg-slate-50 text-slate-400 border-slate-200';

    return (
        <button
            onClick={onClick}
            onContextMenu={onContextMenu}
            className={`w-full h-[26px] rounded border text-[11px] font-semibold flex items-center justify-center transition-colors ${color}
                ${selected ? 'ring-2 ring-blue-500 border-blue-400' : ''}`}
        >
            {label}
        </button>
    );
}

// ─────────────────────────────────────────────
// Панель: подробности смены
// ─────────────────────────────────────────────
function ShiftDetailsPanel({line, dayIdx, month, cellData, shiftType, shifts, brigades, employeesById, busy,
                               onClose, onTogglePinned, onDelete, onChangeCrew, onRemoveEmployee, onReplaceEmployee}) {
    const [newCrewId, setNewCrewId] = useState(null);
    useEffect(() => setNewCrewId(null), [cellData && cellData.id]);

    if (!cellData) return null;

    const shiftInfo = (shifts || []).find(s => s.type === shiftType);
    const dateStr = `${month}-${String(dayIdx + 1).padStart(2, '0')}`;
    const dateLabel = moment(dateStr).format('DD.MM.YYYY, dd');
    const label = shiftType === 'DAY' ? 'Дневная' : shiftType === 'NIGHT' ? 'Ночная' : shiftType;
    const timeLabel = shiftInfo ? `${shiftInfo.start.slice(0, 5)}–${shiftInfo.end.slice(0, 5)}` : '';

    const crew = brigades.find(b => b.id === cellData.crewId);
    const people = cellData.employeeIds.map(id => employeesById[id]).filter(Boolean);
    const unavailable = cellData.unavailableEmployeeIds.map(id => employeesById[id]).filter(Boolean);
    const candidates = (crew ? crew.employees : []).filter(e => !cellData.employeeIds.includes(e.id));

    const dot = (SHIFT_TYPE_STYLES[shiftType] || {}).dot || 'bg-gray-400';

    return (
        <div className="w-[380px] shrink-0 border-l border-gray-200 bg-white h-full overflow-y-auto" data-no-drag-scroll>
            <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-gray-100 text-xs font-medium">
                            <span className={`w-2.5 h-2.5 rounded-full ${dot}`}></span>
                            {label} {timeLabel}
                        </span>
                        <span className="text-xs text-gray-500">{dateLabel}</span>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 p-1">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div className="mt-2 text-lg font-semibold">{line ? line.name : ''}</div>
                <div className="text-sm text-gray-500">Бригада {cellData.crewName} · {line ? line.id : ''}</div>

                <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Людей</div>
                        <div className={`text-lg font-bold ${people.length < (cellData.staffCount || 0) ? 'text-rose-600' : ''}`}>
                            {people.length} / {cellData.staffCount}
                        </div>
                    </div>
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Часы</div>
                        <div className="text-lg font-bold">{cellData.hours}</div>
                        <div className="text-[9px] text-gray-400">{timeLabel}</div>
                    </div>
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Закреплена</div>
                        <div className="text-lg font-bold">{cellData.pinned ? 'Да' : 'Нет'}</div>
                    </div>
                </div>

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Бригада</div>
                <div className="mt-1.5 flex items-center gap-2">
                    <Select
                        className="flex-1 text-sm"
                        placeholder="Выберите бригаду..."
                        value={newCrewId ? {value: newCrewId, label: (brigades.find(b => b.id === newCrewId) || {}).name} : null}
                        onChange={(o) => setNewCrewId(o ? o.value : null)}
                        options={brigades.map(b => ({value: b.id, label: b.name}))}
                        styles={selectStylesSmall}
                        isSearchable={true}
                        noOptionsMessage={() => "Ничего не найдено"}
                    />
                    <button
                        disabled={!newCrewId || busy || cellData.pinned}
                        onClick={() => onChangeCrew(newCrewId)}
                        className="px-3 h-[34px] rounded-md border border-gray-300 text-sm font-medium hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Сменить
                    </button>
                </div>
                {cellData.pinned && (
                    <div className="mt-1 text-[11px] text-gray-400">Закреплённую смену нельзя перенести или удалить. Людей менять можно.</div>
                )}

                <div className="mt-3 flex items-center gap-2">
                    <button
                        disabled={busy}
                        onClick={onTogglePinned}
                        className="px-3 h-[34px] rounded-md border border-gray-300 text-sm font-medium hover:bg-gray-50 disabled:opacity-40"
                    >
                        <i className={`fa-solid ${cellData.pinned ? 'fa-lock-open' : 'fa-lock'} mr-1.5 text-gray-500`}></i>
                        {cellData.pinned ? 'Открепить' : 'Закрепить'}
                    </button>
                    <button
                        disabled={busy || cellData.pinned}
                        onClick={onDelete}
                        className="px-3 h-[34px] rounded-md border border-rose-200 text-rose-600 text-sm font-medium hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <i className="fa-regular fa-trash-can mr-1.5"></i>
                        Удалить смену
                    </button>
                </div>

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                    Люди смены ({people.length} из {cellData.staffCount})
                </div>
                <div className="mt-1 text-[11px] text-gray-400">
                    Изменения касаются только этой смены, не бригады.
                </div>

                <div className="mt-2">
                    {people.map(emp => (
                        <div key={emp.id} className="flex items-center gap-2 py-2 border-b border-gray-100">
                            <div className="w-8 h-8 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-[10px] font-bold text-gray-600 shrink-0">
                                {initialsOf(emp.fullName)}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="text-[13px] font-medium truncate">{emp.fullName}</div>
                                <div className="text-[10px] text-gray-400">бригада</div>
                            </div>
                            <Select
                                className="w-[120px] text-xs"
                                placeholder="Заменить..."
                                onChange={(o) => {
                                    if (o) onReplaceEmployee(emp.id, o.value);
                                }}
                                options={candidates.map(c => ({value: c.id, label: c.fullName}))}
                                styles={selectStylesSmall}
                                isSearchable={true}
                                noOptionsMessage={() => "Нет кандидатов"}
                            />
                            <button
                                disabled={busy}
                                onClick={() => onRemoveEmployee(emp.id)}
                                title="Снять со смены"
                                className="w-8 h-8 rounded-md border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-40 shrink-0"
                            >
                                <i className="fa-solid fa-user-minus text-xs"></i>
                            </button>
                        </div>
                    ))}
                    {people.length === 0 && (
                        <div className="text-xs text-gray-400 py-2">В смене нет людей.</div>
                    )}
                </div>

                {unavailable.length > 0 && (
                    <>
                        <div className="mt-4 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Недоступны в этот день</div>
                        <div className="mt-1">
                            {unavailable.map(emp => (
                                <div key={emp.id} className="flex items-center gap-2 py-1.5 text-[13px] text-gray-500">
                                    <i className="fa-solid fa-user-slash text-rose-400 text-xs"></i>
                                    {emp.fullName}
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// Панель: подробности сотрудника
// ─────────────────────────────────────────────
function EmployeeDetailsPanel({employee, month, brigades, planRow, shifts, busy,
                                  onClose, onMoveCrew}) {
    const [newCrewId, setNewCrewId] = useState(null);
    const [fromDate, setFromDate] = useState('');
    useEffect(() => {
        setNewCrewId(null);
        setFromDate('');
    }, [employee && employee.id]);

    if (!employee) return null;

    const crew = brigades.find(b => b.id === employee.crewId);
    const shiftsHours = {};
    (shifts || []).forEach(s => {
        shiftsHours[s.type] = s.hours;
    });

    const shiftCount = planRow ? planRow.filter(v => v === 'DAY' || v === 'NIGHT').length : 0;
    const dayCount = planRow ? planRow.filter(v => v === 'DAY').length : 0;
    const nightCount = planRow ? planRow.filter(v => v === 'NIGHT').length : 0;
    const hours = planRow
        ? planRow.reduce((sum, v) => sum + (shiftsHours[v] || 0), 0)
        : 0;

    return (
        <div className="w-[380px] shrink-0 border-l border-gray-200 bg-white h-full overflow-y-auto" data-no-drag-scroll>
            <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-xs font-bold text-gray-600">
                            {initialsOf(employee.fullName)}
                        </div>
                        <div>
                            <div className="text-sm font-semibold uppercase leading-tight">{employee.fullName}</div>
                            <div className="text-xs text-gray-500">Таб. № {employee.id} · бригада {crew ? crew.name : '—'}</div>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 p-1">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div className="mt-4 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                    Время за {moment(month + '-01', 'YYYY-MM-DD').format('MMMM YYYY')}
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Смены</div>
                        <div className="text-lg font-bold">{shiftCount}</div>
                        <div className="text-[9px] text-gray-400">{dayCount}Д / {nightCount}Н</div>
                    </div>
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Часы</div>
                        <div className="text-lg font-bold">{hours}</div>
                        <div className="text-[9px] text-gray-400">по времени смен</div>
                    </div>
                    <div className="border border-gray-200 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-500">Нарушения отдыха</div>
                        <div className="text-lg font-bold">0</div>
                    </div>
                </div>

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Бригада</div>
                <div className="mt-1.5 text-sm">
                    С {moment(month + '-01', 'YYYY-MM-DD').format('DD.MM.YYYY')}: {crew ? crew.name : '—'}
                </div>
                {(employee.absences && employee.absences.length > 0) && null}

                <div className="mt-3 flex items-end gap-2">
                    <div className="text-[11px] text-gray-500 mb-2">Перевести в бригаду</div>
                </div>
                <div className="flex items-center gap-2">
                    <Select
                        className="flex-1 text-sm"
                        placeholder="Бригада..."
                        value={newCrewId ? {value: newCrewId, label: (brigades.find(b => b.id === newCrewId) || {}).name} : null}
                        onChange={(o) => setNewCrewId(o ? o.value : null)}
                        options={brigades.map(b => ({value: b.id, label: b.name}))}
                        styles={selectStylesSmall}
                        isSearchable={true}
                        noOptionsMessage={() => "Ничего не найдено"}
                    />
                    <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                        placeholder="дд.мм.гггг"
                        className="h-[34px] px-2 border border-gray-300 rounded-md text-sm w-[130px]"
                        title="С даты (пусто — весь месяц)"
                    />
                    <button
                        disabled={!newCrewId || busy}
                        onClick={() => onMoveCrew(newCrewId, fromDate || null)}
                        className="px-3 h-[34px] rounded-md bg-gray-800 text-white text-sm font-medium hover:bg-gray-700 disabled:opacity-40"
                    >
                        Перевести
                    </button>
                </div>
                <div className="mt-1 text-[11px] text-gray-400">С даты (пусто — весь месяц)</div>

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Отсутствия</div>
                {(!employee.absences || employee.absences.length === 0) ? (
                    <>
                        <div className="mt-1.5 text-sm text-gray-600">Отсутствий нет.</div>
                        <div className="mt-1 text-[11px] text-gray-400">
                            Отсутствия берутся из табеля. Чтобы изменить, исправьте табель и нажмите «Обновить из табеля».
                        </div>
                    </>
                ) : (
                    <div className="mt-1.5">
                        {employee.absences.map(a => (
                            <div key={a.id} className="flex items-center gap-2 py-1.5 text-sm">
                                <span className={`w-6 h-6 rounded border flex items-center justify-center text-[10px] font-bold ${(SHIFT_TYPE_STYLES[a.code] || {}).color || 'bg-gray-100 border-gray-300'}`}>
                                    {a.code}
                                </span>
                                <span>{moment(a.from).format('DD.MM.YYYY')} — {moment(a.to).format('DD.MM.YYYY')}</span>
                                <span className="text-gray-400 text-xs">{ABSENCE_LABELS[a.code] || a.type}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// Основная страница
// ─────────────────────────────────────────────

function EmployeePlanningPage() {
    const {store} = useContext(Context);
    const navigate = useNavigate();

    const [isModalError, setIsModalError] = useState(false);
    const [isModalNotify, setIsModalNotify] = useState(false);
    const [modalMessage, setModalMessage] = useState("");
    const [viewMode, setViewMode] = useState('lines');

    const [loading, setLoading] = useState({isLoading: false, message: "Загрузка..."});

    const [lines, setLines] = useState([]);
    const [brigades, setBrigades] = useState([]);
    const [employeesById, setEmployeesById] = useState({});
    const [shifts, setShifts] = useState([]);
    const [planByLine, setPlanByLine] = useState({});
    const [planByEmp, setPlanByEmp] = useState({});
    const [warnings, setWarnings] = useState([]);

    const [selectedShift, setSelectedShift] = useState(null);   // {lineId, dayIdx, type}
    const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);

    const {ref: scrollRef, onMouseDown: onScrollMouseDown, onClickCapture: onScrollClickCapture} = useDragScroll();

    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(TouchSensor, {activationConstraint: {delay: 150, tolerance: 5}})
    );

    const [selectedMonth, setSelectedMonth] = useState(null);
    const [isInitLoading, setIsInitLoading] = useState(false);

    const allEmployees = brigades.flatMap(b => b.employees);
    const daysInMonth = selectedMonth ? EmployeeService.daysInMonth(selectedMonth) : 31;
    const shiftTypes = getShiftTypes(shifts);

    useEffect(() => {
        loadSchedule();
    }, []);

    async function loadSchedule(showLoading = true) {
        if (showLoading) setLoading({isLoading: true, message: "Загрузка графика бригад..."});
        try {
            const [scheduleRes, rotationRes] = await Promise.all([
                EmployeeService.getSchedule(),
                EmployeeService.getRotation(),
            ]);
            const schedule = scheduleRes.data;

            setSelectedMonth(schedule.month);
            setLines(EmployeeService.parseLines(schedule));
            setBrigades(EmployeeService.parseBrigades(schedule));
            setEmployeesById(EmployeeService.parseEmployeeMap(schedule));
            setShifts(EmployeeService.parseShifts(schedule));
            setPlanByLine(EmployeeService.parseLinePlan(schedule));
            setPlanByEmp(EmployeeService.parseEmployeePlan(schedule));
            setWarnings(rotationRes.data.warnings || []);
        } catch (e) {
            setModalMessage(e.response?.data?.message || e.message || "Не удалось загрузить график");
            setIsModalError(true);
        } finally {
            if (showLoading) setLoading({isLoading: false, message: ""});
        }
    }

    async function handleInit() {
        if (!selectedMonth) {
            setModalMessage("Сначала выберите месяц в списке");
            setIsModalError(true);
            return;
        }
        setIsInitLoading(true);
        setLoading({isLoading: true, message: "Формируем график на " + selectedMonth + "..."});
        try {
            await EmployeeService.init(selectedMonth, true);
            await loadSchedule(false);
            setModalMessage("График на " + selectedMonth + " сформирован");
            setIsModalNotify(true);
        } catch (e) {
            setModalMessage(e.response?.data?.message || e.message || "Не удалось сформировать график");
            setIsModalError(true);
        } finally {
            setLoading({isLoading: false, message: ""});
            setIsInitLoading(false);
        }
    }

    /** Общая обёртка мутаций: вызов → перечитываем график → уведомление/ошибка */
    async function runMutation(fn, successMsg) {
        setLoading({isLoading: true, message: "Сохранение..."});
        try {
            await fn();
            await loadSchedule(false);
            if (successMsg) {
                setModalMessage(successMsg);
                setIsModalNotify(true);
            }
        } catch (e) {
            setModalMessage(e.response?.data?.message || e.message || "Ошибка операции");
            setIsModalError(true);
        } finally {
            setLoading({isLoading: false, message: ""});
        }
    }

    const dateOfDay = (dayIdx) => `${selectedMonth}-${String(dayIdx + 1).padStart(2, '0')}`;

    // Обработчики панели смены
    const handleTogglePinned = () => runMutation(
        () => EmployeeService.setCrewShiftPinned(selectedShiftLineCell.id, !selectedShiftLineCell.pinned),
        selectedShiftLineCell.pinned ? "Смена откреплена" : "Смена закреплена"
    );
    const handleDeleteShift = () => runMutation(
        () => EmployeeService.removeCrewShift(selectedShiftLineCell.id),
        "Смена удалена"
    );
    const handleChangeCrew = (crewId) => runMutation(
        () => EmployeeService.moveCrewShift(selectedShiftLineCell.id, {
            lineId: selectedShift.lineId,
            date: dateOfDay(selectedShift.dayIdx),
            type: selectedShift.type,
            crewId,
        }),
        "Бригада смены обновлена"
    );
    const handleRemoveEmployee = (empId) => runMutation(
        () => EmployeeService.removeEmployeeFromShift(selectedShiftLineCell.id, empId),
        "Сотрудник снят со смены"
    );
    const handleReplaceEmployee = (empId, subId) => runMutation(
        () => EmployeeService.replaceEmployee(selectedShiftLineCell.id, empId, subId),
        "Сотрудник заменён"
    );

    // Обработчики панели сотрудника
    const handleMoveCrew = (crewId, from) => runMutation(
        () => EmployeeService.moveEmployee(selectedEmployeeId, crewId, from),
        "Сотрудник переведён в другую бригаду"
    );

    const selectShift = (lineId, dayIdx, type) => {
        setSelectedEmployeeId(null);
        setSelectedShift({lineId, dayIdx, type});
    };

    const selectEmployee = (empId) => {
        setSelectedShift(null);
        setSelectedEmployeeId(empId);
    };

    const selectedShiftLineCell = selectedShift
        ? (planByLine[selectedShift.lineId] || [])[selectedShift.dayIdx]?.[selectedShift.type]
        : null;
    const selectedShiftLine = selectedShift ? lines.find(l => l.id === selectedShift.lineId) : null;
    const selectedEmployee = selectedEmployeeId
        ? allEmployees.find(e => e.id === selectedEmployeeId)
        : null;

    // ── Легенда (как на скрине) ──
    const renderLegend = () => (
        <div className="flex items-center gap-4 px-4 py-2 text-xs text-gray-600 border-b border-gray-200 bg-white flex-wrap">
            {(shifts || []).map(s => {
                const st = SHIFT_TYPE_STYLES[s.type] || {};
                return (
                    <span key={s.type} className="flex items-center gap-1.5">
                        <span className={`w-3 h-3 rounded-full ${st.dot || 'bg-gray-400'}`}></span>
                        {s.type === 'DAY' ? 'Дневная' : s.type === 'NIGHT' ? 'Ночная' : s.type} {s.start.slice(0, 5)}–{s.end.slice(0, 5)}
                    </span>
                );
            })}
            <span className="flex items-center gap-1.5">
                <i className="fa-solid fa-lock text-gray-500"></i> закреплена
            </span>
            <span className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded border border-rose-300 bg-rose-50 text-rose-600 font-medium">5/6</span>
                не хватает людей
            </span>
            <span className="flex items-center gap-1.5 text-gray-400">
                <span className="w-4 h-4 rounded border border-dashed border-gray-300 inline-block"></span>
                нет бригады
            </span>
            <span className="ml-auto text-gray-400">
                Нажмите на смену — подробности. Клик по ячейке сотрудника — подробности по нему.
            </span>
        </div>
    );

    // ── Рендер: По линиям ──
    const renderLinesView = () => (
        <table className="border-separate border-spacing-0 text-center w-full min-w-max">
            <thead className="sticky top-0 z-20 bg-white">
            <tr>
                <th rowSpan={2}
                    className="sticky left-0 z-40 bg-white p-2 text-left border-r border-b font-semibold text-sm text-gray-600 w-[140px] min-w-[140px]">
                    Линия
                </th>
                {Array.from({length: daysInMonth}).map((_, i) => {
                    const [y, m] = selectedMonth ? selectedMonth.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
                    const date = new Date(y, m - 1, i + 1);
                    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                    // Сводка по дню: людей / требуется, обе смены
                    let people = 0, staff = 0;
                    lines.forEach(line => {
                        const cell = planByLine[line.id]?.[i];
                        if (cell) {
                            [cell.DAY, cell.NIGHT].forEach(c => {
                                if (c) {
                                    people += c.employeeIds.length;
                                    staff += c.staffCount || 0;
                                }
                            });
                        }
                    });
                    return (
                        <th key={i} colSpan={2}
                            className={`p-1 border-r border-b text-xs font-medium min-w-[104px] w-[104px] ${isWeekend ? 'bg-gray-100 text-gray-800' : 'bg-white text-gray-500'}`}>
                            {String(i + 1).padStart(2, '0')} {WEEKDAYS_SHORT[date.getDay()]}
                            <div className="text-[9px] font-normal opacity-60">
                                {people}/{staff}
                            </div>
                        </th>
                    );
                })}
            </tr>
            </thead>
            <tbody>
            {lines.map(line => (
                <tr key={line.id}>
                    <td className="sticky left-0 z-30 bg-white px-2 py-1.5 border-r border-b border-gray-200 whitespace-nowrap text-left">
                        <div className="text-[13px] font-semibold text-gray-700">{line.name}</div>
                        <div className="text-[10px] text-gray-400">{line.id}</div>
                    </td>
                    {Array.from({length: daysInMonth}).map((_, dayIdx) => {
                        const dayData = planByLine[line.id]?.[dayIdx] || {DAY: null, NIGHT: null};
                        return (
                            <React.Fragment key={dayIdx}>
                                <td className="p-[2px] border-b border-gray-100 align-top min-w-[104px] w-[104px]">
                                    <ShiftCell
                                        cellData={dayData.DAY}
                                        shiftType="DAY"
                                        selected={selectedShift && selectedShift.lineId === line.id && selectedShift.dayIdx === dayIdx && selectedShift.type === 'DAY'}
                                        onClick={() => selectShift(line.id, dayIdx, 'DAY')}
                                    />
                                </td>
                                <td className="p-[2px] border-r border-b border-gray-100 align-top min-w-[104px] w-[104px]">
                                    <ShiftCell
                                        cellData={dayData.NIGHT}
                                        shiftType="NIGHT"
                                        selected={selectedShift && selectedShift.lineId === line.id && selectedShift.dayIdx === dayIdx && selectedShift.type === 'NIGHT'}
                                        onClick={() => selectShift(line.id, dayIdx, 'NIGHT')}
                                    />
                                </td>
                            </React.Fragment>
                        );
                    })}
                </tr>
            ))}
            </tbody>
        </table>
    );

    // ── Рендер: По сотрудникам ──
    const renderEmployeesView = () => (
        <table className="border-separate border-spacing-0 text-center w-full min-w-max">
            <thead className="sticky top-0 z-20 bg-white">
            <tr>
                <th className="sticky left-0 z-40 bg-white p-2 border-r border-b border-gray-300 font-semibold text-left text-sm text-gray-600 w-[220px] min-w-[220px]">
                    Сотрудник
                </th>
                {Array.from({length: daysInMonth}).map((_, i) => {
                    const [y, m] = selectedMonth ? selectedMonth.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
                    const date = new Date(y, m - 1, i + 1);
                    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                    return (
                        <th key={i}
                            className={`p-1 border-r border-b border-gray-300 text-[11px] font-medium min-w-[32px] w-[32px] ${isWeekend ? 'text-rose-500 bg-white' : 'text-gray-500 bg-white'}`}>
                            {String(i + 1).padStart(2, '0')}
                            <div className="text-[9px] font-normal opacity-70">{WEEKDAYS_SHORT[date.getDay()]}</div>
                        </th>
                    );
                })}
            </tr>
            </thead>
            <tbody>
            {brigades.map(crew => (
                <React.Fragment key={crew.id}>
                    <tr>
                        <td colSpan={daysInMonth + 1}
                            className="sticky left-0 z-10 bg-indigo-50/70 px-2 py-1 text-left text-[11px] font-semibold text-indigo-900 border-y border-indigo-100">
                            {crew.name} · {lines.find(l => l.id === crew.lineId)?.name} · {crew.employees.length} сотрудников
                        </td>
                    </tr>
                    {crew.employees.map(emp => {
                        const row = planByEmp[emp.id] || [];
                        const shiftCount = row.filter(v => v === 'DAY' || v === 'NIGHT').length;
                        return (
                            <tr key={emp.id} className="bg-white">
                                <td
                                    onClick={() => selectEmployee(emp.id)}
                                    className={`sticky left-0 z-10 px-2 py-1 border-r border-b border-gray-200 text-left cursor-pointer transition-colors
                                        ${selectedEmployeeId === emp.id ? 'bg-blue-50' : 'bg-white hover:bg-gray-50'}`}
                                >
                                    <div className="text-[12px] font-medium text-gray-800 truncate w-[210px]">{emp.fullName}</div>
                                    <div className="text-[10px] text-gray-400">таб. № {emp.id} · {shiftCount} смен</div>
                                </td>
                                {Array.from({length: daysInMonth}).map((_, dayIdx) => (
                                    <td key={dayIdx} className="p-[1px] border-b border-gray-100 min-w-[32px] w-[32px]">
                                        <EmployeeDayCell
                                            code={row[dayIdx] || ''}
                                            shiftTypes={shiftTypes}
                                            selected={selectedEmployeeId === emp.id}
                                            onClick={() => selectEmployee(emp.id)}
                                            onContextMenu={(e) => e.preventDefault()}
                                        />
                                    </td>
                                ))}
                            </tr>
                        );
                    })}
                </React.Fragment>
            ))}
            </tbody>
        </table>
    );

    return (
        <>
            <Navigation isHiddenMenu={false} isOpenMenu={false} setOpenMenu={() => {
            }}/>
            <div className="flex flex-row w-screen overflow-hidden" style={{height: 'calc(100vh - 50px)'}}>
                <div className="hidden lg:block w-[178px] py-2 border-r-2 bg-gray-50 shrink-0">
                    <LeftNavigation/>
                </div>

                <div className="flex flex-col flex-1 h-full min-w-0">

                    <div className="px-4 pt-4 pb-2 flex flex-row gap-2 items-center justify-between">
                        <span className="text-xl font-bold">Планирование персонала</span>
                    </div>

                    {/* Фильтры */}
                    <div className="px-4 pb-1">
                        <div className="flex flex-row flex-wrap gap-4 items-center">
                            <div className="flex items-center gap-1 h-[32px] border border-gray-200 rounded">
                                <button
                                    onClick={() => setViewMode('lines')}
                                    className={`px-3 py-1 text-[0.800rem] font-medium transition-all duration-200 border-b-[3px] ${
                                        viewMode === 'lines'
                                            ? 'text-blue-700 border-blue-600'
                                            : 'text-gray-600 border-transparent hover:text-gray-800'
                                    }`}
                                >
                                    По линиям
                                </button>
                                <button
                                    onClick={() => setViewMode('employees')}
                                    className={`px-3 py-1 text-[0.800rem] font-medium transition-all duration-200 border-b-[3px] ${
                                        viewMode === 'employees'
                                            ? 'text-blue-700 border-blue-600'
                                            : 'text-gray-600 border-transparent hover:text-gray-800'
                                    }`}
                                >
                                    По сотрудникам
                                </button>
                            </div>

                            <div className="inline-flex items-center h-[30px] border border-gray-200 rounded-md">
                                <span className="px-3 text-[0.950rem] font-medium text-gray-600 border-r border-gray-200">
                                    Дата:
                                </span>
                                <Select
                                    className="w-48 text-[0.950rem]"
                                    placeholder="Выберите месяц..."
                                    value={findSelectedMonth(MONTH_OPTIONS_GROUPED, selectedMonth)}
                                    onChange={(newValue) => {
                                        if (newValue) setSelectedMonth(newValue.value);
                                    }}
                                    options={MONTH_OPTIONS_GROUPED}
                                    styles={CustomStyleMaterialSelect}
                                    isSearchable={true}
                                    noOptionsMessage={() => "Ничего не найдено"}
                                    formatOptionLabel={(option, {context}) => {
                                        if (context === 'menu') {
                                            return option.shortLabel || option.label;
                                        }
                                        return option.label;
                                    }}
                                />
                            </div>

                            <BlueButton
                                onClick={handleInit}
                                disabled={isInitLoading || !selectedMonth}
                            >
                                {isInitLoading ? "Формируем..." : "Сформировать график"}
                            </BlueButton>

                            {warnings.length > 0 && (
                                <div
                                    className="text-xs text-red-600 flex items-center gap-2 cursor-pointer hover:underline"
                                    onClick={() => {
                                        setModalMessage(warnings.map(w => w.message || w.text || JSON.stringify(w)).join('\n'));
                                        setIsModalNotify(true);
                                    }}
                                >
                                    <i className="fa-solid fa-triangle-exclamation"></i>
                                    Предупреждений: {warnings.length}
                                </div>
                            )}
                        </div>
                    </div>

                    {renderLegend()}

                    <div className="flex-1 flex min-h-0 overflow-hidden">
                        {/* Таблица */}
                        <div className="flex-1 min-w-0 p-2 bg-white relative">
                            <div
                                ref={scrollRef}
                                onMouseDown={onScrollMouseDown}
                                onClickCapture={onScrollClickCapture}
                                className="h-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-sm cursor-grab"
                            >
                                <div className="min-w-max">
                                    {viewMode === 'lines' ? renderLinesView() : renderEmployeesView()}
                                </div>
                            </div>
                        </div>

                        {/* Правая панель подробностей */}
                        {selectedShift && selectedShiftLineCell && (
                            <ShiftDetailsPanel
                                line={selectedShiftLine}
                                dayIdx={selectedShift.dayIdx}
                                month={selectedMonth}
                                cellData={selectedShiftLineCell}
                                shiftType={selectedShift.type}
                                shifts={shifts}
                                brigades={brigades}
                                employeesById={employeesById}
                                busy={loading.isLoading}
                                onClose={() => setSelectedShift(null)}
                                onTogglePinned={handleTogglePinned}
                                onDelete={handleDeleteShift}
                                onChangeCrew={handleChangeCrew}
                                onRemoveEmployee={handleRemoveEmployee}
                                onReplaceEmployee={handleReplaceEmployee}
                            />
                        )}
                        {selectedShift && !selectedShiftLineCell && (
                            <div className="w-[380px] shrink-0 border-l border-gray-200 bg-white h-full flex items-center justify-center">
                                <button onClick={() => setSelectedShift(null)}
                                        className="text-sm text-gray-500 hover:text-gray-700">
                                    Смена удалена. Закрыть
                                </button>
                            </div>
                        )}
                        {!selectedShift && selectedEmployee && (
                            <EmployeeDetailsPanel
                                employee={selectedEmployee}
                                month={selectedMonth}
                                brigades={brigades}
                                planRow={planByEmp[selectedEmployee.id]}
                                shifts={shifts}
                                busy={loading.isLoading}
                                onClose={() => setSelectedEmployeeId(null)}
                                onMoveCrew={handleMoveCrew}
                            />
                        )}
                    </div>
                </div>
            </div>

            {/* Оверлей загрузки */}
            {loading.isLoading && (
                <div className="fixed inset-0 bg-gray-900/40 z-[200] flex items-center justify-center">
                    <div className="bg-white rounded-lg shadow-xl px-6 py-4 text-sm text-gray-700 flex items-center gap-3">
                        <i className="fa-solid fa-spinner fa-spin text-blue-600"></i>
                        {loading.message}
                    </div>
                </div>
            )}

            {/* Модалки */}
            {isModalError &&
                <ModalNotifyError title={"Ошибка"} message={modalMessage} onClose={() => setIsModalError(false)}/>}
            {isModalNotify &&
                <ModalNotify title={"Результат операции"} message={modalMessage} onClose={() => setIsModalNotify(false)}/>}
        </>
    );
}

export default observer(EmployeePlanningPage);
