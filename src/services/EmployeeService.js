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
    // Мутации (все отвечают свежим RotationResponse)
    // ─────────────────────────────────────────────

    /** Поставить бригаду на пустой слот линии (409, если смена там уже есть). */
    static async addCrewShift(request) {
        return $apiEmployee.post(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts`, request);
    }

    /** Перенести смену / дать ей другую бригаду (409, если закреплена). */
    static async moveCrewShift(crewShiftId, request) {
        return $apiEmployee.put(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}`, request);
    }

    /** Удалить смену (409, если закреплена). */
    static async removeCrewShift(crewShiftId) {
        return $apiEmployee.delete(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}`);
    }

    /** Закрепить / открепить смену. Закреплённую нельзя переносить и удалять. */
    static async setCrewShiftPinned(crewShiftId, pinned) {
        return $apiEmployee.put(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}/pinned`, {pinned});
    }

    /** Сотрудник работает эту смену: «Вернуть» для снятого или «Добавить» для подмены. */
    static async addEmployeeToShift(crewShiftId, employeeId) {
        return $apiEmployee.put(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}/employees/${employeeId}`);
    }

    /** Сотрудник не работает эту смену (снять). */
    static async removeEmployeeFromShift(crewShiftId, employeeId) {
        return $apiEmployee.delete(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}/employees/${employeeId}`);
    }

    /** Замена одним шагом: employeeId не работает, substituteId работает вместо него. */
    static async replaceEmployee(crewShiftId, employeeId, substituteId) {
        return $apiEmployee.post(`${API_URL_EMPLOYEE}/crew-schedules/crew-shifts/${encodeURIComponent(crewShiftId)}/replacements`,
            {employeeId, substituteId});
    }

    /** Перевод сотрудника в другую бригаду: from null — весь месяц. */
    static async moveEmployee(employeeId, crewId, from = null) {
        return $apiEmployee.put(`${API_URL_EMPLOYEE}/crew-schedules/employees/${employeeId}/crew`, {crewId, from});
    }

    // ─────────────────────────────────────────────
    // Парсеры (статические, как в ScheduleService)
    // ─────────────────────────────────────────────

    static daysInMonth(month) {
        return moment(month, 'YYYY-MM').daysInMonth();
    }

    /** Линии как в бэкенде: [{id, krc, name}] */
    static parseLines(json) {
        return (json.lines || []).map(l => ({id: l.id, krc: l.krc, name: l.name}));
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
                fullName: EmployeeService.formatFullName(e.fullName),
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

    /** Быстрый поиск сотрудника по числовому id */
    static parseEmployeeMap(json) {
        const map = {};
        (json.employees || []).forEach(e => {
            map[e.id] = {
                id: e.id,
                fullName: EmployeeService.formatFullName(e.fullName),
                position: e.position || null,
            };
        });
        return map;
    }

    /** Справочник смен как в бэкенде: [{type, start, end, sng, hours}] */
    static parseShifts(json) {
        return json.shifts || [];
    }

    /**
     * План «по линиям»: plan[lineId] = массив длиной в месяц,
     * каждый элемент {DAY: cell|null, NIGHT: cell|null} — поля как в crewShift бэкенда.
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
                staffCount: cs.staffCount,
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
     * В ячейке — значение бэкенда: "DAY"/"NIGHT", код отсутствия ("Б","ОТ","А","ож") или "".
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
                const code = a.code || 'ПР';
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

    /**
     * Индекс «сотрудник → день → участие в смене»:
     * map[empId][dayIdx] = {shiftId, shiftCrewId, type, status}
     * status: 'normal' — работает в своей бригаде, 'extra' — добавлен как замена,
     * 'removed' — снят со смены вручную.
     */
    static parseEmployeeShiftIndex(json) {
        const map = {};
        const ensure = (id) => map[id] || (map[id] = {});
        (json.crewShifts || []).forEach(cs => {
            const idx = Number(cs.date.slice(-2)) - 1;
            if (idx < 0) return;
            const crewId = cs.crew ? cs.crew.id : null;
            (cs.employeeIds || []).forEach(id => {
                ensure(id)[idx] = {shiftId: cs.id, shiftCrewId: crewId, type: cs.type, status: 'normal'};
            });
            (cs.extraEmployeeIds || []).forEach(id => {
                ensure(id)[idx] = {shiftId: cs.id, shiftCrewId: crewId, type: cs.type, status: 'extra'};
            });
            (cs.absentEmployeeIds || []).forEach(id => {
                ensure(id)[idx] = {shiftId: cs.id, shiftCrewId: crewId, type: cs.type, status: 'removed'};
            });
        });
        return map;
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

    /** Warnings ротации → [{index, message, crewShiftId, employeeId, date}] */
    static buildWarningsIndex(rotationJson) {
        return (rotationJson.warnings || []).map((w, i) => ({
            index: i,
            message: w.message || w.text || w.description || JSON.stringify(w),
            crewShiftId: w.crewShiftId || (w.crewShift && w.crewShift.id) || w.shiftId || null,
            employeeId: w.employeeId || (w.employee && (w.employee.id ?? w.employeeId)) || null,
            date: w.date || (w.crewShift && w.crewShift.date) || null,
            raw: w,
        }));
    }

    /** ФИО в человекочитаемом виде: первая буква заглавная, остальные строчные */
    static formatFullName(raw) {
        const s = (raw || '').trim();
        if (!s) return '';
        return s
            .toLowerCase()
            .split(' ')
            .map(w => w ? w[0].toUpperCase() + w.slice(1) : w)
            .join(' ');
    }

    /**
     * Предупреждение о табеле для жёлтой полосы над графиком.
     * Если бэкенд отдаёт своё сообщение (warning/message/error) — используем его,
     * иначе собираем стандартный текст по месяцу. Верни null, если поля нет.
     */
    static parseAbsenceWarning(rotationJson) {
        const a = rotationJson.absences;
        if (!a) return null;
        const msg = a.warning || a.message || a.error;
        if (msg) return typeof msg === 'string' ? msg : JSON.stringify(msg);
        if (a.status === 'NO_DATA' || a.available === false) {
            return `В табеле нет строк за ${rotationJson.month}. Отсутствия сотрудников неизвестны.`;
        }
        return null;
    }

}
