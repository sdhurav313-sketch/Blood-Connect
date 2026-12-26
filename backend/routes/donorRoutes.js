const express = require('express');

const {
    saveDonorProfile,
    searchDonors,
    getDonorProfile,
    getDonorDashboardStats,
    getDonationHistory
} = require('../controllers/donorController');

const { verifyToken } = require('../middleware/authMiddleware');

const router = express.Router();

// Allow only donor accounts to save or update donor profiles.
const verifyDonor = (req, res, next) => {
    if (req.user.role !== 'donor') {
        return res.status(403).json({
            message: 'Only donors can access this feature.'
        });
    }

    next();
};

// Allow only donors and requesters to search for donors.
const verifyDonorOrRequester = (req, res, next) => {
    if (!['donor', 'requester'].includes(req.user.role)) {
        return res.status(403).json({
            message: 'You are not authorized to search donors.'
        });
    }

    next();
};

// Save or update the logged-in donor's profile.
router.post(
    '/profile',
    verifyToken,
    verifyDonor,
    saveDonorProfile
);

// Retrieve the logged-in donor's own profile.
// The controller checks that the requested ID matches the JWT user ID.
router.get(
    '/profile/:userId',
    verifyToken,
    verifyDonor,
    getDonorProfile
);

// Search donors - authenticated donors and requesters only.
router.get(
    '/search',
    verifyToken,
    verifyDonorOrRequester,
    searchDonors
);

// Donor dashboard statistics - authenticated donors only.
router.get(
    '/dashboard-stats',
    verifyToken,
    verifyDonor,
    getDonorDashboardStats
);

// Donor donation history - authenticated donors only.
router.get(
    '/donation-history',
    verifyToken,
    verifyDonor,
    getDonationHistory
);

module.exports = router;