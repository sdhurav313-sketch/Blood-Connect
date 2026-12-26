
const express = require('express');

const router = express.Router();

const {
    getDonorRequests,
    respondToBloodRequest
} = require('../controllers/donorRequestController');

const {
    verifyToken
} = require('../middleware/authMiddleware');


// ========================================
// DONOR ROLE PROTECTION
// ========================================

const donorOnly = (req, res, next) => {

    if (!req.user || req.user.role !== 'donor') {
        return res.status(403).json({
            message: 'Access denied. Donor account required.'
        });
    }

    next();
};


// All donor request routes require authentication.
router.use(verifyToken, donorOnly);


// Get requests assigned to logged-in donor.
router.get('/', getDonorRequests);


// Accept or decline an assigned blood request.
router.post('/:requestId/respond', respondToBloodRequest);


module.exports = router;
