
const db = require('../config/db');

// ========================================
// GET REQUESTER STATISTICS
// ========================================

const getMyRequestStatistics = (req, res) => {

    const requesterId = req.user.user_id;

    const sql = `
        SELECT

            COUNT(*) AS total_requests,

            COALESCE(
                SUM(
                    CASE
                        WHEN request_status = 'Open'
                        THEN 1 ELSE 0
                    END
                ), 0
            ) AS active_requests,

            COALESCE(
                SUM(
                    CASE
                        WHEN request_status = 'Completed'
                        THEN 1 ELSE 0
                    END
                ), 0
            ) AS completed_requests,

            COALESCE(
                SUM(
                    CASE
                        WHEN request_status = 'Cancelled'
                        THEN 1 ELSE 0
                    END
                ), 0
            ) AS cancelled_requests

        FROM blood_requests

        WHERE requester_id = ?
    `;

    db.query(sql, [requesterId], (err, results) => {

        if (err) {
            console.error('Request statistics error:', err);

            return res.status(500).json({
                message: 'Unable to retrieve request statistics.'
            });
        }

        const statistics = results[0];

        return res.status(200).json({

            message: 'Request statistics retrieved successfully.',

            statistics: {
                total_requests: Number(statistics.total_requests),
                active_requests: Number(statistics.active_requests),
                completed_requests: Number(statistics.completed_requests),
                cancelled_requests: Number(statistics.cancelled_requests)
            }

        });

    });

};


// ========================================
// EXPORT CONTROLLER
// ========================================

module.exports = {
    getMyRequestStatistics
};
