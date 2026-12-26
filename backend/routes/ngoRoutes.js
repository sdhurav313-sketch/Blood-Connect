const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const verifyToken = typeof authMiddleware === 'function' ? authMiddleware : authMiddleware.verifyToken;

const {
  getNgoDashboard,
  createCamp,
  updateCampPartnership,
  getActiveCamps,
  rsvpCamp
} = require('../controllers/ngoCampController');

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied for this role.' });
    }
    next();
  };
}

// NGO Portal Routes
router.get('/dashboard', verifyToken, requireRole('ngo'), getNgoDashboard);
router.post('/camps', verifyToken, requireRole('ngo'), createCamp);

// Blood Bank Partner Approval Route
router.put('/camps/:camp_id/partnership', verifyToken, requireRole('blood_bank'), updateCampPartnership);

// Donor Camp Discovery & RSVP Routes
router.get('/camps/active', verifyToken, getActiveCamps);
router.post('/camps/:camp_id/rsvp', verifyToken, requireRole('donor'), rsvpCamp);

module.exports = router;