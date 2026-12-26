
const express = require('express');

const {
    getNotifications,
    markNotificationAsRead
} = require('../controllers/notificationController');

const {
    verifyToken
} = require('../middleware/authMiddleware');

const router = express.Router();


// ========================================
// TEST NOTIFICATION API
// ========================================

router.get('/test', (req, res) => {
    res.json({
        message: 'Notification route is working'
    });
});


// ========================================
// AUTHENTICATED NOTIFICATION ROUTES
// ========================================

// Only logged-in users can access these routes.
router.use(verifyToken);


// Retrieve notifications for the logged-in user.
router.get('/', getNotifications);


// Mark a specific notification as read.
router.put(
    '/:notificationId/read',
    markNotificationAsRead
);


module.exports = router;
