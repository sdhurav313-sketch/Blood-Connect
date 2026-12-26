/**
 * India NBTC Whole-Blood Donation Recovery Rules:
 * - Female donors: 120 days minimum interval
 * - Male / Other donors: 90 days minimum interval
 */
function getCooldownStatus(lastDonationDate, gender = 'Male') {
    if (!lastDonationDate) {
        return {
            inCooldown: false,
            requiredDays: String(gender).toLowerCase() === 'female' ? 120 : 90,
            daysElapsed: null,
            daysRemaining: 0,
            eligibleDate: null
        };
    }

    const requiredDays = String(gender).toLowerCase() === 'female' ? 120 : 90;
    const lastDate = new Date(lastDonationDate);
    if (Number.isNaN(lastDate.getTime())) {
        return {
            inCooldown: false,
            requiredDays,
            daysElapsed: null,
            daysRemaining: 0,
            eligibleDate: null
        };
    }

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const donationMidnight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate());

    const msPerDay = 24 * 60 * 60 * 1000;
    const daysElapsed = Math.floor((todayMidnight - donationMidnight) / msPerDay);

    if (daysElapsed < requiredDays) {
        const daysRemaining = requiredDays - daysElapsed;
        const eligibleDateObj = new Date(donationMidnight.getTime() + requiredDays * msPerDay);
        const eligibleDate = eligibleDateObj.toISOString().split('T')[0];

        return {
            inCooldown: true,
            requiredDays,
            daysElapsed: Math.max(0, daysElapsed),
            daysRemaining,
            eligibleDate
        };
    }

    return {
        inCooldown: false,
        requiredDays,
        daysElapsed,
        daysRemaining: 0,
        eligibleDate: null
    };
}

module.exports = { getCooldownStatus };