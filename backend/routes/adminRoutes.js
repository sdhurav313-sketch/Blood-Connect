const express = require('express');
const router = express.Router();

const {
    getDashboardStats,
    getAllHospitals,
    approveHospital,
    rejectHospital,
    updateHospitalStatus,
    getEcosystemGovernance,
    verifyBloodBank,
    verifyNgo
} = require('../controllers/adminController');

const { verifyToken } = require('../middleware/authMiddleware');

// All routes below require an authenticated admin.
const adminOnly = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({
            message: 'Access denied. Admin privileges required.'
        });
    }

    next();
};

router.use(verifyToken, adminOnly);

// Dashboard statistics
router.get('/stats', getDashboardStats);

// Hospital verification
router.get('/hospitals', getAllHospitals);

router.put('/hospitals/:hospitalId/approve', approveHospital);

router.put('/hospitals/:hospitalId/reject', rejectHospital);

// Activate or deactivate an approved hospital
router.put(
    '/hospitals/:hospitalId/status',
    updateHospitalStatus
);

// NBTC Ecosystem Governance (Blood Banks, NGOs, Camps & TTI Recall Audit)
router.get('/ecosystem-governance', getEcosystemGovernance);

router.put('/blood-banks/:blood_bank_id/verify', verifyBloodBank);

router.put('/ngos/:ngo_id/verify', verifyNgo);

module.exports = router;