import axios from "axios";

const api = axios.create({
    baseURL: import.meta.env.VITE_BASE_URL ?? 'http://localhost:3000',
    timeout: 15000,
    withCredentials: true
})

export default api;
