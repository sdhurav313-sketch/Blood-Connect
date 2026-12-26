
const db = require('../config/db');

// ========================================
// GET NOTIFICATIONS FOR LOGGED-IN USER
// ========================================

const getNotifications = (req, res) => {
    const userId = req.user.user_id;

    if (!userId) {
        return res.status(401).json({
            message: 'User authentication required.'
        });
    }

    const sql = `
        SELECT
            notification_id,
            notification_type,
            is_read,
            created_at
        FROM notifications
        WHERE user_id = ?
        ORDER BY created_at DESC
    `;

    db.query(sql, [userId], (err, results) => {
        if (err) {
            console.error(
                'Notification retrieval error:',
                err.message
            );

            return res.status(500).json({
                message: 'Failed to retrieve notifications.'
            });
        }

        return res.status(200).json({
            message: 'Notifications retrieved successfully.',
            notifications: results
        });
    });
};


// ========================================
// MARK ONE NOTIFICATION AS READ
// ========================================

const markNotificationAsRead = (req, res) => {
    const userId = req.user.user_id;
    const notificationId = Number(req.params.notificationId);

    if (!userId) {
        return res.status(401).json({
            message: 'User authentication required.'
        });
    }

    if (
        !Number.isInteger(notificationId) ||
        notificationId <= 0
    ) {
        return res.status(400).json({
            message: 'Invalid notification ID.'
        });
    }

    // Update only the logged-in user's notification.
    const sql = `
        UPDATE notifications
        SET is_read = 1
        WHERE notification_id = ?
          AND user_id = ?
    `;

    db.query(
        sql,
        [notificationId, userId],
        (err, result) => {
            if (err) {
                console.error(
                    'Mark notification as read error:',
                    err.message
                );

                return res.status(500).json({
                    message: 'Unable to update notification.'
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message:
                        'Notification not found or you do not have permission to modify it.'
                });
            }

            return res.status(200).json({
                message: 'Notification marked as read successfully.',
                notification_id: notificationId,
                is_read: 1
            });
        }
    );
};


// ========================================
// EXPORT CONTROLLERS
// ========================================

module.exports = {
    getNotifications,
    markNotificationAsRead
};
