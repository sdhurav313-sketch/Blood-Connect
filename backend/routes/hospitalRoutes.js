
const express = require('express');

const {
    getHospitalDashboard,
    getHospitalRequests,
    updateHospitalRequestStatus
} = require('../controllers/hospitalController');

const {
    verifyToken
} = require('../middleware/authMiddleware');

const router = express.Router();


// ========================================
// HOSPITAL ROLE MIDDLEWARE
// ========================================

const hospitalOnly = (req, res, next) => {
    if (!req.user || req.user.role !== 'hospital') {
        return res.status(403).json({
            message: 'Access denied. Hospital account required.'
        });
    }

    next();
};


// All routes require authentication and hospital role
router.use(verifyToken, hospitalOnly);


// Hospital dashboard
router.get('/dashboard', getHospitalDashboard);


// Blood requests assigned to hospital
router.get('/requests', getHospitalRequests);


// Update progress of an assigned blood request
router.put(
    '/requests/:requestId/status',
    updateHospitalRequestStatus
);


module.exports = router;
