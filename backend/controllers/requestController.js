const db = require('../config/db');
const { generateBilingualAlert } = require('../routes/aiRoutes');
const { getCooldownStatus } = require('../utils/cooldownHelper');

// ========================================
// DISTANCE CALCULATION
// ========================================

function calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const values = [lat1, lon1, lat2, lon2].map(Number);

    if (
        values.some(value => !Number.isFinite(value)) ||
        values[0] < -90 || values[0] > 90 ||
        values[2] < -90 || values[2] > 90 ||
        values[1] < -180 || values[1] > 180 ||
        values[3] < -180 || values[3] > 180
    ) {
        return null;
    }

    const radians = value => value * Math.PI / 180;
    const [aLat, aLon, bLat, bLon] = values.map(radians);

    const dLat = bLat - aLat;
    const dLon = bLon - aLon;

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(aLat) * Math.cos(bLat) *
        Math.sin(dLon / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));

    return 6371 * 2 * Math.atan2(
        Math.sqrt(safeA),
        Math.sqrt(1 - safeA)
    );
}


// ========================================
// FIND NEARBY APPROVED HOSPITALS
// ========================================

const getNearbyHospitals = (req, res) => {
    const latitude = Number(req.query.latitude);
    const longitude = Number(req.query.longitude);

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        return res.status(400).json({
            message: 'Please provide valid requester coordinates.'
        });
    }

    const sql = `
        SELECT
            hospital_id,
            hospital_name,
            hospital_address,
            state,
            city,
            area,
            latitude,
            longitude,
            contact_number,
            facility_type
        FROM hospitals
        WHERE verification_status = 'Approved'
          AND is_active = 1
          AND latitude IS NOT NULL
          AND longitude IS NOT NULL
    `;

    db.query(sql, (err, hospitals) => {
        if (err) {
            console.error('Nearby hospital search error:', err);

            return res.status(500).json({
                message: 'Unable to find nearby hospitals.'
            });
        }

        const rankedHospitals = hospitals
            .map(hospital => ({
                ...hospital,
                distance_km: calculateDistanceKm(
                    latitude,
                    longitude,
                    hospital.latitude,
                    hospital.longitude
                )
            }))
            .filter(hospital => hospital.distance_km !== null)
            .sort((a, b) => a.distance_km - b.distance_km);

        return res.status(200).json({
            message: 'Nearby hospitals retrieved successfully.',
            total_hospitals: rankedHospitals.length,
            hospitals: rankedHospitals
        });
    });
};


// ========================================
// CREATE BLOOD REQUEST
// ========================================

const createBloodRequest = (req, res) => {
    const {
        required_blood_group,
        units_required,
        assigned_hospital_id,
        requester_latitude,
        requester_longitude,
        required_date,
        emergency_level
    } = req.body;

    const requesterId = req.user.user_id;
    const units = Number(units_required);
    const hospitalId = Number(assigned_hospital_id);

    const latitude = Number(requester_latitude);
    const longitude = Number(requester_longitude);

    const validBloodGroups = [
        'A+', 'A-', 'B+', 'B-',
        'AB+', 'AB-', 'O+', 'O-'
    ];

    if (
        !validBloodGroups.includes(required_blood_group) ||
        !Number.isInteger(units) ||
        units <= 0 ||
        !Number.isInteger(hospitalId) ||
        hospitalId <= 0 ||
        !required_date ||
        !['Normal', 'Urgent', 'Critical'].includes(emergency_level) ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        return res.status(400).json({
            message: 'Please provide valid blood request and location details.'
        });
    }

    // Validate requester account.
    const requesterSql = `
        SELECT user_id
        FROM users
        WHERE user_id = ?
          AND role = 'requester'
          AND LOWER(status) = 'active'
        LIMIT 1
    `;

    db.query(requesterSql, [requesterId], (requesterErr, requesterRows) => {
        if (requesterErr) {
            console.error('Requester validation error:', requesterErr);

            return res.status(500).json({
                message: 'Unable to validate requester.'
            });
        }

        if (requesterRows.length === 0) {
            return res.status(403).json({
                message: 'An active requester account is required.'
            });
        }

        // Always retrieve hospital information from the database.
        const hospitalSql = `
            SELECT
                hospital_id,
                hospital_name,
                hospital_address,
                latitude,
                longitude
            FROM hospitals
            WHERE hospital_id = ?
              AND verification_status = 'Approved'
              AND is_active = 1
            LIMIT 1
        `;

        db.query(
            hospitalSql,
            [hospitalId],
            (hospitalErr, hospitalRows) => {
                if (hospitalErr) {
                    console.error('Hospital validation error:', hospitalErr);

                    return res.status(500).json({
                        message: 'Unable to validate selected hospital.'
                    });
                }

                if (hospitalRows.length === 0) {
                    return res.status(400).json({
                        message: 'Selected hospital is unavailable or not approved.'
                    });
                }

                const hospital = hospitalRows[0];

                const hospitalLatitude = Number(hospital.latitude);
                const hospitalLongitude = Number(hospital.longitude);

                if (
                    !Number.isFinite(hospitalLatitude) ||
                    !Number.isFinite(hospitalLongitude)
                ) {
                    return res.status(400).json({
                        message: 'Selected hospital has invalid coordinates.'
                    });
                }

                // Save request with selected hospital and requester location.
                const insertSql = `
                    INSERT INTO blood_requests (
                        requester_id,
                        required_blood_group,
                        units_required,
                        hospital_name,
                        hospital_address,
                        hospital_latitude,
                        hospital_longitude,
                        assigned_hospital_id,
                        requester_latitude,
                        requester_longitude,
                        required_date,
                        emergency_level,
                        request_status,
                        created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', NOW())
                `;

                const insertValues = [
                    requesterId,
                    required_blood_group,
                    units,
                    hospital.hospital_name,
                    hospital.hospital_address,
                    hospitalLatitude,
                    hospitalLongitude,
                    hospital.hospital_id,
                    latitude,
                    longitude,
                    required_date,
                    emergency_level
                ];

                db.query(
                    insertSql,
                    insertValues,
                    (insertErr, insertResult) => {
                        if (insertErr) {
                            console.error('Request creation error:', insertErr);

                            return res.status(500).json({
                                message: 'Failed to create blood request.'
                            });
                        }

                        const requestId = insertResult.insertId;

                        // Find matching active donors (including cooldown fields).
                        let donorSql = `
                            SELECT
                                dp.donor_id,
                                dp.user_id,
                                dp.blood_group,
                                dp.gender,
                                dp.last_donation_date,
                                dp.availability,
                                dp.emergency_requests_enabled,
                                dp.latitude,
                                dp.longitude
                            FROM donor_profile dp
                            JOIN users u ON u.user_id = dp.user_id
                            WHERE dp.blood_group = ?
                              AND dp.availability = 'Available'
                              AND LOWER(u.status) = 'active'
                              AND u.role = 'donor'
                              AND dp.user_id <> ?
                        `;

                        const donorParams = [
                            required_blood_group,
                            requesterId
                        ];

                        if (['Urgent', 'Critical'].includes(emergency_level)) {
                            donorSql += `
                                AND dp.emergency_requests_enabled = 1
                            `;
                        }

                        db.query(
                            donorSql,
                            donorParams,
                            (donorErr, donors) => {
                                if (donorErr) {
                                    console.error('Donor search error:', donorErr);

                                    return res.status(201).json({
                                        message: 'Request created, but donor matching failed.',
                                        request_id: requestId,
                                        assigned_hospital_id: hospitalId,
                                        assigned_donors: 0,
                                        notified_donors: 0
                                    });
                                }

                                // Exclude donors currently inside NBTC post-donation recovery cooldown.
                                const eligibleDonors = donors.filter(donor => {
                                    const cooldown = getCooldownStatus(
                                        donor.last_donation_date,
                                        donor.gender
                                    );
                                    return !cooldown.inCooldown;
                                });

                                // Rank eligible donors by distance from selected hospital.
                                const rankedDonors = eligibleDonors.map(donor => {
                                    let distance = null;

                                    if (
                                        donor.latitude !== null &&
                                        donor.latitude !== undefined &&
                                        donor.longitude !== null &&
                                        donor.longitude !== undefined
                                    ) {
                                        distance = calculateDistanceKm(
                                            hospitalLatitude,
                                            hospitalLongitude,
                                            donor.latitude,
                                            donor.longitude
                                        );
                                    }

                                    return {
                                        ...donor,
                                        distance_km: distance
                                    };
                                });

                                rankedDonors.sort((a, b) => {
                                    if (a.distance_km === null) return 1;
                                    if (b.distance_km === null) return -1;

                                    return a.distance_km - b.distance_km;
                                });

                                if (rankedDonors.length === 0) {
                                    return res.status(201).json({
                                        message: 'Request created, but no eligible available donors were found outside recovery cooldown.',
                                        request_id: requestId,
                                        assigned_hospital_id: hospitalId,
                                        assigned_donors: 0,
                                        notified_donors: 0
                                    });
                                }

                                const donorValues = rankedDonors.map(donor => [
                                    requestId,
                                    donor.donor_id,
                                    'Pending',
                                    null
                                ]);

                                const donorInsertSql = `
                                    INSERT INTO donor_requests (
                                        request_id,
                                        donor_id,
                                        request_status,
                                        response_date
                                    )
                                    VALUES ?
                                `;

                                db.query(
                                    donorInsertSql,
                                    [donorValues],
                                    async (assignmentErr) => {
                                        if (assignmentErr) {
                                            console.error('Donor assignment error:', assignmentErr);

                                            return res.status(201).json({
                                                message: 'Request created, but donor assignments failed.',
                                                request_id: requestId,
                                                assigned_hospital_id: hospitalId,
                                                assigned_donors: 0,
                                                notified_donors: 0
                                            });
                                        }

                                        // Generate AI Bilingual (English + Kannada) Emergency Alert
                                        const bilingualAlertText = await generateBilingualAlert({
                                            bloodGroup: required_blood_group,
                                            units,
                                            hospitalName: hospital.hospital_name,
                                            urgency: emergency_level
                                        });

                                        // Save donor notifications (capped safely for VARCHAR column).
                                        const notificationValues =
                                            rankedDonors.map(donor => {
                                                const distTag = donor.distance_km !== null
                                                    ? ` (${donor.distance_km.toFixed(1)} km)`
                                                    : '';
                                                const fullAlert = `Req #${requestId}${distTag}: ${bilingualAlertText}`.slice(0, 250);

                                                return [
                                                    donor.user_id,
                                                    fullAlert,
                                                    0,
                                                    new Date()
                                                ];
                                            });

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
                                                        'Notification error:',
                                                        notificationErr
                                                    );

                                                    return res.status(201).json({
                                                        message: 'Request created and donors assigned, but notifications could not be saved.',
                                                        request_id: requestId,
                                                        assigned_hospital_id: hospitalId,
                                                        assigned_donors: rankedDonors.length,
                                                        notified_donors: 0
                                                    });
                                                }

                                                return res.status(201).json({
                                                    message: 'Blood request created and matching donors notified with AI bilingual alerts.',
                                                    request_id: requestId,
                                                    assigned_hospital_id: hospitalId,
                                                    hospital_name: hospital.hospital_name,
                                                    assigned_donors: rankedDonors.length,
                                                    notified_donors: rankedDonors.length,
                                                    ai_alert_preview: bilingualAlertText
                                                });
                                            }
                                        );
                                    }
                                );
                            }
                        );
                    }
                );
            }
        );
    });
};


// ========================================
// REQUEST HISTORY
// ========================================

const getMyBloodRequests = (req, res) => {
    const requesterId = req.user.user_id;

    const sql = `
        SELECT
            br.request_id,
            br.requester_id,
            br.required_blood_group,
            br.units_required,
            br.hospital_name,
            br.hospital_address,
            br.hospital_latitude,
            br.hospital_longitude,
            br.assigned_hospital_id,
            br.requester_latitude,
            br.requester_longitude,
            br.required_date,
            br.emergency_level,
            br.request_status,
            br.created_at,

            COUNT(dr.donor_id) AS total_assigned,

            COALESCE(
                SUM(CASE WHEN dr.request_status = 'Accepted'
                    THEN 1 ELSE 0 END), 0
            ) AS accepted_count,

            COALESCE(
                SUM(CASE WHEN dr.request_status = 'Declined'
                    THEN 1 ELSE 0 END), 0
            ) AS declined_count,

            COALESCE(
                SUM(CASE WHEN dr.request_status = 'Pending'
                    THEN 1 ELSE 0 END), 0
            ) AS pending_count

        FROM blood_requests br

        LEFT JOIN donor_requests dr
            ON dr.request_id = br.request_id

        WHERE br.requester_id = ?

        GROUP BY
            br.request_id,
            br.requester_id,
            br.required_blood_group,
            br.units_required,
            br.hospital_name,
            br.hospital_address,
            br.hospital_latitude,
            br.hospital_longitude,
            br.assigned_hospital_id,
            br.requester_latitude,
            br.requester_longitude,
            br.required_date,
            br.emergency_level,
            br.request_status,
            br.created_at

        ORDER BY br.created_at DESC
    `;

    db.query(sql, [requesterId], (err, results) => {
        if (err) {
            console.error('Request history error:', err);

            return res.status(500).json({
                message: 'Failed to retrieve blood requests.'
            });
        }

        return res.json({
            requests: results
        });
    });
};


module.exports = {
    createBloodRequest,
    getMyBloodRequests,
    getNearbyHospitals
};