export const meetingIdPattern = /^[a-z]{3}(?:-[a-z]{3}){2}$/;
export const monthlyFreeLimit = 30;

export function limits(plan) {
    return plan === "premium"
        ? {monthlyLimit:null, maxParticipants:100}
        : {monthlyLimit:monthlyFreeLimit, maxParticipants:10};
}

export function durationSeconds(start, end) {
    if (!start || !end) return null;
    const elapsed = new Date(end) - new Date(start);
    return Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed / 1000)) : null;
}
