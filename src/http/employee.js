import axios from "axios";
import AuthService from "../services/AuthService";

export const API_URL_EMPLOYEE = `${process.env.REACT_APP_API_EMPLOYEE_URL || "http://localhost:8081"}`;

const $apiEmployee = axios.create({
    withCredentials: true,
    baseURL: API_URL_EMPLOYEE
});

$apiEmployee.interceptors.request.use((config) => {
    const sessionId = sessionStorage.getItem('solverSessionId');
    if (sessionId) {
        config.headers['X-Session-Id'] = sessionId;
    }

    // Извлекаем username из токена, если есть
    const token = localStorage.getItem('tokenAutomationProduction');
    if (token) {
        const decoded = AuthService.decodeToken(token);
        if (decoded?.username) {
            config.headers['X-Username'] = decoded.username;
        }
    }

    return config;
});

export default $apiEmployee;
