const db = require('../config/db');
const { getCooldownStatus } = require('../utils/cooldownHelper');

// ========================================
// DISTANCE CALCULATION
// ========================================

const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
    if (
        lat1 === null || lat1 === undefined ||
        lon1 === null || lon1 === undefined ||
        lat2 === null || lat2 === undefined ||
        lon2 === null || lon2 === undefined
    ) {
        return null;
    }

    const values = [lat1, lon1, lat2, lon2].map(Number);

    if (values.some(value => !Number.isFinite(value))) {
        return null;
    }

    const [latitude1, longitude1, latitude2, longitude2] = values;

    const toRadians = degrees => degrees * Math.PI / 180;

    const dLat = toRadians(latitude2 - latitude1);
    const dLon = toRadians(longitude2 - longitude1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(latitude1)) *
        Math.cos(toRadians(latitude2)) *
        Math.sin(dLon / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));

    return 6371 * 2 * Math.atan2(
        Math.sqrt(safeA),
        Math.sqrt(1 - safeA)
    );
};


// ========================================
// GET DONOR REQUESTS
// ========================================

const getDonorRequests = (req, res) => {

    // Get donor user ID from verified JWT.
    const userId = req.user.user_id;

    const sql = `
        SELECT
            dr.request_id,
            dr.donor_id,
            dr.request_status AS donor_response,
            dr.response_date,

            br.requester_id,
            br.required_blood_group,
            br.units_required,
            br.hospital_name,
            br.hospital_address,
            br.hospital_latitude,
            br.hospital_longitude,
            br.required_date,
            br.emergency_level,
            br.request_status AS blood_request_status,

            dp.latitude AS donor_latitude,
            dp.longitude AS donor_longitude

        FROM donor_requests dr

        JOIN donor_profile dp
            ON dp.donor_id = dr.donor_id

        JOIN blood_requests br
            ON br.request_id = dr.request_id

        WHERE dp.user_id = ?

        ORDER BY br.created_at DESC
    `;

    db.query(sql, [userId], (err, results) => {

        if (err) {
            console.error('Get donor requests error:', err);

            return res.status(500).json({
                message: 'Unable to retrieve donor requests.'
            });
        }

        const requests = results.map(request => {

            const distanceKm = calculateDistanceKm(
                request.donor_latitude,
                request.donor_longitude,
                request.hospital_latitude,
                request.hospital_longitude
            );

            return {
                ...request,

                distance_km:
                    distanceKm === null
                        ? null
                        : Number(distanceKm.toFixed(2))
            };
        });

        return res.status(200).json({
            message: 'Donor requests retrieved successfully.',
            total_requests: requests.length,
            requests
        });

    });
};


// ========================================
// ACCEPT OR DECLINE BLOOD REQUEST
// ========================================

const respondToBloodRequest = (req, res) => {

    const userId = req.user.user_id;
    const requestId = Number(req.params.requestId);
    const donorResponse = req.body.response;

    if (
        !Number.isInteger(requestId) ||
        requestId <= 0
    ) {
        return res.status(400).json({
            message: 'Invalid blood request ID.'
        });
    }

    if (!['Accepted', 'Declined'].includes(donorResponse)) {
        return res.status(400).json({
            message: 'Response must be Accepted or Declined.'
        });
    }

    // Verify that this request belongs to the logged-in donor and fetch cooldown fields.
    const checkSql = `
        SELECT
            dr.request_id,
            dr.donor_id,
            dr.request_status AS donor_response,

            dp.gender,
            dp.last_donation_date,

            br.requester_id,
            br.required_blood_group,
            br.request_status AS blood_request_status,
            br.hospital_name,

            h.user_id AS hospital_user_id

        FROM donor_requests dr

        JOIN donor_profile dp
            ON dp.donor_id = dr.donor_id

        JOIN blood_requests br
            ON br.request_id = dr.request_id

        LEFT JOIN hospitals h
            ON h.hospital_id = br.assigned_hospital_id

        WHERE dr.request_id = ?
          AND dp.user_id = ?

        LIMIT 1
    `;

    db.query(
        checkSql,
        [requestId, userId],
        (err, results) => {

            if (err) {
                console.error('Check donor response error:', err);

                return res.status(500).json({
                    message: 'Unable to verify this blood request.'
                });
            }

            if (results.length === 0) {
                return res.status(404).json({
                    message: 'This request is not assigned to your donor profile.'
                });
            }

            const request = results[0];

            if (!['Open', 'In Progress'].includes(request.blood_request_status)) {
                return res.status(400).json({
                    message: 'This blood request is no longer accepting responses.'
                });
            }

            if (request.donor_response !== 'Pending') {
                return res.status(409).json({
                    message: `You have already responded to this request: ${request.donor_response}.`
                });
            }

            // Enforce mandatory NBTC recovery lockout before allowing acceptance.
            if (donorResponse === 'Accepted') {
                const cooldown = getCooldownStatus(request.last_donation_date, request.gender);
                if (cooldown.inCooldown) {
                    return res.status(403).json({
                        message: `Mandatory NBTC recovery cooldown active (${cooldown.daysRemaining} day(s) remaining). You cannot accept new blood donations until ${cooldown.eligibleDate}.`,
                        cooldown
                    });
                }
            }

            // Update only a pending donor response.
            const updateSql = `
                UPDATE donor_requests
                SET
                    request_status = ?,
                    response_date = NOW()
                WHERE request_id = ?
                  AND donor_id = ?
                  AND request_status = 'Pending'
            `;

            db.query(
                updateSql,
                [
                    donorResponse,
                    requestId,
                    request.donor_id
                ],
                (updateErr, updateResult) => {

                    if (updateErr) {
                        console.error('Save donor response error:', updateErr);

                        return res.status(500).json({
                            message: 'Unable to save your response.'
                        });
                    }

                    if (updateResult.affectedRows === 0) {
                        return res.status(409).json({
                            message: 'You have already responded to this request.'
                        });
                    }

                    // Prepare requester notification.
                    const notificationMessage =
                        `Donor response for blood request #${requestId}: ${donorResponse}.`;

                    const notificationValues = [
                        [
                            request.requester_id,
                            notificationMessage,
                            0,
                            new Date()
                        ]
                    ];

                    // Also notify the selected hospital account, if available.
                    if (request.hospital_user_id) {
                        notificationValues.push([
                            request.hospital_user_id,
                            notificationMessage,
                            0,
                            new Date()
                        ]);
                    }

                    const notificationSql = `
                        INSERT INTO notifications (
                            user_id,
                            notification_type,
                            is_read,
                            created_at
                        )
                        VALUES ?
                    `;

                    db.query(
                        notificationSql,
                        [notificationValues],
                        (notificationErr) => {

                            if (notificationErr) {
                                console.error(
                                    'Donor response notification error:',
                                    notificationErr
                                );

                                return res.status(200).json({
                                    message: `Your response was recorded: ${donorResponse}. However, notification delivery failed.`,
                                    request_id: requestId,
                                    response: donorResponse,
                                    notification_sent: false
                                });
                            }

                            return res.status(200).json({
                                message: `Your response was recorded: ${donorResponse}.`,
                                request_id: requestId,
                                response: donorResponse,
                                notification_sent: true
                            });

                        }
                    );

                }
            );

        }
    );

};


// ========================================
// EXPORT CONTROLLERS
// ========================================

module.exports = {
    getDonorRequests,
    respondToBloodRequest
};