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
// Справочники
// ─────────────────────────────────────────────
// Ключи = значения бэкенда: crewShifts.type ("DAY"/"NIGHT") и absences.code ("Б","О","А","ож")
// Внешний вид и время смен подтягиваются из ответа бэкенда (shifts) в getShiftTypes.
const SHIFT_TYPE_STYLES = {
    DAY: {code: 'Д', color: 'bg-yellow-100 text-yellow-700 border-yellow-400'},
    NIGHT: {code: 'Н', color: 'bg-zinc-200 text-zinc-700 border-zinc-400'},
    'Б': {code: 'Б', color: 'bg-rose-100 text-rose-700 border-rose-300'},
    'О': {code: 'О', color: 'bg-sky-100 text-sky-700 border-sky-300'},
    'А': {code: 'А', color: 'bg-amber-100 text-amber-700 border-amber-300'},
    'ож': {code: 'ож', color: 'bg-indigo-100 text-indigo-700 border-indigo-300'},
};

const ABSENCE_LABELS = {
    'Б': 'Больничный',
    'О': 'Отпуск',
    'А': 'Неявка',
    'ож': 'Отпуск по уходу за ребёнком',
};

/**
 * Легенда смен из ответа бэкенда: [{type, start, end, sng, hours}]
 * → {DAY: {code, label, color}, NIGHT: {...}, 'Б': {...}, ...}
 */
const getShiftTypes = (shifts) => {
    const types = {};
    (shifts || []).forEach(s => {
        const style = SHIFT_TYPE_STYLES[s.type] || {code: s.type, color: 'bg-gray-100 text-gray-700 border-gray-300'};
        types[s.type] = {
            ...style,
            label: `${s.type === 'DAY' ? 'Дневная' : s.type === 'NIGHT' ? 'Ночная' : s.type} ${s.start ? s.start.slice(0, 5) : ''}–${s.end ? s.end.slice(0, 5) : ''}`,
        };
    });
    Object.keys(ABSENCE_LABELS).forEach(code => {
        if (!types[code]) {
            const style = SHIFT_TYPE_STYLES[code];
            types[code] = {...style, label: ABSENCE_LABELS[code]};
        }
    });
    return types;
};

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
        groupedOptions.push({
            label: `${year} год`,
            options: yearOptions,
        });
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
// Компоненты Drag-and-Drop
// ─────────────────────────────────────────────

function DraggableEmployee({employee, sourceInfo, isOverlay = false}) {
    const {attributes, listeners, setNodeRef, transform, isDragging} = useDraggable({
        id: `drag-${employee.id}-${sourceInfo?.lineId || ''}-${sourceInfo?.dayIdx || ''}-${sourceInfo?.shift || ''}`,
        data: {employee, sourceInfo, type: 'employee-card'},
    });

    const style = {
        transform: CSS.Translate.toString(transform),
        opacity: isDragging && !isOverlay ? 0.3 : 1,
        zIndex: isDragging ? 50 : 1,
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={`w-full px-1 py-[2px] mb-[2px] text-[12px] font-medium leading-tight rounded bg-white border border-gray-300 shadow-sm cursor-grab active:cursor-grabbing truncate
                ${isOverlay ? 'ring-2 ring-blue-400 shadow-lg scale-105 z-50' : ''}`}
            title={employee.fullName}
        >
            <div>
                {employee.fullName}
            </div>

            <div></div>
        </div>
    );
}

function EmptySlot({lineId, dayIdx, shiftType, slotIdx, crewId}) {
    return (
        <div
            className={`w-full h-[18px] mb-[2px] rounded border border-dashed transition-colors`}
        />
    );
}

function BrigadeCell({lineId, dayIdx, shiftType, cellData, employeesById}) {
    const isDay = shiftType === 'DAY';
    const crewName = cellData?.crewName || '—';

    return (
        <div className={`flex flex-col p-[2px] rounded-md border min-h-[120px] transition-colors bg-stone-50 hover:bg-blue-800 hover:text-white`}>
            <div className={`text-[11px] font-bold text-center mb-1 uppercase tracking-wider`}>
                {crewName} {isDay ? <i className="fa-solid fa-sun text-yellow-400"></i> : <i className="fa-solid fa-moon text-gray-500"></i>}
            </div>
            <div className="flex flex-col gap-0.5 flex-1 text-black">
                {(cellData?.employeeIds || []).map((empId, idx) => {
                    const emp = employeesById[empId];
                    return emp ? (
                        <DraggableEmployee
                            key={empId}
                            employee={emp}
                            sourceInfo={{lineId, dayIdx, shiftType, slotIdx: idx}}
                        />
                    ) : (
                        <EmptySlot
                            key={`empty-${idx}`}
                            lineId={lineId}
                            dayIdx={dayIdx}
                            shiftType={shiftType}
                            slotIdx={idx}
                            crewId={cellData?.crewId}
                        />
                    );
                })}
                {!cellData?.employeeIds?.length && (
                    <div className="text-[10px] text-gray-400 text-center py-2">нет смены</div>
                )}
            </div>
        </div>
    );
}

function DraggableShift({shiftCode, empId, dayIdx, shiftTypes, isOverlay = false}) {
    const {attributes, listeners, setNodeRef, transform, isDragging} = useDraggable({
        id: `drag-shift-${empId}-${dayIdx}`,
        data: {empId, dayIdx, shiftCode, type: 'shift-cell'},
    });

    const style = {
        transform: CSS.Translate.toString(transform),
        opacity: isDragging && !isOverlay ? 0.3 : 1,
        zIndex: isDragging ? 50 : 1,
    };

    const shift = shiftTypes[shiftCode] || {code: '?', color: 'bg-gray-50 border-gray-100'};

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={`w-full h-full min-h-[24px] flex items-center justify-center font-semibold text-[11px] border rounded cursor-grab active:cursor-grabbing select-none ${shift.color}`}
        >
            {shift.code}
        </div>
    );
}

function EmployeeShiftCell({empId, dayIdx, shiftCode, shiftTypes, onContextMenu}) {
    return (
        <div
            onContextMenu={(e) => onContextMenu(e, empId, dayIdx)}
            className={`w-full h-full p-0.5 border-r border-b border-gray-200 transition-colors`}
        >
            {shiftCode ? (
                <DraggableShift shiftCode={shiftCode} empId={empId} dayIdx={dayIdx} shiftTypes={shiftTypes}/>
            ) : (
                <div className="w-full h-full min-h-[24px] flex items-center justify-center text-gray-300">—</div>
            )}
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

    const [isInitLoading, setIsInitLoading] = useState(false);

    const [lines, setLines] = useState([]);
    const [brigades, setBrigades] = useState([]);
    const [employeesById, setEmployeesById] = useState({});
    const [shifts, setShifts] = useState([]);
    const [planByLine, setPlanByLine] = useState({});
    const [planByEmp, setPlanByEmp] = useState({});
    const [warnings, setWarnings] = useState([]);

    const [activeDragData, setActiveDragData] = useState(null);
    const [contextMenu, setContextMenu] = useState({visible: false, x: 0, y: 0, empId: null, dayIdx: null});

    const {ref: scrollRef, onMouseDown: onScrollMouseDown, onClickCapture: onScrollClickCapture} = useDragScroll();

    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(TouchSensor, {activationConstraint: {delay: 150, tolerance: 5}})
    );

    const [hoverCell, setHoverCell] = useState({row: null, col: null});

    const [selectedMonth, setSelectedMonth] = useState(null);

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

    async function handleChangeMonth(monthValue) {
        if (!monthValue || monthValue === selectedMonth) return;
        setLoading({isLoading: true, message: "Формируем график на месяц..."});
        try {
            await EmployeeService.init(monthValue, true);
            await loadSchedule(false);
        } catch (e) {
            setModalMessage(e.response?.data?.message || e.message || "Не удалось сформировать график");
            setIsModalError(true);
        } finally {
            setLoading({isLoading: false, message: ""});
        }
    }

    const handleContextMenu = (e, empId, dayIdx) => {
        e.preventDefault();
        setContextMenu({visible: true, x: e.clientX, y: e.clientY, empId, dayIdx});
    };

    // В план кладётся значение бэкенда как есть: "DAY", "NIGHT", код отсутствия или ''
    const setShiftManually = (value) => {
        if (!contextMenu.empId) return;
        setPlanByEmp(prev => {
            const newPlan = {...prev};
            newPlan[contextMenu.empId] = [...newPlan[contextMenu.empId]];
            newPlan[contextMenu.empId][contextMenu.dayIdx] = value;
            return newPlan;
        });
        setContextMenu({...contextMenu, visible: false});
    };

    useEffect(() => {
        const close = () => setContextMenu(prev => ({...prev, visible: false}));
        document.addEventListener('click', close);
        return () => document.removeEventListener('click', close);
    }, []);

    // ── Рендер: По линиям ──
    const renderLinesView = () => (
        <table className="border-separate border-spacing-0 text-center w-full min-w-max">
            <thead className="sticky top-0 z-20 bg-white">
            <tr>
                <th rowSpan={2}
                    className="sticky left-0 z-40 bg-white p-2 text-center border-r border-b font-semibold text-sm text-gray-600 w-[120px] min-w-[120px]">
                    Линия
                </th>
                {Array.from({length: daysInMonth}).map((_, i) => {
                    const [y, m] = selectedMonth ? selectedMonth.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
                    const date = new Date(y, m - 1, i + 1);
                    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                    return (
                        <th key={i} colSpan={2}
                            className={`p-1 border-r border-b text-xs font-medium ${isWeekend ? 'bg-gray-100 text-gray-800' : 'bg-white text-gray-500'}`}>
                            {i + 1}
                            <div className="text-[9px] font-normal opacity-60">
                                {['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][date.getDay()]}
                            </div>
                        </th>
                    );
                })}
            </tr>
            <tr className="border">
                {Array.from({length: daysInMonth}).map((_, i) => (
                    <React.Fragment key={i}>
                        <th className="p-1 border-r border-b-2 text-[10px] font-medium bg-amber-50 text-blue-800 min-w-[100px] w-[100px]">Д</th>
                        <th className="p-1 border-r border-b-2 text-[10px] font-medium bg-slate-100 text-indigo-800 min-w-[100px] w-[100px]">Н</th>
                    </React.Fragment>
                ))}
            </tr>
            </thead>
            <tbody>
            {lines.map(line => (
                <tr key={line.id} className="virtual-row">
                    <td className="sticky left-0 z-30 bg-white p-2 border-r border-b border-gray-200 font-medium text-sm whitespace-nowrap">
                        {line.name}
                    </td>
                    {Array.from({length: daysInMonth}).map((_, dayIdx) => {
                        const dayData = planByLine[line.id]?.[dayIdx] || {DAY: null, NIGHT: null};
                        return (
                            <React.Fragment key={dayIdx}>
                                <td className="p-1 border-b-2 border-gray-400 align-top min-w-[100px] w-[100px]">
                                    <BrigadeCell lineId={line.id} dayIdx={dayIdx} shiftType="DAY"
                                                 cellData={dayData.DAY}
                                                 employeesById={employeesById}/>
                                </td>
                                <td className="p-1 border-r-2 border-b-2 border-gray-400 align-top bg-gray-50/20 min-w-[100px] w-[100px]">
                                    <BrigadeCell lineId={line.id} dayIdx={dayIdx} shiftType="NIGHT"
                                                 cellData={dayData.NIGHT}
                                                 employeesById={employeesById}/>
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
        <table className="border-collapse text-center w-full min-w-max">
            <thead className="sticky top-0 z-20 bg-white">
            <tr>
                <th className="sticky left-0 z-40 bg-white p-2 border-r border-b border-gray-300 font-semibold text-left text-sm text-gray-600 w-[150px] min-w-[150px]">
                    Сотрудник
                </th>
                {Array.from({length: daysInMonth}).map((_, i) => {
                    const [y, m] = selectedMonth ? selectedMonth.split('-').map(Number) : [new Date().getFullYear(), new Date().getMonth() + 1];
                    const date = new Date(y, m - 1, i + 1);
                    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
                    const isColHovered = hoverCell.col === i;

                    let bgClass = 'bg-white text-gray-500';
                    if (isWeekend) bgClass = 'bg-gray-100 text-gray-800';
                    if (isColHovered) bgClass = 'bg-blue-800 text-white';

                    return (
                        <th
                            key={i}
                            className={`p-1 border-r border-b border-gray-300 text-xs font-medium min-w-[40px] w-[40px] ${bgClass}`}
                        >
                            {i + 1}
                            <div className={`text-[11px] font-normal opacity-80 mt-0.5`}>
                                {['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][date.getDay()]}
                            </div>
                        </th>
                    );
                })}
            </tr>
            </thead>
            <tbody>
            {allEmployees.map((emp, empIndex) => {
                const isRowHovered = hoverCell.row === empIndex;

                return (
                    <tr
                        key={emp.id}
                        className="bg-white"
                        onMouseLeave={() => setHoverCell({row: null, col: null})}
                    >
                        <td className={`sticky left-0 z-30 p-1.5 border-r border-b border-gray-200 font-medium text-xs whitespace-nowrap transition-colors
                        ${isRowHovered ? 'bg-blue-800 text-white' : 'bg-white'}`}
                        >
                            {emp.fullName}
                        </td>
                        {Array.from({length: daysInMonth}).map((_, dayIdx) => {
                            const isCellHovered = hoverCell.row === empIndex && hoverCell.col === dayIdx;
                            const shiftCode = planByEmp[emp.id]?.[dayIdx] || '';

                            return (
                                <td
                                    key={dayIdx}
                                    className={`p-0 border-b border-gray-200 min-w-[40px] w-[40px] h-8 transition-colors duration-75
                                    ${isCellHovered ? 'bg-blue-800 ' : ''}`}
                                    onMouseEnter={() => setHoverCell({row: empIndex, col: dayIdx})}
                                >
                                    <EmployeeShiftCell
                                        empId={emp.id}
                                        dayIdx={dayIdx}
                                        shiftCode={shiftCode}
                                        shiftTypes={shiftTypes}
                                        onContextMenu={handleContextMenu}
                                    />
                                </td>
                            );
                        })}
                    </tr>
                );
            })}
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

                    <div
                        className="px-1 lg:px-16 pt-6 pb-2 flex flex-row gap-2 items-center justify-between text-center">
                        <span className="text-2xl font-bold">Планирование персонала </span>
                    </div>

                    {/* Фильтры */}
                    <div className="px-1 lg:px-24 pb-2">
                        <div className="text-xs text-gray-500 flex items-center gap-2 py-2">
                            Выберите тип заявки, дату и материально ответственное лицо
                        </div>

                        <div className="flex flex-row flex-wrap gap-5 items-center">

                            <div className="flex flex-row gap-3">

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
                                        if (newValue) {
                                            setSelectedMonth(newValue.value);
                                        }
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

                            <div className="inline-flex items-center h-[30px]">
                                <BlueButton
                                    onClick={handleInit}
                                    disabled={isInitLoading || !selectedMonth}
                                >
                                    {isInitLoading ? "Формируем..." : "Сформировать график"}
                                </BlueButton>
                            </div>

                            {selectedMonth && (
                                <span className="text-xs text-gray-500">
                                    Месяц: {moment(selectedMonth, "YYYY-MM").format("MMMM YYYY")}
                                </span>
                            )}


                        </div>

                        {warnings.length > 0 && (
                            <div
                                className="text-xs text-red-600 flex items-center gap-2 py-2 cursor-pointer hover:underline"
                                onClick={() => {
                                    setModalMessage(warnings.map(w => w.message || w.text || JSON.stringify(w)).join('\n'));
                                    setIsModalNotify(true);
                                }}
                            >
                                <i className="fa-solid fa-triangle-exclamation"></i>
                                Предупреждений графика: {warnings.length} — нажмите для просмотра
                            </div>
                        )}
                    </div>

                    <div className="flex-1 px-1 lg:px-20 pt-6 mb-2 bg-white relative min-h-0">
                        <div
                            ref={scrollRef}
                            onMouseDown={onScrollMouseDown}
                            onClickCapture={onScrollClickCapture}
                            className="h-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-sm cursor-grab"
                        >
                            <div className=" min-w-max">

                                {viewMode === 'lines' ? renderLinesView() : renderEmployeesView()}

                                {/* Легенда */}
                                {viewMode === 'employees' && (
                                    <div
                                        className="mt-4 flex flex-wrap gap-4 items-center text-sm bg-white p-3 rounded-lg border border-gray-200 inline-flex shadow-sm">
                                        <span className="font-medium text-gray-700">Обозначения:</span>
                                        {Object.entries(shiftTypes).map(([code, type]) => (
                                            <div key={code} className="flex items-center gap-1.5">
                                                <div
                                                    className={`w-5 h-5 border rounded flex items-center justify-center font-bold text-xs ${type.color}`}>
                                                    {type.code}
                                                </div>
                                                <span className="text-gray-600 text-xs">{type.label}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Контекстное меню: значения как в бэкенде */}
            {contextMenu.visible && viewMode === 'employees' && (
                <div
                    className="fixed bg-white border border-gray-200 shadow-xl rounded-md py-1 z-[100] w-36"
                    style={{top: contextMenu.y, left: contextMenu.x}}
                >
                    {['DAY', 'NIGHT', 'Б', 'О', 'А', 'ож', ''].map(code => {
                        const shift = shiftTypes[code] || {code: '—', label: 'Очистить', color: 'bg-gray-100'};
                        return (
                            <button
                                key={code}
                                onClick={() => setShiftManually(code)}
                                className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2"
                            >
                                <span
                                    className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] font-bold ${shift.color}`}>
                                    {shift.code}
                                </span>
                                {shift.label}
                            </button>
                        )
                    })}
                </div>
            )}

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
