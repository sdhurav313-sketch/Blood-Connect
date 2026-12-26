
const express = require('express');

const {
    createBloodRequest,
    getMyBloodRequests,
    getNearbyHospitals
} = require('../controllers/requestController');

const {
    getMyRequestStatistics
} = require('../controllers/requestStatisticsController');

const {
    verifyToken
} = require('../middleware/authMiddleware');

const router = express.Router();

// Only requester accounts can access these features.
const verifyRequester = (req, res, next) => {

    if (!req.user || req.user.role !== 'requester') {
        return res.status(403).json({
            message: 'Only requesters can access this feature.'
        });
    }

    next();
};

// Temporary route test
router.get('/test', (req, res) => {
    res.json({
        message: 'Request route is registered'
    });
});

// Find nearby approved hospitals.
router.get(
    '/nearby-hospitals',
    verifyToken,
    verifyRequester,
    getNearbyHospitals
);

// Create blood request.
router.post(
    '/',
    verifyToken,
    verifyRequester,
    createBloodRequest
);

// Request history.
router.get(
    '/my-requests',
    verifyToken,
    verifyRequester,
    getMyBloodRequests
);

// Requester statistics.
router.get(
    '/my-statistics',
    verifyToken,
    verifyRequester,
    getMyRequestStatistics
);

module.exports = router;
