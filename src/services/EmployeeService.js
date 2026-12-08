import $apiEmployee, {API_URL_EMPLOYEE} from "../http/employee";
import moment from "moment";

export default class EmployeeService {

    // ─────────────────────────────────────────────
    // Базовые API запросы
    // ─────────────────────────────────────────────

    static async getSchedule() {
        return $apiEmployee.get(`${API_URL_EMPLOYEE}/crew-schedules`);
    }

    static async getRotation() {
        return $apiEmployee.get(`${API_URL_EMPLOYEE}/crew-schedules/rotation`);
    }

    static async init(month, generate = false) {
        return $apiEmployee.post(`${API_URL_EMPLOYEE}/crew-schedules/init`, null, {
            params: {month, generate}
        });
    }

    static async generate(request = {lineId: null, from: null, to: null, overwritePinned: false}) {
        return $apiEmployee.post(`${API_URL_EMPLOYEE}/crew-schedules/generate`, request);
    }

    // ─────────────────────────────────────────────
    // Парсеры (статические, как в ScheduleService)
    // ─────────────────────────────────────────────

    static daysInMonth(month) {
        return moment(month, 'YYYY-MM').daysInMonth();
    }

    /** Линии как в бэкенде: [{id, krc, name}] */
    static parseLines(json) {
        return (json.lines || []).map(l => ({
            id: l.id,
            krc: l.krc,
            name: l.name,
        }));
    }

    /**
     * Бригады с живыми сотрудниками:
     * [{id, name, staffCount, lineId, employees: [{id, fullName, position, crewId, absences}]}]
     */
    static parseBrigades(json) {
        const byCrew = {};
        (json.employees || []).forEach(e => {
            const crewId = e.crew && e.crew.id;
            if (!crewId) return;
            if (!byCrew[crewId]) byCrew[crewId] = [];
            byCrew[crewId].push({
                id: e.id,
                fullName: e.fullName,
                position: e.position || null,
                crewId: crewId,
                absences: e.absences || [],
            });
        });

        return (json.crews || []).map(c => ({
            id: c.id,
            name: c.name,
            staffCount: c.staffCount,
            lineId: c.lineId,
            employees: byCrew[c.id] || [],
        }));
    }

    /** Быстрый поиск сотрудника по числовому id вместо getEmpById */
    static parseEmployeeMap(json) {
        const map = {};
        (json.employees || []).forEach(e => {
            map[e.id] = {id: e.id, fullName: e.fullName, position: e.position || null};
        });
        return map;
    }

    /** Справочник смен как в бэкенде: [{type, start, end, sng, hours}] */
    static parseShifts(json) {
        return json.shifts || [];
    }

    /**
     * План «по линиям»: plan[lineId] = массив длиной в месяц,
     * каждый элемент {DAY: cell|null, NIGHT: cell|null},
     * cell = {id, crewId, crewName, employeeIds, extraEmployeeIds,
     *         unavailableEmployeeIds, absentEmployeeIds, pinned, hours, start, end}
     * — поля ровно как в crewShift бэкенда.
     */
    static parseLinePlan(json) {
        const n = EmployeeService.daysInMonth(json.month);
        const plan = {};
        (json.lines || []).forEach(l => {
            plan[l.id] = Array.from({length: n}, () => ({DAY: null, NIGHT: null}));
        });

        (json.crewShifts || []).forEach(cs => {
            if (!cs.line || !cs.crew) return;
            const lineId = cs.line.id;
            if (!plan[lineId]) plan[lineId] = Array.from({length: n}, () => ({DAY: null, NIGHT: null}));
            const idx = Number(cs.date.slice(-2)) - 1;
            if (idx < 0 || idx >= n) return;

            plan[lineId][idx][cs.type] = {
                id: cs.id,
                crewId: cs.crew.id,
                crewName: cs.crew.name,
                employeeIds: cs.employeeIds || [],
                extraEmployeeIds: cs.extraEmployeeIds || [],
                unavailableEmployeeIds: cs.unavailableEmployeeIds || [],
                absentEmployeeIds: cs.absentEmployeeIds || [],
                pinned: !!cs.pinned,
                hours: cs.hours,
                start: cs.start,
                end: cs.end,
            };
        });
        return plan;
    }

    /**
     * План «по сотрудникам»: plan[employeeId] = массив длиной в месяц.
     * В ячейке лежит то, что прислал бэкенд:
     *   - "DAY" / "NIGHT" — сотрудник в смене из crewShifts;
     *   - код отсутствия из absences.code ("Б", "О", "А", "ож") — перекрывает смену;
     *   - "" — дня нет в данных.
     */
    static parseEmployeePlan(json) {
        const n = EmployeeService.daysInMonth(json.month);
        const plan = {};

        (json.employees || []).forEach(e => {
            plan[e.id] = Array(n).fill('');
        });

        (json.crewShifts || []).forEach(cs => {
            const idx = Number(cs.date.slice(-2)) - 1;
            if (idx < 0 || idx >= n) return;
            (cs.employeeIds || []).forEach(id => {
                if (plan[id]) plan[id][idx] = cs.type;
            });
        });

        (json.employees || []).forEach(e => {
            (e.absences || []).forEach(a => {
                const code = a.code || a.type;
                const from = moment(a.from);
                const to = moment(a.to);
                for (let d = from.clone(); d.isSameOrBefore(to); d.add(1, 'day')) {
                    if (d.format('YYYY-MM') !== json.month) continue;
                    if (plan[e.id]) plan[e.id][d.date() - 1] = code;
                }
            });
        });

        return plan;
    }

    /** Метаданные версии: sessionId, versionId, warnings, сводка отсутствий */
    static parseMeta(rotationJson) {
        return {
            sessionId: rotationJson.sessionId || null,
            versionId: rotationJson.versionId || null,
            month: rotationJson.month || null,
            warnings: rotationJson.warnings || [],
            absences: rotationJson.absences || null,
        };
    }
}
