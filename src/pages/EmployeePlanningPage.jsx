import {Navigation} from "../components/Navigation";
import {LeftNavigation} from "../components/leftNavigation/LeftNavigation";
import React, {useContext, useState, useRef, useCallback, useEffect} from "react";
import {ModalNotifyError} from "../components/modal/ModalNotifyError";
import {observer} from 'mobx-react-lite';
import {ModalNotify} from "../components/modal/ModalNotify";
import moment from 'moment';
import 'moment/locale/ru';

import {BlueButton} from "../components/reportsConstruct/buttons/BlueButton";
import {CustomStyle, CustomStyleForPlanningEmpl, CustomStyleMaterialSelect} from "../data/styleForSelect";
import Select from "react-select";
import EmployeeService from "../services/EmployeeService";
import {Context} from "../index";
import {useNavigate} from "react-router-dom";
import {GrayButton} from "../components/reportsConstruct/buttons/GrayButton";
import {WhiteButton} from "../components/reportsConstruct/buttons/WhiteButton";
import {moonIcon, sun, sunIcon} from "../data/employeePlanningIcons";


/** «ИВАНОВ ИВАН ИВАНОВИЧ» → «Иванов И. И.» */
const shortFio = (fullName) => {
    const words = (fullName || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return '';
    const fam = words[0][0].toUpperCase() + words[0].slice(1).toLowerCase();
    if (words.length === 1) return fam;
    const ini = words.slice(1).map(w => w[0].toUpperCase() + '.').join(' ');
    return `${fam} ${ini}`;
};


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
            isDown: true, startX: e.pageX, startY: e.pageY,
            scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, moved: false,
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
// Справочники оформления (приглушённая палитра, ключи — значения бэкенда)
// ─────────────────────────────────────────────
const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const SHIFT_TYPE_STYLES = {
    DAY: {code: 'Д', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-400'},
    NIGHT: {code: 'Н', color: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-400'},
    'Б': {code: 'Б', color: 'bg-rose-50 text-rose-600 border-rose-200', dot: 'bg-rose-400'},
    'ОТ': {code: 'ОТ', color: 'bg-yellow-50 text-yellow-700 border-yellow-200', dot: 'bg-yellow-400'},
    'О': {code: 'О', color: 'bg-sky-100 text-sky-700 border-sky-200', dot: 'bg-sky-400'},
    'А': {code: 'А', color: 'bg-gray-200 text-gray-500 border-gray-200', dot: 'bg-gray-400'},
    'ож': {code: 'ож', color: 'bg-gray-200 text-gray-500 border-gray-200', dot: 'bg-gray-400'},
    'ПР': {code: 'ПР', color: 'bg-gray-200 text-gray-500 border-gray-200', dot: 'bg-gray-400'},
};

const SHIFT_ICONS = {
    DAY: sunIcon,
    NIGHT: moonIcon,
};

const ABSENCE_LABELS = {
    'Б': 'Больничный',
    'ОТ': 'Отпуск',
    'О': 'Отсыпной',
    'А': 'Неявка',
    'ож': 'Другое отсутствие',
    'ОЖ': 'Другое отсутствие',
    'ПР': 'Другое отсутствие (без обозначения)',
};

const getShiftTypes = (shifts) => {
    const types = {};
    (shifts || []).forEach(s => {
        const style = SHIFT_TYPE_STYLES[s.type] || {code: s.type, color: 'bg-gray-50 text-gray-600 border-gray-200', dot: 'bg-gray-400'};
        const label = s.type === 'DAY' ? 'Дневная' : s.type === 'NIGHT' ? 'Ночная' : s.type;
        types[s.type] = {
            ...style,
            label: `${label} ${s.start ? s.start.slice(0, 5) : ''}–${s.end ? s.end.slice(0, 5) : ''}`,
        };
    });
    return types;
};

const typeLabel = (type) => type === 'DAY' ? 'Дневная' : type === 'NIGHT' ? 'Ночная' : type;

const initialsOf = (fullName) => (fullName || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/** Код дня — отсутствие? (всё, что не пусто и не смена) */
const isAbsenceCode = (v) => !!v && v !== '' && v !== 'DAY' && v !== 'NIGHT';

/** Склонение «смена/смены/смен» */
const shiftPlural = (n) => n === 1 ? 'смена' : (n >= 2 && n <= 4 ? 'смены' : 'смен');

// ─────────────────────────────────────────────
// Опции месяцев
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

// ─────────────────────────────────────────────
// Ячейка смены (вид «по линиям»): день над ночью
// ─────────────────────────────────────────────
function ShiftCell({cellData, shiftType, showPeople, employeesById, selected, violation, onClick}) {
    const isDay = shiftType === 'DAY';
    const style = SHIFT_TYPE_STYLES[shiftType] || {};

    if (!cellData) {
        return (
            <button
                onClick={onClick}
                className="w-full h-[32px] rounded border border-dashed border-gray-300 text-[11px] text-gray-400 hover:border-emerald-400 hover:text-emerald-600 transition-colors flex items-center justify-center gap-1"
                title="Нет бригады. Нажмите, чтобы поставить."
            >
                <i className="fa-solid fa-plus text-[8px]"></i> {isDay ? 'Д' : 'Н'}
            </button>
        );
    }

    const hasNorm = cellData.staffCount != null && cellData.staffCount > 0;
    const isDeficit = hasNorm && cellData.employeeIds.length < cellData.staffCount;
    const extraIds = cellData.extraEmployeeIds || [];
    const removedIds = cellData.absentEmployeeIds || [];

    return (
        <div
            className={`relative rounded overflow-hidden text-[12px] transition-colors
                ${isDeficit
                ? 'bg-rose-50 border text-rose-700 hover:bg-rose-100'
                : `${style.color || 'bg-gray-50 border-gray-200 text-gray-800'} hover:brightness-95`}
                    ${isDeficit ? 'border-rose-400' : 'border'}
                    ${violation ? 'border-2 border-orange-400' : ''}
                    ${selected ? 'ring-2 ring-blue-500' : ''}`}
        >
            {/* Шапка карточки — кликабельная */}
            <button
                onClick={onClick}
                className="w-full min-w-36 h-[30px] px-1.5 flex items-center justify-between gap-1"
                title={`${cellData.crewName} · людей ${cellData.employeeIds.length}${hasNorm ? '/' + cellData.staffCount : ''}${cellData.pinned ? ' · закреплена' : ''}${violation ? ' · нарушение отдыха' : ''}`}
            >
                {violation && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-orange-400"></span>}
                <span className="flex items-center gap-1 truncate">
                    {cellData.pinned && <i className="absolute top-2.5 right-2 fa-solid fa-lock text-[11px] text-gray-600"></i>}
                    {isDay && sunIcon}
                    {!isDay && moonIcon}

                    <span className="truncate">{cellData.crewName}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0 w-[38%]">
                    <span className={isDeficit ? '' : 'opacity-100'}>
                        <i className="fa-solid fa-user pr-1"></i>
                        {cellData.employeeIds.length}{hasNorm ? `/${cellData.staffCount}` : ''}
                    </span>
                </span>
            </button>

            {/* Список людей — внутри карточки */}
            {showPeople && (
                <div onClick={onClick}
                     className="px-1 pb-1 pt-0.5 flex flex-col gap-[1px] border-t border-black/5">
                    {cellData.employeeIds.map(id => {
                        const emp = employeesById[id];
                        if (!emp) return null;
                        const isExtra = extraIds.includes(id);
                        return (
                            <div key={id}
                                 className={`px-1 rounded text-[11px] font-medium leading-[14px] truncate flex items-center gap-1 text-gray-800
                                    ${isExtra
                                     ? 'border border-dashed border-amber-400 bg-amber-50/60'
                                     : 'bg-white/60'}`}
                                 title={`${emp.fullName} · таб. № ${emp.id}${isExtra ? ' · замена' : ''}`}
                            >
                                <span className="shrink-0 text-blue-800">{emp.id}</span>
                                <span className="truncate">{shortFio(emp.fullName)}</span>
                            </div>
                        );
                    })}
                    {/*{removedIds.map(id => {*/}
                    {/*    const emp = employeesById[id];*/}
                    {/*    if (!emp) return null;*/}
                    {/*    return (*/}
                    {/*        <div key={'rm' + id}*/}
                    {/*             className="px-1 rounded text-[9px] leading-[14px] truncate bg-amber-50 text-amber-700 border border-amber-200 line-through decoration-1"*/}
                    {/*             title={`${emp.fullName} · таб. № ${emp.id} · снят со смены`}*/}
                    {/*        >*/}
                    {/*            {shortFio(emp.fullName)} <span className="text-amber-500/70">№{emp.id}</span>*/}
                    {/*        </div>*/}
                    {/*    );*/}
                    {/*})}*/}
                    {cellData.employeeIds.length === 0 && (
                        <div className="px-1 text-[9px] text-gray-400 italic">нет людей</div>
                    )}
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────
// Ячейка сотрудника (вид «по сотрудникам»)
// participation: {shiftId, type, status} | undefined
// crewName, hours — бригада и часы за день (для смен)
// ─────────────────────────────────────────────
function EmployeeDayCell({code, shiftTypes, participation, crewName, hours, selected, violation, onClick, onContextMenu}) {
    let label, color, dashed = false;
    const isRemoved = participation && participation.status === 'removed';

    if (isRemoved) {
        label = participation.type === 'DAY' ? 'Д' : participation.type === 'NIGHT' ? 'Н' : 'В';
        color = 'bg-amber-50 text-amber-600 border-amber-300';
    } else if (code === 'DAY') {
        label = 'Д';
        color = SHIFT_TYPE_STYLES.DAY.color;
    } else if (code === 'NIGHT') {
        label = 'Н';
        color = SHIFT_TYPE_STYLES.NIGHT.color;
    } else if (code) {
        const t = SHIFT_TYPE_STYLES[code];
        label = t ? t.code : code;
        color = t ? t.color : 'bg-gray-50 text-gray-500 border-gray-200';
    } else {
        label = 'В';
        color = 'bg-slate-50 text-slate-400 border-slate-200';
    }

    if (participation && participation.status === 'extra') dashed = true;

    const isShiftDay = (code === 'DAY' || code === 'NIGHT' || isRemoved);

    return (
        <button
            onClick={onClick}
            onContextMenu={onContextMenu}
            className={`relative w-full h-[38px] rounded border px-0.5 flex flex-col items-center justify-center leading-tight transition-colors ${color}
                ${dashed ? 'border-2 border-dashed border-teal-400' : ''}
                ${violation ? 'border-2 border-orange-400 ring-1 ring-orange-300' : ''}
                ${selected && !violation && !dashed ? 'ring-2 ring-blue-500' : ''}`}
            title={isShiftDay
                ? `${typeLabel(isRemoved ? participation.type : code)}${crewName ? ` · ${crewName}` : ''} · ${hours || 0} ч${isRemoved ? ' · снят со смены' : ''}`
                : undefined}
        >
            {violation && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-orange-400"></span>}
            {/*{isRemoved &&*/}
            {/*    <i className="absolute -bottom-0.5 -right-0.5 fa-solid fa-user-minus text-[7px] text-rose-500 bg-white rounded-full"></i>}*/}
            {isShiftDay ? (
                <>
                    <span className={`text-[11px] font-semibold ${isRemoved ? 'line-through decoration-2' : ''}`}>{label}</span>
                    <span className="w-full text-[9px] font-medium truncate">{crewName || '—'}</span>
                    <span className="w-full text-[9px] text-gray-500">{hours || 0} ч</span>
                </>
            ) : (
                <span className={`text-[11px] font-semibold`}>{label}</span>
            )}
        </button>
    );
}



// ─────────────────────────────────────────────
// Модалка: поставить бригаду на пустой слот
// ─────────────────────────────────────────────
function AssignCrewModal({slot, month, shifts, lines, brigades, planByLine, busy, value, onChange, onClose, onAssign}) {
    if (!slot) return null;

    const shiftInfo = (shifts || []).find(s => s.type === slot.type);
    const timeLabel = shiftInfo ? `${shiftInfo.start.slice(0, 5)}–${shiftInfo.end.slice(0, 5)}` : '';
    const dateLabel = moment(`${month}-${String(slot.dayIdx + 1).padStart(2, '0')}`).format('DD.MM.YYYY');
    const line = lines.find(l => l.id === slot.lineId);

    const busyByLine = {};
    lines.forEach(l => {
        const crewId = planByLine[l.id]?.[slot.dayIdx]?.[slot.type]?.crewId;
        if (crewId) busyByLine[crewId] = l.name;
    });

    const options = [
        {
            label: 'Бригады линии',
            options: brigades.filter(b => b.lineId === slot.lineId)
                .map(b => ({value: b.id, label: b.name})),
        },
        {
            label: 'Другие линии',
            options: brigades.filter(b => b.lineId !== slot.lineId)
                .map(b => ({
                    value: b.id,
                    label: busyByLine[b.id] ? `${b.name} (работает: ${busyByLine[b.id]})` : b.name,
                })),
        },
    ];

    const allOptions = options.flatMap(g => g.options);
    const selected = allOptions.find(o => o.value === value) || null;

    return (
        <div className="fixed inset-0 bg-gray-900/30 z-[300] flex items-center justify-center">
            <div className="bg-white rounded-xl shadow-2xl w-[460px] p-5" data-no-drag-scroll>
                <div className="flex items-start justify-between">
                    <div className="text-lg font-semibold">Поставить бригаду</div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 p-1">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div className="mt-3 text-sm text-gray-600">
                    {line ? line.name : slot.lineId}, {dateLabel}, {typeLabel(slot.type)} {timeLabel && ` ${timeLabel}`}
                </div>

                <div className="mt-4 text-xs text-gray-500">Бригада</div>
                <Select
                    className="mt-1 text-sm"
                    placeholder="Выберите бригаду..."
                    value={selected}
                    onChange={(o) => onChange(o ? o.value : null)}
                    options={options}
                    styles={CustomStyle}
                    isSearchable={true}
                    noOptionsMessage={() => "Ничего не найдено"}
                />

                <div className="mt-4 flex justify-end gap-2">
                    <GrayButton onClick={onClose} text={"Отмена"}/>
                    <BlueButton disabled={busy || !value} onClick={onAssign} text={"Добавить"}/>
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// Модалка: действие по клетке сотрудника
// kind: 'replace' | 'return' | 'add'
// ─────────────────────────────────────────────
function DayCellActionModal({action, month, employeesById, available, busy,
                                onReplace, onReturn, onAdd, onClose}) {
    const [subId, setSubId] = useState(null);
    const [shiftChoice, setShiftChoice] = useState(null);

    useEffect(() => {
        setSubId(null);
        setShiftChoice(null);
    }, [action && action.kind, action && action.empId, action && action.dayIdx]);

    if (!action) return null;
    const emp = employeesById[action.empId];
    if (!emp) return null;

    const title = action.kind === 'replace' ? 'Замена в смене'
        : action.kind === 'return' ? 'Вернуть в смену' : 'Добавить в смену бригады';
    const dateLabel = moment(`${month}-${String(action.dayIdx + 1).padStart(2, '0')}`).format('DD.MM.YYYY, dd');

    const dayShifts = action.dayShifts || [];
    const selectedShift = dayShifts.find(s => s.id === shiftChoice) || null;

    return (
        <div className="fixed inset-0 bg-gray-900/30 z-[300] flex items-center justify-center">
            <div className="bg-white rounded-xl shadow-2xl w-[480px] p-5" data-no-drag-scroll>
                <div className="flex items-start justify-between">
                    <div className="text-lg font-semibold">{title}</div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 p-1">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div className="mt-2 text-sm font-medium">{emp.fullName}</div>
                <div className="mt-0.5 text-sm text-gray-600">
                    {action.kind === 'add'
                        ? `Добавить в смену бригады ${dateLabel}. Изменится только эта смена.`
                        : `${dateLabel}${action.shiftLabel ? ` · ${action.shiftLabel}` : ''}`}
                </div>

                {action.kind === 'replace' && (
                    <>
                        <div className="mt-4 text-xs text-gray-500">Кто выйдет вместо него</div>
                        <Select
                            className="mt-1 text-sm"
                            placeholder="Выберите сотрудника..."
                            value={subId ? {value: subId, label: (employeesById[subId] || {}).fullName} : null}
                            onChange={(o) => setSubId(o ? o.value : null)}
                            options={available.map(e => ({value: e.id, label: e.fullName}))}
                            styles={CustomStyle}
                            isSearchable={true}
                            noOptionsMessage={() => "Нет свободных сотрудников"}
                        />
                        <div className="mt-1 text-[11px] text-gray-400">
                            Если никого не выбрать — сотрудник будет снят со смены.
                        </div>
                        <div className="mt-4 flex justify-end gap-2">
                            <WhiteButton onClick={onClose} text="Отмена"/>
                            <BlueButton disabled={busy} onClick={() => onReplace(subId)}
                                        text={subId ? "Заменить" : "Никто (на одного меньше)"}/>
                        </div>
                    </>
                )}

                {action.kind === 'return' && (
                    <div className="mt-4 flex justify-end gap-2">
                        <WhiteButton onClick={onClose} text="Отмена"/>
                        <BlueButton disabled={busy} onClick={onReturn} text="Вернуть в смену"/>
                    </div>
                )}

                {action.kind === 'add' && (
                    <>
                        {dayShifts.length === 0 ? (
                            <div className="mt-4 text-sm text-rose-600">В этот день нет ни одной смены бригад.</div>
                        ) : (
                            <>
                                <div className="mt-4 text-xs text-gray-500">Смена бригады</div>
                                <Select
                                    className="mt-1 text-sm"
                                    placeholder="Дневная 08:00–20:00, Линия №1 GSL6, бригада Линия1/2"
                                    value={selectedShift ? {value: selectedShift.id, label: selectedShift.label} : null}
                                    onChange={(o) => setShiftChoice(o ? o.value : null)}
                                    options={dayShifts.map(s => ({value: s.id, label: s.label}))}
                                    styles={CustomStyle}
                                    isSearchable={true}
                                    noOptionsMessage={() => "Ничего не найдено"}
                                />
                                <div className="mt-1 text-[11px] text-gray-400">
                                    Выберите смену и нажмите «Добавить» — сотрудник выйдет в неё заменой.
                                </div>
                            </>
                        )}
                        <div className="mt-4 flex justify-end gap-2">
                            <WhiteButton onClick={onClose} text="Отмена"/>
                            <BlueButton
                                disabled={busy || !shiftChoice}
                                onClick={() => onAdd(shiftChoice, action.empId)}
                                text="Добавить"
                            />
                        </div>
                    </>
                )}

            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// Панель: подробности смены
// ─────────────────────────────────────────────
function ShiftDetailsPanel({line, dayIdx, month, cellData, shiftType, shifts, brigades, employeesById, violationsByEmpId = {}, violations = [], available, busy,
                               onClose, onTogglePinned, onDelete, onChangeCrew,
                               onRemoveEmployee, onReplaceEmployee, onReturnEmployee, onAddEmployee, onOpenEmployee}) {
    const [newCrewId, setNewCrewId] = useState(null);
    const [addId, setAddId] = useState(null);
    useEffect(() => {
        setNewCrewId(null);
        setAddId(null);
    }, [cellData && cellData.id]);

    if (!cellData) return null;

    const shiftInfo = (shifts || []).find(s => s.type === shiftType);
    const dateStr = `${month}-${String(dayIdx + 1).padStart(2, '0')}`;
    const dateLabel = moment(dateStr).format('DD.MM.YYYY, dd');
    const label = typeLabel(shiftType);
    const timeLabel = shiftInfo ? `${shiftInfo.start.slice(0, 5)}–${shiftInfo.end.slice(0, 5)}` : '';
    const icon = SHIFT_ICONS[shiftType];

    const crew = brigades.find(b => b.id === cellData.crewId);
    const extraIds = cellData.extraEmployeeIds || [];
    const people = cellData.employeeIds.map(id => employeesById[id]).filter(Boolean);
    const removedPeople = (cellData.absentEmployeeIds || []).map(id => employeesById[id]).filter(Boolean);
    const unavailable = (cellData.unavailableEmployeeIds || []).map(id => employeesById[id]).filter(Boolean);
    const hasNorm = cellData.staffCount != null && cellData.staffCount > 0;

    /** Родная бригада сотрудника по спискам бригад */
    const crewNameOf = (empId) =>
        (brigades.find(b => (b.employees || []).some(e => e.id === empId)) || {}).name || '—';

    const dot = (SHIFT_TYPE_STYLES[shiftType] || {}).dot || 'bg-gray-400';

    return (
        <div className="w-[380px] shrink-0 border-l border-gray-200 bg-white h-full overflow-y-auto" data-no-drag-scroll>
            <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-gray-100 text-xs font-medium">
                                                        {icon
                                                            ? <span className="flex items-center">{icon}</span>
                                                            : <span className={`w-2.5 h-2.5 rounded-full ${dot}`}></span>}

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
                        <div className={`text-lg font-bold ${hasNorm && people.length < cellData.staffCount ? 'text-rose-600' : ''}`}>
                            {people.length}{hasNorm ? ` / ${cellData.staffCount}` : ''}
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

                <div className="mt-4 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Нарушения отдыха</div>
                {violations.length === 0 ? (
                    <div className="mt-1.5 text-sm text-gray-600">Нарушений нет.</div>
                ) : (
                    <div className="mt-1.5">
                        {violations.map((w, i) => (
                            <div key={i}
                                 className="mt-1.5 px-3 py-2 rounded bg-orange-50 border border-orange-200 text-orange-800 text-[12px]"
                                 title={w.date ? `Дата нарушения: ${moment(w.date).format('DD.MM.YYYY')}` : undefined}>
                                {w.message}
                            </div>
                        ))}
                    </div>
                )}

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Бригада</div>
                <div className="mt-1.5 flex items-center gap-2">
                    <Select
                        className="flex-1 text-sm"
                        placeholder="Выберите бригаду..."
                        value={newCrewId ? {value: newCrewId, label: (brigades.find(b => b.id === newCrewId) || {}).name} : null}
                        onChange={(o) => setNewCrewId(o ? o.value : null)}
                        options={brigades.map(b => ({value: b.id, label: b.name}))}
                        styles={CustomStyle}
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
                    Люди смены ({people.length}{hasNorm ? ` из ${cellData.staffCount}` : ''})
                </div>
                <div className="mt-1 text-[11px] text-gray-400">
                    Изменения касаются только этой смены, не бригады.
                </div>

                <div className="mt-2">
                    {people.map(emp => {
                        const isExtra = extraIds.includes(emp.id);
                        const empViolations = violationsByEmpId[emp.id] || [];
                        return (
                            <div key={emp.id} className="flex items-center gap-2 py-2 border-b border-gray-100">
                                <div className="w-8 h-8 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-[10px] font-bold text-gray-600 shrink-0">
                                    {initialsOf(emp.fullName)}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div
                                        onClick={() => onOpenEmployee(emp.id)}
                                        className="text-[13px] font-medium truncate cursor-pointer hover:underline"
                                        title="Открыть карточку сотрудника"
                                    >
                                        {emp.fullName}
                                    </div>
                                    <div className="text-[10px] flex items-center gap-1.5 mt-0.5">
                                        {isExtra ? (
                                            <>
                                                <span className="px-1 rounded border border-dashed border-amber-400 bg-amber-50 text-amber-600">замена</span>
                                                <span className="px-1 rounded bg-amber-50 border border-amber-200 text-amber-700 font-medium">
                                                    {crewNameOf(emp.id)}
                                                </span>
                                            </>
                                        ) : (
                                            <span className="text-gray-400">{crew ? crew.name : 'бригада'}</span>
                                        )}
                                    </div>
                                    {empViolations.length > 0 && (
                                        <div
                                            className="text-[10px] text-orange-600 flex items-center gap-1 mt-0.5 cursor-pointer hover:underline"
                                            title={empViolations.map(w => w.message).join('\n')}
                                            onClick={() => onOpenEmployee(emp.id)}
                                        >
                                            <i className="fa-solid fa-triangle-exclamation text-[9px]"></i>
                                            нарушение отдыха ({empViolations.length})
                                        </div>
                                    )}
                                </div>
                                <Select
                                    className="w-[120px] text-xs"
                                    placeholder="Заменить..."
                                    onChange={(o) => {
                                        if (o) onReplaceEmployee(emp.id, o.value);
                                    }}
                                    options={available.filter(e => e.id !== emp.id).map(e => ({value: e.id, label: e.fullName}))}
                                    styles={CustomStyleForPlanningEmpl}
                                    isSearchable={true}
                                    noOptionsMessage={() => "Нет свободных"}
                                />
                                <button
                                    disabled={busy}
                                    onClick={() => onRemoveEmployee(emp.id)}
                                    title="Снять со смены"
                                    className="w-8 h-8 rounded-md border border-rose-200 text-rose-500 hover:bg-rose-50 disabled:opacity-40 shrink-0"
                                >
                                    <i className="fa-solid fa-user-minus text-xs"></i>
                                </button>
                            </div>
                        );
                    })}
                    {people.length === 0 && (
                        <div className="text-xs text-gray-400 py-2">В смене нет людей.</div>
                    )}
                </div>

                {removedPeople.length > 0 && (
                    <>
                        <div className="mt-4 text-[11px] font-semibold text-amber-600 uppercase tracking-wide">Сняты со смены</div>
                        <div className="mt-1">
                            {removedPeople.map(emp => (
                                <div key={emp.id} className="flex items-center gap-2 py-1.5 border-b border-amber-100 last:border-b-0">
                                    <div className="w-8 h-8 rounded-full bg-amber-100 border border-amber-200 flex items-center justify-center text-[10px] font-bold text-amber-600 shrink-0">
                                        {initialsOf(emp.fullName)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div
                                            onClick={() => onOpenEmployee(emp.id)}
                                            className="text-[13px] font-medium text-amber-700 truncate cursor-pointer hover:underline"
                                            title="Открыть карточку сотрудника"
                                        >
                                            {emp.fullName}
                                        </div>
                                        <div className="text-[10px] text-amber-500/80 mt-0.5">{crewNameOf(emp.id)}</div>
                                    </div>
                                    <WhiteButton disabled={busy} onClick={() => onReturnEmployee(emp.id)} text={"Вернуть"}/>
                                </div>
                            ))}
                        </div>
                    </>
                )}

                {unavailable.length > 0 && (
                    <>
                        <div className="mt-4 text-[11px] font-semibold text-rose-600 uppercase tracking-wide">Недоступны в этот день</div>
                        <div className="mt-1">
                            {unavailable.map(emp => (
                                <div key={emp.id} className="flex items-center gap-2 py-1.5 border-b border-rose-100 last:border-b-0">
                                    <div className="w-8 h-8 rounded-full bg-rose-100 border border-rose-200 flex items-center justify-center text-[10px] font-bold text-rose-500 shrink-0">
                                        {initialsOf(emp.fullName)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div
                                            onClick={() => onOpenEmployee(emp.id)}
                                            className="text-[13px] font-medium text-rose-600 truncate cursor-pointer hover:underline"
                                            title="Открыть карточку сотрудника"
                                        >
                                            {emp.fullName}
                                        </div>
                                        <div className="text-[10px] text-rose-400 mt-0.5">{crewNameOf(emp.id)}</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}

                <div className="mt-4 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Добавить сотрудника в эту смену</div>
                <div className="mt-1.5 flex items-center gap-2">
                    <Select
                        className="flex-1 text-sm"
                        placeholder="Выберите сотрудника..."
                        value={addId ? {value: addId, label: (employeesById[addId] || {}).fullName} : null}
                        onChange={(o) => setAddId(o ? o.value : null)}
                        options={available.map(e => ({value: e.id, label: e.fullName}))}
                        styles={CustomStyle}
                        isSearchable={true}
                        noOptionsMessage={() => "Нет свободных сотрудников"}
                    />
                    <button
                        disabled={!addId || busy}
                        onClick={() => {
                            if (!addId) return;
                            onAddEmployee(addId);
                            setAddId(null);
                        }}
                        className="px-3 h-[34px] rounded-md border border-gray-300 text-sm font-medium hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Добавить
                    </button>
                </div>
                <div className="mt-1 text-[11px] text-gray-400">
                    В списке только те, кто в это время свободен и не отсутствует по табелю.
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────
// Панель: подробности сотрудника
// ─────────────────────────────────────────────
function EmployeeDetailsPanel({employee, month, brigades, planRow, shifts, violations = [], busy,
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
                        <div className={`text-lg font-bold ${violations.length ? 'text-orange-600' : 'text-gray-800'}`}>
                            {violations.length}
                        </div>
                    </div>
                </div>

                <div className="mt-4 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Нарушения отдыха</div>
                {violations.length === 0 ? (
                    <div className="mt-1.5 text-sm text-gray-600">Нарушений нет.</div>
                ) : (
                    <div className="mt-1.5">
                        {violations.map((w, i) => (
                            <div key={i}
                                 className="mt-1.5 px-3 py-2 rounded bg-orange-50 border border-orange-200 text-orange-800 text-[12px]"
                                 title={w.date ? `Дата нарушения: ${moment(w.date).format('DD.MM.YYYY')}` : undefined}>
                                {w.message}
                            </div>
                        ))}
                    </div>
                )}

                <div className="mt-5 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Бригада</div>
                <div className="mt-1.5 text-sm">
                    С {moment(month + '-01', 'YYYY-MM-DD').format('DD.MM.YYYY')}: {crew ? crew.name : '—'}
                </div>

                <div className="mt-3 text-[11px] text-gray-500">Перевести в бригаду</div>
                <div className="mt-1 flex items-center gap-2">
                    <Select
                        className="flex-1 text-sm"
                        placeholder="Бригада..."
                        value={newCrewId ? {value: newCrewId, label: (brigades.find(b => b.id === newCrewId) || {}).name} : null}
                        onChange={(o) => setNewCrewId(o ? o.value : null)}
                        options={brigades.map(b => ({value: b.id, label: b.name}))}
                        styles={CustomStyle}
                        isSearchable={true}
                        noOptionsMessage={() => "Ничего не найдено"}
                    />
                    <input
                        type="date"
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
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
                            Отсутствия берутся из табеля. Чтобы изменить, исправьте табель и обновите график.
                        </div>
                    </>
                ) : (
                    <div className="mt-1.5">
                        {employee.absences.map(a => (
                            <div key={a.id} className="flex items-center gap-2 py-1.5 text-sm">
                                <span className={`px-1 h-6 rounded border flex items-center justify-center text-[10px] font-bold ${(SHIFT_TYPE_STYLES[a.code] || {}).color || 'bg-gray-50 border-gray-200'}`}>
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
    const [warningsList, setWarningsList] = useState([]);
    const [employeeShiftIndex, setEmployeeShiftIndex] = useState({});
    const [absenceWarning, setAbsenceWarning] = useState(null);

    const [selectedShift, setSelectedShift] = useState(null);
    const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
    const [violationCursor, setViolationCursor] = useState(-1);

    // Назначение бригады на пустой слот
    const [assignSlot, setAssignSlot] = useState(null);
    const [assignCrewId, setAssignCrewId] = useState(null);

    // Действие по клетке сотрудника: replace / return / add
    const [cellAction, setCellAction] = useState(null);
    // Развёрнутый вид карточек: список людей под сменой
    const [showPeople, setShowPeople] = useState(false);

    const {ref: scrollRef, onMouseDown: onScrollMouseDown, onClickCapture: onScrollClickCapture} = useDragScroll();

    const [selectedMonth, setSelectedMonth] = useState(null);
    const [isInitLoading, setIsInitLoading] = useState(false);

    const allEmployees = brigades.flatMap(b => b.employees);
    const daysInMonth = selectedMonth ? EmployeeService.daysInMonth(selectedMonth) : 31;
    const shiftTypes = getShiftTypes(shifts);

    // Часы по типу смены — для подсчёта часов сотрудника
    const hoursByType = {};
    (shifts || []).forEach(s => {
        hoursByType[s.type] = s.hours || 0;
    });

    // Смена по id → бригада (для подписей в виде «по сотрудникам»)
    const crewNameByShiftId = {};
    lines.forEach(l => {
        (planByLine[l.id] || []).forEach(dayData => {
            ['DAY', 'NIGHT'].forEach(t => {
                const c = dayData?.[t];
                if (c) crewNameByShiftId[c.id] = c.crewName;
            });
        });
    });

    const warningShiftIds = new Set(warningsList.map(w => w.crewShiftId).filter(Boolean));

    // Нарушения отдыха по сотрудникам (для подсветки и карточек)
    const violationsByEmpId = {};
    warningsList.forEach(w => {
        if (w.employeeId) {
            (violationsByEmpId[w.employeeId] = violationsByEmpId[w.employeeId] || []).push(w);
        }
    });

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
            setWarningsList(EmployeeService.buildWarningsIndex(rotationRes.data));
            setEmployeeShiftIndex(EmployeeService.parseEmployeeShiftIndex(schedule));
            setAbsenceWarning(EmployeeService.parseAbsenceWarning(rotationRes.data));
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
            setViolationCursor(-1);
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

    /** Клик по пустому слоту: открыть модалку «Поставить бригаду» */
    const openAssign = (lineId, dayIdx, type) => {
        setSelectedShift(null);
        setSelectedEmployeeId(null);
        const lineCrews = brigades.filter(b => b.lineId === lineId);
        const busyIds = lines
            .map(l => planByLine[l.id]?.[dayIdx]?.[type]?.crewId)
            .filter(Boolean);
        const free = lineCrews.find(b => !busyIds.includes(b.id));
        setAssignCrewId(free ? free.id : (lineCrews[0] ? lineCrews[0].id : null));
        setAssignSlot({lineId, dayIdx, type});
    };

    const handleAssign = () => {
        if (!assignSlot || !assignCrewId) return;
        const slot = assignSlot;
        const crewId = assignCrewId;
        setAssignSlot(null);
        runMutation(
            () => EmployeeService.addCrewShift({
                date: dateOfDay(slot.dayIdx),
                type: slot.type,
                lineId: slot.lineId,
                crewId,
            }),
            "Бригада поставлена на смену"
        );
    };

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
    const handleReturnEmployee = (empId) => runMutation(
        () => EmployeeService.addEmployeeToShift(selectedShiftLineCell.id, empId),
        "Сотрудник возвращён в смену"
    );
    const handleAddEmployee = (empId) => runMutation(
        () => EmployeeService.addEmployeeToShift(selectedShiftLineCell.id, empId),
        "Сотрудник добавлен в смену"
    );
    const handleMoveCrew = (crewId, from) => runMutation(
        () => EmployeeService.moveEmployee(selectedEmployeeId, crewId, from),
        "Сотрудник переведён в другую бригаду"
    );

    const selectShift = (lineId, dayIdx, type) => {
        setCellAction(null);
        setSelectedEmployeeId(null);
        setSelectedShift({lineId, dayIdx, type});
    };

    const selectEmployee = (empId) => {
        setCellAction(null);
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

    // Нарушения отдыха конкретного сотрудника
    const employeeViolations = selectedEmployee
        ? warningsList.filter(w => w.employeeId === selectedEmployee.id)
        : [];

    // Нарушения отдыха выбранной смены
    const selectedShiftViolations = selectedShiftLineCell
        ? warningsList.filter(w => w.crewShiftId === selectedShiftLineCell.id)
        : [];

    // ── Свободные сотрудники на день/смену (для «Заменить», «Добавить») ──
    const getAvailableEmployees = (dayIdx, type, excludeId) => allEmployees.filter(e => {
        if (excludeId != null && e.id === excludeId) return false;
        const p = employeeShiftIndex[e.id]?.[dayIdx];
        if (p && p.status !== 'removed') return false;
        if (p && p.status === 'removed' && type && p.type === type) return false;
        if (isAbsenceCode(planByEmp[e.id]?.[dayIdx])) return false;
        return true;
    });

    // Все смены бригад этого дня с подписью «Смена, Линия, бригада» (для модалки добавления)
    const dayShiftsFor = (dayIdx) => {
        const out = [];
        lines.forEach(l => {
            const d = planByLine[l.id]?.[dayIdx];
            if (d?.DAY) {
                out.push({
                    id: d.DAY.id,
                    type: 'DAY',
                    label: `Дневная ${(d.DAY.start || '').slice(0, 5)}–${(d.DAY.end || '').slice(0, 5)}, ${l.name}, бригада ${d.DAY.crewName}`,
                });
            }
            if (d?.NIGHT) {
                out.push({
                    id: d.NIGHT.id,
                    type: 'NIGHT',
                    label: `Ночная ${(d.NIGHT.start || '').slice(0, 5)}–${(d.NIGHT.end || '').slice(0, 5)}, ${l.name}, бригада ${d.NIGHT.crewName}`,
                });
            }
        });
        return out;
    };

    /** Клик по клетке сотрудника в виде «по сотрудникам» */
    const handleCellClick = (emp, dayIdx) => {
        const code = planByEmp[emp.id]?.[dayIdx] || '';
        const part = employeeShiftIndex[emp.id]?.[dayIdx];
        const dateLabel = moment(dateOfDay(dayIdx), 'YYYY-MM-DD').format('DD.MM.YYYY, dd');

        if (part && part.status === 'removed') {
            setCellAction({kind: 'return', empId: emp.id, dayIdx, part,
                shiftLabel: `${typeLabel(part.type)} · ${dateLabel}`});
            return;
        }
        if (code === 'DAY' || code === 'NIGHT') {
            const p = part || {type: code, status: 'normal'};
            setCellAction({kind: 'replace', empId: emp.id, dayIdx, part: p,
                shiftLabel: `${typeLabel(p.type)} · ${dateLabel}`});
            return;
        }
        if (!code || code === 'О') {
            setCellAction({
                kind: 'add',
                empId: emp.id,
                dayIdx,
                dayShifts: dayShiftsFor(dayIdx),
                chosenShiftId: null,
            });
            return;
        }
        selectEmployee(emp.id);
    };

    const handleCellReplace = (subId) => {
        const a = cellAction;
        setCellAction(null);
        if (!a || !a.part) return;
        if (subId == null) {
            runMutation(() => EmployeeService.removeEmployeeFromShift(a.part.shiftId, a.empId), "Сотрудник снят со смены");
        } else {
            runMutation(() => EmployeeService.replaceEmployee(a.part.shiftId, a.empId, subId), "Сотрудник заменён");
        }
    };
    const handleCellReturn = () => {
        const a = cellAction;
        setCellAction(null);
        if (!a || !a.part) return;
        runMutation(() => EmployeeService.addEmployeeToShift(a.part.shiftId, a.empId), "Сотрудник возвращён в смену");
    };
    const handleCellAdd = (shiftId, empId) => {
        setCellAction(null);
        if (!shiftId || !empId) return;
        runMutation(() => EmployeeService.addEmployeeToShift(shiftId, empId), "Сотрудник добавлен в смену");
    };

    const cellActionAvailable = cellAction
        ? getAvailableEmployees(
            cellAction.dayIdx,
            cellAction.kind === 'replace' ? (cellAction.part && cellAction.part.type) : null,
            cellAction.empId)
        : [];

    // ── Счётчики для бейджей ──
    const deficientShifts = [];
    let emptyCellCount = 0;
    lines.forEach(line => {
        (planByLine[line.id] || []).forEach((dayData, dayIdx) => {
            ['DAY', 'NIGHT'].forEach(type => {
                const cell = dayData?.[type];
                if (!cell) {
                    emptyCellCount++;
                } else if (cell.staffCount != null && cell.staffCount > 0 && cell.employeeIds.length < cell.staffCount) {
                    deficientShifts.push({lineId: line.id, dayIdx, type});
                }
            });
        });
    });
    const absentEmployees = allEmployees.filter(e => e.absences && e.absences.length > 0);

    const goToFirstDeficit = () => {
        if (!deficientShifts.length) return;
        const first = deficientShifts[0];
        setViewMode('lines');
        setSelectedEmployeeId(null);
        setSelectedShift({lineId: first.lineId, dayIdx: first.dayIdx, type: first.type});
    };

    /** Клик по бейджу «нарушение отдыха»: подсвечиваем конкретную ячейку текущего вида */
    const goToViolation = () => {
        if (!warningsList.length) return;
        const next = (violationCursor + 1) % warningsList.length;
        setViolationCursor(next);
        const w = warningsList[next];

        if (w.crewShiftId) {
            for (const line of lines) {
                const arr = planByLine[line.id] || [];
                for (let d = 0; d < arr.length; d++) {
                    for (const type of ['DAY', 'NIGHT']) {
                        const cell = arr[d]?.[type];
                        if (cell && cell.id === w.crewShiftId) {
                            setViewMode('lines');
                            setSelectedEmployeeId(null);
                            setSelectedShift({lineId: line.id, dayIdx: d, type});
                            return;
                        }
                    }
                }
            }
        }
        if (w.employeeId) {
            setViewMode('employees');
            setSelectedShift(null);
            setSelectedEmployeeId(w.employeeId);
            return;
        }
        setModalMessage(warningsList.map(x => x.message).join('\n'));
        setIsModalNotify(true);
    };

    const activeWarning = violationCursor >= 0 ? warningsList[violationCursor] : null;
    const activeViolationCell = activeWarning && activeWarning.employeeId
        ? {empId: activeWarning.employeeId,
            dayIdx: activeWarning.date ? Number(activeWarning.date.slice(-2)) - 1 : null}
        : null;

    // ── Бейджи предупреждений (свой набор для каждого вида) ──
    const renderBadges = () => (
        <div className="flex items-center gap-3 text-xs">
            <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border cursor-pointer transition-colors
                    ${warningsList.length ? 'bg-orange-50 border-orange-200 text-orange-600 hover:bg-orange-100' : 'bg-gray-50 border-gray-200 text-gray-400'}`}
                title={warningsList.length ? "Показать нарушение (по клику — следующее)" : "Нарушений отдыха нет"}
                onClick={goToViolation}
            >
                <i className="fa-solid fa-triangle-exclamation"></i>
                {warningsList.length} нарушени{warningsList.length === 1 ? 'е' : 'й'} отдыха
            </span>
            {viewMode === 'lines' && (
                <span
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border cursor-pointer transition-colors
                        ${deficientShifts.length ? 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100' : 'bg-gray-50 border-gray-200 text-gray-400'}`}
                    title={deficientShifts.length ? "Показать первую смену с дефицитом" : "Дефицита людей нет"}
                    onClick={goToFirstDeficit}
                >
                    <i className="fa-solid fa-users"></i>
                    {deficientShifts.length} смен{deficientShifts.length === 1 ? 'а' : ''} с дефицитом
                </span>
            )}
        </div>
    );

    // ── Легенда (свой набор для каждого вида) ──
    const renderLegend = () => {
        if (viewMode === 'lines') {
            return (
                <div className="flex items-center gap-4 px-4 py-2 text-xs text-gray-600 border-b border-gray-200 bg-white flex-wrap">
                    {(shifts || []).map(s => {
                        const icon = SHIFT_ICONS[s.type];
                        return (
                            <span key={s.type} className="flex items-center gap-1.5">
                                {icon || <span className={`w-3 h-3 rounded-full ${(SHIFT_TYPE_STYLES[s.type] || {}).dot || 'bg-gray-400'}`}></span>}
                                {typeLabel(s.type)} {s.start.slice(0, 5)}–{s.end.slice(0, 5)}
                            </span>
                        );
                    })}
                    <span className="flex items-center gap-1.5">
                        <i className="fa-solid fa-lock text-gray-600"></i> закреплена
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded border border-rose-400 bg-rose-50 text-rose-600 font-medium">5/6</span>
                        не хватает людей
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded border-2 border-orange-400 bg-white inline-block"></span>
                        нарушение отдыха
                    </span>
                    <span className="flex items-center gap-1.5 text-gray-400">
                        <span className="w-4 h-4 rounded border border-dashed border-gray-300 inline-block"></span>
                        нет бригады
                    </span>
                    <span className="ml-auto text-gray-400">
                        Нажмите на смену — подробности. Клик по пустому слоту — поставить бригаду.
                    </span>
                </div>
            );
        }
        return (
            <div className="flex items-center gap-4 px-4 py-2 text-xs text-gray-600 border-b border-gray-200 bg-white flex-wrap">
                {(shifts || []).map(s => {
                    const st = SHIFT_TYPE_STYLES[s.type] || {};
                    return (
                        <span key={s.type} className="flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 rounded border font-semibold ${st.color || 'bg-gray-50 border-gray-200'}`}>{st.code}</span>
                            {typeLabel(s.type)} {s.start.slice(0, 5)}–{s.end.slice(0, 5)}
                        </span>
                    );
                })}
                <span className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${SHIFT_TYPE_STYLES['О'].color}`}>О</span>
                    Отсыпной
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded border font-semibold bg-slate-50 text-slate-400 border-slate-200">В</span>
                    Выходной
                </span>
                <span className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${SHIFT_TYPE_STYLES['Б'].color}`}>Б</span>
                    Больничный
                </span>
                <span className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${SHIFT_TYPE_STYLES['ОТ'].color}`}>ОТ</span>
                    Отпуск
                </span>
                <span className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${SHIFT_TYPE_STYLES['А'].color}`}>А</span>
                    <span className={`px-1.5 py-0.5 rounded border font-semibold ${SHIFT_TYPE_STYLES['ож'].color}`}>ож</span>
                    Другое отсутствие
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded border-2 border-dashed border-teal-400 text-teal-600 font-semibold">Д</span>
                    Замена
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-700 font-semibold line-through decoration-2">Д</span>
                    Снят со смены
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="relative px-1.5 py-0.5 rounded border-2 border-orange-400 bg-white font-semibold">
                        Д<span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-orange-400"></span>
                    </span>
                    Нарушение отдыха
                </span>

            </div>
        );
    };

    // ── Рендер: По линиям (Д и Н вертикально) ──
    const renderLinesView = () => (
        <table className="border-separate border-spacing-0 text-center w-full min-w-max">
            <thead className="sticky top-0 z-20 bg-white">
            <tr>
                <th
                    className="sticky left-0 z-40 bg-white p-2 text-left border-r border-b font-semibold text-sm text-gray-600 w-[140px] min-w-[140px]">
                    Линия
                </th>
                {Array.from({length: daysInMonth}).map((_, i) => {
                    const [y, m] = selectedMonth ? selectedMonth.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
                    const date = new Date(y, m - 1, i + 1);
                    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                    let people = 0, staff = 0;
                    let hasNormInDay = false;
                    lines.forEach(line => {
                        const cell = planByLine[line.id]?.[i];
                        if (cell) {
                            [cell.DAY, cell.NIGHT].forEach(c => {
                                if (c) {
                                    people += c.employeeIds.length;
                                    if (c.staffCount != null && c.staffCount > 0) {
                                        hasNormInDay = true;
                                        staff += c.staffCount;
                                    }
                                }
                            });
                        }
                    });
                    return (
                        <th key={i}
                            className={`p-1 border-r border-b text-[13px] font-medium min-w-[96px] w-[96px]`}>
                            <span className={`${isWeekend ? 'text-rose-500 bg-white' : 'text-gray-600 bg-white'}`}>
                                {String(i + 1).padStart(2, '0')} {WEEKDAYS_SHORT[date.getDay()]}
                            </span>
                            <div className={`text-[11px] font-normal opacity-100 ${hasNormInDay && people < staff ? 'text-rose-600' : 'text-gray-500'}`}>
                                {people}{hasNormInDay ? `/${staff}` : ''}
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
                        <div className="text-[12px] text-gray-500">{line.id}</div>
                    </td>
                    {Array.from({length: daysInMonth}).map((_, dayIdx) => {
                        const dayData = planByLine[line.id]?.[dayIdx] || {DAY: null, NIGHT: null};
                        return (
                            <td key={dayIdx} className="p-[2px] border-r border-b border-gray-100 align-top min-w-[96px] w-[96px]">
                                <div className="flex flex-col gap-[2px] my-2">
                                    <ShiftCell
                                        cellData={dayData.DAY}
                                        shiftType="DAY"
                                        showPeople={showPeople}
                                        employeesById={employeesById}
                                        violation={!!(dayData.DAY && warningShiftIds.has(dayData.DAY.id))}
                                        selected={selectedShift && selectedShift.lineId === line.id && selectedShift.dayIdx === dayIdx && selectedShift.type === 'DAY'}
                                        onClick={() => dayData.DAY
                                            ? selectShift(line.id, dayIdx, 'DAY')
                                            : openAssign(line.id, dayIdx, 'DAY')}
                                    />
                                    <ShiftCell
                                        cellData={dayData.NIGHT}
                                        shiftType="NIGHT"
                                        showPeople={showPeople}
                                        employeesById={employeesById}
                                        violation={!!(dayData.NIGHT && warningShiftIds.has(dayData.NIGHT.id))}
                                        selected={selectedShift && selectedShift.lineId === line.id && selectedShift.dayIdx === dayIdx && selectedShift.type === 'NIGHT'}
                                        onClick={() => dayData.NIGHT
                                            ? selectShift(line.id, dayIdx, 'NIGHT')
                                            : openAssign(line.id, dayIdx, 'NIGHT')}
                                    />
                                </div>
                            </td>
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
                    const isCursorCol = activeWarning && viewMode === 'employees'
                        && activeWarning.date && Number(activeWarning.date.slice(-2)) - 1 === i;
                    return (
                        <th key={i}
                            className={`p-1 border-r border-b border-gray-300 text-[13px] font-medium min-w-[52px] w-[52px]
                                ${isCursorCol ? 'bg-orange-50 text-orange-600' : isWeekend ? 'text-rose-400 bg-white' : 'text-gray-500 bg-white'}`}>
                            {String(i + 1).padStart(2, '0')}
                            <div className="text-[11px]">{WEEKDAYS_SHORT[date.getDay()]}</div>
                        </th>
                    );
                })}
            </tr>
            </thead>
            <tbody>
            {brigades.map(crew => (
                <React.Fragment key={crew.id}>
                    {/* Заголовок бригады: первая ячейка прибита слева, остальные — прозрачный фон */}
                    <tr>
                        <td
                            className="sticky left-0 z-10 bg-gray-50 px-2 py-1 text-left text-[12px] font-semibold text-gray-500 border-y border-gray-200 w-[230px] min-w-[220px]"
                        >
                            <div className="truncate">
                                {crew.name} · {lines.find(l => l.id === crew.lineId)?.name} · {crew.employees.length} сотрудников
                            </div>
                        </td>
                        <td colSpan={daysInMonth} className="bg-gray-50 border-y border-gray-200"></td>
                    </tr>
                    {crew.employees.map(emp => {
                        const row = planByEmp[emp.id] || [];
                        const empViolations = violationsByEmpId[emp.id] || [];
                        const shiftCount = row.filter(v => v === 'DAY' || v === 'NIGHT').length;
                        const empHours = row.reduce((sum, v) => sum + (hoursByType[v] || 0), 0);
                        return (
                            <tr key={emp.id} className="bg-white">
                                <td
                                    onClick={() => selectEmployee(emp.id)}
                                    className={`sticky left-0 z-20 px-2 py-1 border-r border-b border-gray-200 text-left cursor-pointer transition-colors
                                        ${selectedEmployeeId === emp.id ? 'bg-blue-50' : 'bg-white hover:bg-gray-50'}`}
                                >
                                    <div className="text-[13px] font-medium text-gray-800 truncate w-full">
                                        <span className="text-blue-800">{emp.id}</span> {emp.fullName}
                                        {empViolations.length > 0 && (
                                            <i className="fa-solid fa-triangle-exclamation text-[10px] text-orange-500 ml-1"
                                               title={empViolations.map(w => w.message).join('\n')}></i>
                                        )}
                                    </div>
                                    <div className="text-[12px] text-gray-500">{shiftCount} {shiftPlural(shiftCount)} · {empHours} ч</div>
                                </td>
                                {Array.from({length: daysInMonth}).map((_, dayIdx) => {
                                    const dayCode = row[dayIdx] || '';
                                    const part = employeeShiftIndex[emp.id]?.[dayIdx];
                                    const cellViolation = !!(
                                        (part && warningShiftIds.has(part.shiftId))
                                        || (activeViolationCell && activeViolationCell.empId === emp.id && activeViolationCell.dayIdx === dayIdx)
                                    );
                                    return (
                                        <td key={dayIdx} className="p-[1px] border-b border-gray-100 min-w-[52px] w-[52px]">
                                            <EmployeeDayCell
                                                code={dayCode}
                                                shiftTypes={shiftTypes}
                                                participation={part}
                                                crewName={part ? crewNameByShiftId[part.shiftId] : undefined}
                                                hours={part ? hoursByType[part.type] : undefined}
                                                selected={selectedEmployeeId === emp.id}
                                                violation={cellViolation}
                                                onClick={() => handleCellClick(emp, dayIdx)}
                                                onContextMenu={(e) => e.preventDefault()}
                                            />
                                        </td>
                                    );
                                })}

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

                    <div className="px-10 py-6 ">
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-xl font-bold">График бригад</span>
                            {renderBadges()}
                        </div>
                    </div>

                    {/* Фильтры */}
                    <div className="px-10 mb-4">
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
                                <span
                                    className="px-3 text-[0.950rem] font-medium text-gray-600 border-r border-gray-200">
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
                                text={isInitLoading ? "Формируем..." : "Сформировать график"}
                            />

                            <button
                                onClick={() => setShowPeople(v => !v)}
                                title={showPeople ? "Скрыть людей на карточках смен" : "Показывать людей на карточках смен"}
                                className={`px-3 h-[32px] rounded-md border text-[0.800rem] font-medium flex items-center gap-1.5 transition-colors
                                    ${showPeople
                                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                            >
                                <i className={`fa-solid ${showPeople ? 'fa-users-viewfinder' : 'fa-users'}`}></i>
                                Люди на карточках
                            </button>

                        </div>
                    </div>

                    {/* Жёлтая полоса: табель недоступен / нет строк за месяц */}
                    {absenceWarning && (
                        <div
                            className="mx-10 mb-1 px-3 py-2 rounded bg-yellow-50 border border-yellow-200 text-yellow-800 text-sm">
                            <i className="fa-solid fa-circle-info mr-1.5"></i>
                            {absenceWarning}
                        </div>
                    )}

                    {renderLegend()}

                    <div className="flex-1 flex min-h-0 overflow-hidden">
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
                                violationsByEmpId={violationsByEmpId}
                                violations={selectedShiftViolations}
                                available={getAvailableEmployees(selectedShift.dayIdx, selectedShift.type)}
                                busy={loading.isLoading}
                                onClose={() => setSelectedShift(null)}
                                onTogglePinned={handleTogglePinned}
                                onDelete={handleDeleteShift}
                                onChangeCrew={handleChangeCrew}
                                onRemoveEmployee={handleRemoveEmployee}
                                onReplaceEmployee={handleReplaceEmployee}
                                onReturnEmployee={handleReturnEmployee}
                                onAddEmployee={handleAddEmployee}
                                onOpenEmployee={(id) => selectEmployee(id)}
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
                                violations={employeeViolations}
                                busy={loading.isLoading}
                                onClose={() => setSelectedEmployeeId(null)}
                                onMoveCrew={handleMoveCrew}
                            />
                        )}
                    </div>
                </div>
            </div>

            {/* Модалка: поставить бригаду на пустой слот */}
            <AssignCrewModal
                slot={assignSlot}
                month={selectedMonth}
                shifts={shifts}
                lines={lines}
                brigades={brigades}
                planByLine={planByLine}
                busy={loading.isLoading}
                value={assignCrewId}
                onChange={setAssignCrewId}
                onClose={() => setAssignSlot(null)}
                onAssign={handleAssign}
            />

            {/* Модалка: действие по клетке сотрудника */}
            <DayCellActionModal
                action={cellAction}
                month={selectedMonth}
                employeesById={employeesById}
                available={cellActionAvailable}
                busy={loading.isLoading}
                onReplace={handleCellReplace}
                onReturn={handleCellReturn}
                onAdd={handleCellAdd}
                onClose={() => setCellAction(null)}
            />

            {loading.isLoading && (
                <div className="fixed inset-0 bg-gray-900/40 z-[200] flex items-center justify-center">
                    <div className="bg-white rounded-lg shadow-xl px-6 py-4 text-sm text-gray-700 flex items-center gap-3">
                        <i className="fa-solid fa-spinner fa-spin text-blue-600"></i>
                        {loading.message}
                    </div>
                </div>
            )}

            {isModalError &&
                <ModalNotifyError title={"Ошибка"} message={modalMessage} onClose={() => setIsModalError(false)}/>}
            {isModalNotify &&
                <ModalNotify title={"Результат операции"} message={modalMessage} onClose={() => setIsModalNotify(false)}/>}
        </>
    );
}

export default observer(EmployeePlanningPage);
