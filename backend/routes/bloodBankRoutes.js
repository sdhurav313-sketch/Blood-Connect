const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/authMiddleware');
const bloodBankController = require('../controllers/bloodBankController');

const bloodBankOnly = (req, res, next) => {
  if (req.user.role !== 'blood_bank') {
    return res.status(403).json({ success: false, message: 'Access denied. Blood Bank privileges required.' });
  }
  next();
};

router.get('/nearby-stock', verifyToken, bloodBankController.getNearbyStock);
router.post('/escalate', verifyToken, bloodBankController.createStockEscalation);

router.get('/dashboard', verifyToken, bloodBankOnly, bloodBankController.getDashboard);
router.put('/escalations/:escalation_id', verifyToken, bloodBankOnly, bloodBankController.updateEscalationStatus);
router.post('/shortage-alert', verifyToken, bloodBankOnly, bloodBankController.triggerShortageAlert);
router.post('/quarantine', verifyToken, bloodBankOnly, bloodBankController.logQuarantineUnit);
router.put('/screening/:unit_id', verifyToken, bloodBankOnly, bloodBankController.submitTtiScreening);
router.put('/recall-followup/:unit_id', verifyToken, bloodBankOnly, bloodBankController.updateRecallFollowUp);

module.exports = router;