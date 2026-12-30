export const validId = (id) => typeof id === "string" && /^\d{1,18}$/.test(id);
export const clean = (value, max) => (typeof value === "string" && value.trim().length <= max ? value.trim() : null);
