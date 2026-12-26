const db = require('../config/db');

// ========================================
// GET AND VERIFY LOGGED-IN HOSPITAL
// ========================================

const getApprovedHospital = (userId, callback) => {
    const query = `
        SELECT *
        FROM hospitals
        WHERE user_id = ?
        LIMIT 1
    `;

    db.query(query, [userId], (err, results) => {
        if (err) {
            return callback(err);
        }

        if (results.length === 0) {
            return callback(
                null,
                null,
                'Hospital profile not found.'
            );
        }

        const hospital = results[0];

        if (
            hospital.verification_status !== 'Approved' ||
            Number(hospital.is_active) !== 1
        ) {
            return callback(
                null,
                null,
                'Hospital is not approved or is inactive.'
            );
        }

        callback(null, hospital);
    });
};


// ========================================
// GET HOSPITAL DASHBOARD
// ========================================

const getHospitalDashboard = (req, res) => {
    const userId = req.user.user_id;

    getApprovedHospital(userId, (err, hospital, message) => {
        if (err) {
            console.error('Hospital dashboard error:', err);

            return res.status(500).json({
                message: 'Unable to load hospital details.'
            });
        }

        if (!hospital) {
            return res.status(403).json({
                message: message || 'Hospital profile not available.'
            });
        }

        const statsQuery = `
            SELECT
                COUNT(*) AS total_requests,

                SUM(
                    CASE
                        WHEN request_status = 'Open'
                        THEN 1
                        ELSE 0
                    END
                ) AS open_requests,

                SUM(
                    CASE
                        WHEN request_status = 'Completed'
                        THEN 1
                        ELSE 0
                    END
                ) AS completed_requests

            FROM blood_requests
            WHERE assigned_hospital_id = ?
        `;

        db.query(
            statsQuery,
            [hospital.hospital_id],
            (statsError, results) => {
                if (statsError) {
                    console.error(
                        'Hospital statistics error:',
                        statsError
                    );

                    return res.status(500).json({
                        message: 'Unable to load hospital statistics.'
                    });
                }

                const safeHospital = {
                    hospital_id: hospital.hospital_id,
                    hospital_name: hospital.hospital_name,
                    hospital_address: hospital.hospital_address,
                    state: hospital.state,
                    city: hospital.city,
                    area: hospital.area,
                    latitude: hospital.latitude,
                    longitude: hospital.longitude,
                    contact_number: hospital.contact_number,
                    facility_type: hospital.facility_type,
                    license_number: hospital.license_number,
                    verification_status:
                        hospital.verification_status,
                    is_active: hospital.is_active
                };

                const stats = {
                    total_requests:
                        Number(results[0].total_requests) || 0,

                    open_requests:
                        Number(results[0].open_requests) || 0,

                    completed_requests:
                        Number(results[0].completed_requests) || 0
                };

                return res.status(200).json({
                    message:
                        'Hospital dashboard loaded successfully.',
                    hospital: safeHospital,
                    stats
                });
            }
        );
    });
};


// ========================================
// GET HOSPITAL BLOOD REQUESTS
// WITH ASSIGNED DONORS
// ========================================

const getHospitalRequests = (req, res) => {
    const userId = req.user.user_id;

    getApprovedHospital(userId, (err, hospital, message) => {
        if (err) {
            console.error('Hospital requests error:', err);

            return res.status(500).json({
                message: 'Unable to load hospital requests.'
            });
        }

        if (!hospital) {
            return res.status(403).json({
                message: message || 'Hospital profile not available.'
            });
        }

        const requestsQuery = `
            SELECT
                br.request_id,
                br.requester_id,
                requester.name AS requester_name,
                br.required_blood_group,
                br.units_required,
                br.required_date,
                br.emergency_level,
                br.request_status,
                br.created_at,
                br.hospital_name,
                br.hospital_address,

                dr.donor_id,
                donor.name AS donor_name,
                donor.email AS donor_email,
                donor.phone AS donor_phone,

                dp.blood_group AS donor_blood_group,

                CASE
                    WHEN dp.latitude IS NOT NULL
                    AND dp.longitude IS NOT NULL
                    AND ? IS NOT NULL
                    AND ? IS NOT NULL

                    THEN
                        6371 * ACOS(
                            LEAST(
                                1,
                                GREATEST(
                                    -1,
                                    COS(RADIANS(?)) *
                                    COS(RADIANS(dp.latitude)) *
                                    COS(
                                        RADIANS(dp.longitude) -
                                        RADIANS(?)
                                    ) +
                                    SIN(RADIANS(?)) *
                                    SIN(RADIANS(dp.latitude))
                                )
                            )
                        )

                    ELSE NULL
                END AS distance_km,

                dr.request_status AS donor_response,
                dr.response_date

            FROM blood_requests br

            LEFT JOIN users requester
                ON br.requester_id = requester.user_id

            LEFT JOIN donor_requests dr
                ON br.request_id = dr.request_id

            LEFT JOIN donor_profile dp
                ON dr.donor_id = dp.donor_id

            LEFT JOIN users donor
                ON dp.user_id = donor.user_id

            WHERE br.assigned_hospital_id = ?

            ORDER BY
                CASE
                    WHEN br.emergency_level = 'Critical' THEN 1
                    WHEN br.emergency_level = 'Urgent' THEN 2
                    WHEN br.emergency_level = 'High' THEN 3
                    WHEN br.emergency_level = 'Medium' THEN 4
                    ELSE 5
                END,
                br.created_at DESC
        `;

        const queryParams = [
            hospital.latitude,
            hospital.longitude,
            hospital.latitude,
            hospital.longitude,
            hospital.latitude,
            hospital.hospital_id
        ];

        db.query(
            requestsQuery,
            queryParams,
            (requestError, results) => {
                if (requestError) {
                    console.error(
                        'Hospital request query error:',
                        requestError
                    );

                    return res.status(500).json({
                        message: 'Unable to retrieve blood requests.'
                    });
                }

                const requestMap = new Map();

                results.forEach((row) => {
                    if (!requestMap.has(row.request_id)) {
                        requestMap.set(row.request_id, {
                            request_id: row.request_id,
                            requester_id: row.requester_id,
                            requester_name:
                                row.requester_name || 'Not available',
                            required_blood_group:
                                row.required_blood_group,
                            units_required: row.units_required,
                            required_date: row.required_date,
                            emergency_level: row.emergency_level,
                            request_status: row.request_status,
                            created_at: row.created_at,
                            hospital_name: row.hospital_name,
                            hospital_address: row.hospital_address,

                            donors: [],

                            total_assigned_donors: 0,
                            accepted_donors: 0,
                            pending_donors: 0,
                            declined_donors: 0
                        });
                    }

                    const request = requestMap.get(row.request_id);

                    if (row.donor_id !== null) {
                        const responseStatus =
                            row.donor_response || 'Pending';

                        const donor = {
                            donor_id: row.donor_id,
                            donor_name:
                                row.donor_name || 'Not available',
                            blood_group:
                                row.donor_blood_group || 'Not available',
                            phone: row.donor_phone || null,
                            email: row.donor_email || null,

                            distance_km:
                                row.distance_km !== null
                                    ? Number(row.distance_km)
                                    : null,

                            donor_response: responseStatus,
                            response_date: row.response_date
                        };

                        request.donors.push(donor);
                        request.total_assigned_donors++;

                        if (responseStatus === 'Accepted') {
                            request.accepted_donors++;
                        } else if (responseStatus === 'Declined') {
                            request.declined_donors++;
                        } else {
                            request.pending_donors++;
                        }
                    }
                });

                const requests = Array.from(
                    requestMap.values()
                );

                let totalAssignedDonors = 0;
                let acceptedDonors = 0;
                let pendingDonors = 0;
                let declinedDonors = 0;

                requests.forEach((request) => {
                    totalAssignedDonors +=
                        request.total_assigned_donors;

                    acceptedDonors +=
                        request.accepted_donors;

                    pendingDonors +=
                        request.pending_donors;

                    declinedDonors +=
                        request.declined_donors;
                });

                return res.status(200).json({
                    message:
                        'Hospital requests loaded successfully.',

                    hospital_id: hospital.hospital_id,

                    total_requests: requests.length,
                    total_assigned_donors: totalAssignedDonors,
                    accepted_donors: acceptedDonors,
                    pending_donors: pendingDonors,
                    declined_donors: declinedDonors,

                    requests
                });
            }
        );
    });
};


// ========================================
// UPDATE HOSPITAL REQUEST STATUS
// AND ENFORCE POST-DONATION COOLDOWN LOCKOUT
// ========================================

const updateHospitalRequestStatus = (req, res) => {
    const userId = req.user.user_id;
    const requestId = Number(req.params.requestId);
    const { status } = req.body || {};

    if (
        !Number.isInteger(requestId) ||
        requestId <= 0
    ) {
        return res.status(400).json({
            message: 'Invalid request ID.'
        });
    }

    const allowedStatuses = [
        'In Progress',
        'Completed'
    ];

    if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
            message:
                'Invalid status. Choose In Progress or Completed.'
        });
    }

    getApprovedHospital(
        userId,
        (err, hospital, message) => {
            if (err) {
                console.error(
                    'Hospital verification error:',
                    err
                );

                return res.status(500).json({
                    message: 'Unable to verify hospital.'
                });
            }

            if (!hospital) {
                return res.status(403).json({
                    message:
                        message || 'Hospital is not approved.'
                });
            }

            const checkQuery = `
                SELECT
                    request_id,
                    requester_id,
                    request_status
                FROM blood_requests
                WHERE request_id = ?
                  AND assigned_hospital_id = ?
                LIMIT 1
            `;

            db.query(
                checkQuery,
                [
                    requestId,
                    hospital.hospital_id
                ],
                (checkError, results) => {
                    if (checkError) {
                        console.error(
                            'Request check error:',
                            checkError
                        );

                        return res.status(500).json({
                            message:
                                'Unable to verify blood request.'
                        });
                    }

                    if (results.length === 0) {
                        return res.status(404).json({
                            message:
                                'Request not found or not assigned to your hospital.'
                        });
                    }

                    const currentStatus =
                        results[0].request_status;

                    const requesterId =
                        results[0].requester_id;

                    if (currentStatus === 'Completed') {
                        return res.status(400).json({
                            message:
                                'This request is already completed.'
                        });
                    }

                    const validTransition =
                        (
                            currentStatus === 'Open' &&
                            status === 'In Progress'
                        ) ||
                        (
                            currentStatus === 'In Progress' &&
                            status === 'Completed'
                        );

                    if (!validTransition) {
                        return res.status(400).json({
                            message:
                                `Invalid status transition from ${currentStatus} to ${status}.`
                        });
                    }

                    const performStatusUpdate = () => {
                        const updateQuery = `
                            UPDATE blood_requests
                            SET request_status = ?
                            WHERE request_id = ?
                              AND assigned_hospital_id = ?
                              AND request_status = ?
                        `;

                        db.query(
                            updateQuery,
                            [
                                status,
                                requestId,
                                hospital.hospital_id,
                                currentStatus
                            ],
                            (updateError, updateResult) => {
                                if (updateError) {
                                    console.error(
                                        'Status update error:',
                                        updateError
                                    );

                                    return res.status(500).json({
                                        message:
                                            'Unable to update request status.'
                                    });
                                }

                                if (updateResult.affectedRows === 0) {
                                    return res.status(409).json({
                                        message:
                                            'Request status has changed. Please refresh and try again.'
                                    });
                                }

                                // ========================================
                                // MANDATORY NBTC COOLDOWN LOCKOUT ON COMPLETION
                                // ========================================
                                if (status === 'Completed') {
                                    const lockDonorsSql = `
                                        UPDATE donor_profile dp
                                        INNER JOIN donor_requests dr
                                            ON dr.donor_id = dp.donor_id
                                        SET
                                            dp.last_donation_date = CURDATE(),
                                            dp.availability = 'Temporarily Unavailable'
                                        WHERE dr.request_id = ?
                                          AND dr.request_status = 'Accepted'
                                    `;

                                    db.query(lockDonorsSql, [requestId], (lockErr) => {
                                        if (lockErr) {
                                            console.error('Donor cooldown lock error:', lockErr);
                                        }
                                    });
                                }

                                // ========================================
                                // CREATE NOTIFICATION FOR REQUESTER
                                // ========================================

                                const notificationMessage =
                                    status === 'In Progress'
                                        ? `Blood request #${requestId} is now In Progress at ${hospital.hospital_name}.`
                                        : `Blood request #${requestId} has been marked Completed by ${hospital.hospital_name}.`;

                                const notificationQuery = `
                                    INSERT INTO notifications
                                        (
                                            user_id,
                                            notification_type,
                                            is_read,
                                            created_at
                                        )
                                    VALUES (?, ?, 0, NOW())
                                `;

                                db.query(
                                    notificationQuery,
                                    [
                                        requesterId,
                                        notificationMessage
                                    ],
                                    (notificationError) => {
                                        if (notificationError) {
                                            console.error(
                                                'Requester notification error:',
                                                notificationError
                                            );

                                            return res.status(200).json({
                                                message:
                                                    'Request status updated, but requester notification could not be created.',

                                                request_id: requestId,
                                                previous_status:
                                                    currentStatus,
                                                new_status: status,
                                                notification_sent: false
                                            });
                                        }

                                        return res.status(200).json({
                                            message:
                                                status === 'Completed'
                                                    ? 'Request marked Completed. Accepted donor(s) placed in mandatory NBTC recovery cooldown.'
                                                    : 'Request status updated and requester notified successfully.',

                                            request_id: requestId,
                                            previous_status:
                                                currentStatus,
                                            new_status: status,
                                            notification_sent: true
                                        });
                                    }
                                );
                            }
                        );
                    };

                    if (status === 'Completed') {
                        const acceptedQuery = `
                            SELECT COUNT(*) AS accepted_count
                            FROM donor_requests
                            WHERE request_id = ?
                              AND request_status = 'Accepted'
                        `;

                        return db.query(
                            acceptedQuery,
                            [requestId],
                            (acceptedError, acceptedRows) => {
                                if (acceptedError) {
                                    console.error(
                                        'Accepted donor check error:',
                                        acceptedError
                                    );

                                    return res.status(500).json({
                                        message:
                                            'Unable to verify accepted donors for this request.'
                                    });
                                }

                                const acceptedCount =
                                    Number(acceptedRows[0]?.accepted_count) || 0;

                                if (acceptedCount < 1) {
                                    return res.status(400).json({
                                        message:
                                            'Cannot mark request Completed until at least one donor has accepted.'
                                    });
                                }

                                return performStatusUpdate();
                            }
                        );
                    }

                    return performStatusUpdate();
                }
            );
        }
    );
};


// ========================================
// EXPORT CONTROLLERS
// ========================================

module.exports = {
    getHospitalDashboard,
    getHospitalRequests,
    updateHospitalRequestStatus
};