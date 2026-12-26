const db = require('../config/db');
const { getCooldownStatus } = require('../utils/cooldownHelper');

// =====================================================
// SAVE OR UPDATE DONOR PROFILE
// =====================================================

const saveDonorProfile = (req, res) => {
    const {
        blood_group,
        age,
        gender,
        state,
        city,
        area,
        latitude,
        longitude,
        availability,
        emergency_requests_enabled,
        last_donation_date,
        contact_preference
    } = req.body;

    const userId = req.user.user_id;
    const donorAge = Number(age);

    const validBloodGroups = [
        'A+', 'A-', 'B+', 'B-',
        'AB+', 'AB-', 'O+', 'O-'
    ];

    const validGenders = ['Male', 'Female', 'Other'];

    const validAvailability = [
        'Available',
        'Temporarily Unavailable',
        'Not Accepting Requests'
    ];

    const validContactPreferences = ['Phone', 'Email', 'In-App'];

    if (
        !validBloodGroups.includes(blood_group) ||
        !Number.isInteger(donorAge) ||
        donorAge < 18 ||
        donorAge > 65 ||
        !validGenders.includes(gender) ||
        !state?.trim() ||
        !city?.trim() ||
        !area?.trim() ||
        !validAvailability.includes(availability) ||
        !['0', '1', 0, 1, true, false].includes(emergency_requests_enabled) ||
        !validContactPreferences.includes(contact_preference)
    ) {
        return res.status(400).json({
            message: 'Please provide valid donor profile details.'
        });
    }

    const hasLatitude =
        latitude !== undefined && latitude !== null && latitude !== '';

    const hasLongitude =
        longitude !== undefined && longitude !== null && longitude !== '';

    if (hasLatitude !== hasLongitude) {
        return res.status(400).json({
            message: 'Please provide both latitude and longitude.'
        });
    }

    let donorLatitude = null;
    let donorLongitude = null;

    if (hasLatitude && hasLongitude) {
        donorLatitude = Number(latitude);
        donorLongitude = Number(longitude);

        if (
            !Number.isFinite(donorLatitude) ||
            !Number.isFinite(donorLongitude) ||
            donorLatitude < -90 ||
            donorLatitude > 90 ||
            donorLongitude < -180 ||
            donorLongitude > 180
        ) {
            return res.status(400).json({
                message: 'Invalid donor location coordinates.'
            });
        }
    }

    const emergencyEnabled =
        emergency_requests_enabled === true ||
        emergency_requests_enabled === 1 ||
        emergency_requests_enabled === '1'
            ? 1
            : 0;

    const donationDate = last_donation_date || null;

    const userSql = `
        SELECT user_id
        FROM users
        WHERE user_id = ?
          AND role = 'donor'
          AND LOWER(status) = 'active'
        LIMIT 1
    `;

    db.query(userSql, [userId], (userError, userRows) => {
        if (userError) {
            console.error('Donor account validation error:', userError);
            return res.status(500).json({
                message: 'Unable to validate donor account.'
            });
        }

        if (userRows.length === 0) {
            return res.status(403).json({
                message: 'An active donor account is required.'
            });
        }

        const existingSql = `
            SELECT donor_id, last_donation_date
            FROM donor_profile
            WHERE user_id = ?
            LIMIT 1
        `;

        db.query(existingSql, [userId], (existingError, existingRows) => {
            if (existingError) {
                console.error('Existing donor profile lookup error:', existingError);
                return res.status(500).json({
                    message: 'Unable to check donor profile.'
                });
            }

            // Enforce NBTC recovery lockout using the most recent donation date
            const dbLastDate = existingRows[0]?.last_donation_date || null;
            const effectiveLastDate =
                donationDate && dbLastDate
                    ? (new Date(donationDate) > new Date(dbLastDate) ? donationDate : dbLastDate)
                    : (donationDate || dbLastDate);

            const cooldown = getCooldownStatus(effectiveLastDate, gender);

            if (cooldown.inCooldown && availability === 'Available') {
                return res.status(403).json({
                    message: `Mandatory NBTC recovery cooldown active (${cooldown.daysRemaining} day(s) remaining). You cannot mark yourself Available until ${cooldown.eligibleDate}.`,
                    cooldown
                });
            }

            const finalAvailability = cooldown.inCooldown
                ? 'Temporarily Unavailable'
                : availability;

            const profileValues = [
                blood_group,
                donorAge,
                gender,
                state.trim(),
                city.trim(),
                area.trim(),
                donorLatitude,
                donorLongitude,
                finalAvailability,
                emergencyEnabled,
                effectiveLastDate,
                contact_preference
            ];

            if (existingRows.length > 0) {
                const updateSql = `
                    UPDATE donor_profile
                    SET
                        blood_group = ?,
                        age = ?,
                        gender = ?,
                        state = ?,
                        city = ?,
                        area = ?,
                        latitude = ?,
                        longitude = ?,
                        availability = ?,
                        emergency_requests_enabled = ?,
                        last_donation_date = ?,
                        contact_preference = ?
                    WHERE user_id = ?
                `;

                db.query(
                    updateSql,
                    [...profileValues, userId],
                    (updateError) => {
                        if (updateError) {
                            console.error('Donor profile update error:', updateError);
                            return res.status(500).json({
                                message: 'Failed to update donor profile.'
                            });
                        }

                        return res.status(200).json({
                            message: cooldown.inCooldown
                                ? `Donor profile saved. Availability automatically locked as Temporarily Unavailable until ${cooldown.eligibleDate}.`
                                : 'Donor profile updated successfully.',
                            cooldown
                        });
                    }
                );
            } else {
                const insertSql = `
                    INSERT INTO donor_profile (
                        user_id,
                        blood_group,
                        age,
                        gender,
                        state,
                        city,
                        area,
                        latitude,
                        longitude,
                        availability,
                        emergency_requests_enabled,
                        last_donation_date,
                        contact_preference
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `;

                db.query(
                    insertSql,
                    [userId, ...profileValues],
                    (insertError) => {
                        if (insertError) {
                            console.error('Donor profile insert error:', insertError);
                            return res.status(500).json({
                                message: 'Failed to save donor profile.'
                            });
                        }

                        return res.status(201).json({
                            message: cooldown.inCooldown
                                ? `Donor profile saved. Availability automatically locked until ${cooldown.eligibleDate}.`
                                : 'Donor profile saved successfully.',
                            cooldown
                        });
                    }
                );
            }
        });
    });
};


// =====================================================
// GET SAVED DONOR PROFILE
// =====================================================

const getDonorProfile = (req, res) => {
    const requestedUserId = Number(req.params.userId);
    const userId = req.user.user_id;

    if (!Number.isInteger(requestedUserId) || requestedUserId <= 0) {
        return res.status(400).json({
            message: 'A valid user ID is required.'
        });
    }

    if (requestedUserId !== userId) {
        return res.status(403).json({
            message: 'You can access only your own donor profile.'
        });
    }

    const sql = `
        SELECT
            donor_id,
            user_id,
            blood_group,
            age,
            gender,
            state,
            city,
            area,
            latitude,
            longitude,
            availability,
            emergency_requests_enabled,
            last_donation_date,
            contact_preference
        FROM donor_profile
        WHERE user_id = ?
        LIMIT 1
    `;

    db.query(sql, [userId], (error, rows) => {
        if (error) {
            console.error('Get donor profile error:', error);
            return res.status(500).json({
                message: 'Unable to retrieve donor profile.'
            });
        }

        if (rows.length === 0) {
            return res.status(404).json({
                message: 'Donor profile not found.'
            });
        }

        const profile = rows[0];
        const cooldown = getCooldownStatus(profile.last_donation_date, profile.gender);

        return res.status(200).json({
            profile: {
                ...profile,
                availability: cooldown.inCooldown ? 'Temporarily Unavailable' : profile.availability
            },
            cooldown
        });
    });
};


// =====================================================
// SEARCH, FILTER AND RANK DONORS
// =====================================================

const searchDonors = (req, res) => {
    const {
        blood_group,
        state,
        city,
        availability,
        latitude,
        longitude,
        radius
    } = req.query;

    if (!blood_group || !blood_group.trim()) {
        return res.status(400).json({
            message: 'Blood group is required.'
        });
    }

    const validBloodGroups = [
        'A+', 'A-', 'B+', 'B-',
        'AB+', 'AB-', 'O+', 'O-'
    ];

    if (!validBloodGroups.includes(blood_group.trim())) {
        return res.status(400).json({
            message: 'Please provide a valid blood group.'
        });
    }

    const hasLatitude = latitude !== undefined && latitude !== '';
    const hasLongitude = longitude !== undefined && longitude !== '';

    if (hasLatitude !== hasLongitude) {
        return res.status(400).json({
            message: 'Provide both latitude and longitude.'
        });
    }

    let originLatitude = null;
    let originLongitude = null;

    if (hasLatitude && hasLongitude) {
        originLatitude = Number(latitude);
        originLongitude = Number(longitude);

        if (
            !Number.isFinite(originLatitude) ||
            !Number.isFinite(originLongitude) ||
            originLatitude < -90 ||
            originLatitude > 90 ||
            originLongitude < -180 ||
            originLongitude > 180
        ) {
            return res.status(400).json({
                message: 'Invalid search coordinates.'
            });
        }
    }

    let maxDistance = null;

    if (radius !== undefined && radius !== '' && radius !== 'all') {
        maxDistance = Number(radius);

        if (
            !Number.isFinite(maxDistance) ||
            ![10, 25, 50, 100].includes(maxDistance)
        ) {
            return res.status(400).json({
                message: 'Select 10, 25, 50, 100, or all for distance.'
            });
        }
    }

    if (maxDistance !== null && originLatitude === null) {
        return res.status(400).json({
            message: 'Select your current location to filter by distance.'
        });
    }

    const conditions = [
        "u.role = 'donor'",
        "LOWER(u.status) = 'active'",
        'dp.blood_group = ?'
    ];

    const values = [blood_group.trim()];

    if (state && state.trim()) {
        conditions.push('LOWER(dp.state) = LOWER(?)');
        values.push(state.trim());
    }

    if (city && city.trim()) {
        conditions.push('LOWER(dp.city) = LOWER(?)');
        values.push(city.trim());
    }

    if (
        availability &&
        availability.trim() !== '' &&
        availability.trim() !== 'All'
    ) {
        conditions.push('dp.availability = ?');
        values.push(availability.trim());
    }

    const sql = `
        SELECT
            dp.donor_id,
            dp.user_id,
            dp.blood_group,
            dp.age,
            dp.gender,
            dp.state,
            dp.city,
            dp.area,
            dp.latitude,
            dp.longitude,
            dp.availability,
            dp.emergency_requests_enabled,
            dp.last_donation_date,
            dp.contact_preference
        FROM donor_profile dp
        INNER JOIN users u
            ON u.user_id = dp.user_id
        WHERE ${conditions.join(' AND ')}
    `;

    db.query(sql, values, (error, rows) => {
        if (error) {
            console.error('Search donors error:', error);
            return res.status(500).json({
                message: 'Unable to search donors.'
            });
        }

        const toRadians = (degrees) => degrees * Math.PI / 180;

        const donors = rows.map((donor) => {
            let distance_km = null;

            const donorLatitude = Number(donor.latitude);
            const donorLongitude = Number(donor.longitude);

            const hasValidDonorCoordinates =
                donor.latitude !== null &&
                donor.latitude !== undefined &&
                donor.latitude !== '' &&
                donor.longitude !== null &&
                donor.longitude !== undefined &&
                donor.longitude !== '' &&
                Number.isFinite(donorLatitude) &&
                Number.isFinite(donorLongitude) &&
                donorLatitude >= -90 &&
                donorLatitude <= 90 &&
                donorLongitude >= -180 &&
                donorLongitude <= 180;

            if (
                originLatitude !== null &&
                originLongitude !== null &&
                hasValidDonorCoordinates
            ) {
                const lat1 = toRadians(originLatitude);
                const lat2 = toRadians(donorLatitude);

                const deltaLat = toRadians(donorLatitude - originLatitude);
                const deltaLon = toRadians(donorLongitude - originLongitude);

                const a =
                    Math.sin(deltaLat / 2) ** 2 +
                    Math.cos(lat1) *
                    Math.cos(lat2) *
                    Math.sin(deltaLon / 2) ** 2;

                const safeA = Math.min(1, Math.max(0, a));

                const distance =
                    6371 *
                    2 *
                    Math.atan2(
                        Math.sqrt(safeA),
                        Math.sqrt(1 - safeA)
                    );

                distance_km = Number(distance.toFixed(2));
            }

            const cooldown = getCooldownStatus(donor.last_donation_date, donor.gender);

            return {
                ...donor,
                availability: cooldown.inCooldown ? 'Temporarily Unavailable' : donor.availability,
                cooldown,
                distance_km
            };
        });

        let filteredDonors = donors;

        if (maxDistance !== null) {
            filteredDonors = donors.filter(
                (donor) =>
                    donor.distance_km !== null &&
                    donor.distance_km <= maxDistance
            );
        }

        const availabilityRank = (donor) => {
            if (donor.availability === 'Available') return 0;
            if (donor.availability === 'Temporarily Unavailable') return 1;
            if (donor.availability === 'Not Accepting Requests') return 2;
            return 3;
        };

        const emergencyRank = (donor) =>
            Number(donor.emergency_requests_enabled) === 1 ? 0 : 1;

        filteredDonors.sort((a, b) => {
            const availabilityDifference =
                availabilityRank(a) - availabilityRank(b);

            if (availabilityDifference !== 0) {
                return availabilityDifference;
            }

            const emergencyDifference =
                emergencyRank(a) - emergencyRank(b);

            if (emergencyDifference !== 0) {
                return emergencyDifference;
            }

            if (a.distance_km === null && b.distance_km === null) {
                return 0;
            }

            if (a.distance_km === null) return 1;
            if (b.distance_km === null) return -1;

            return a.distance_km - b.distance_km;
        });

        return res.status(200).json({
            message: 'Donors retrieved successfully.',
            radius_km: maxDistance,
            total: filteredDonors.length,
            donors: filteredDonors
        });
    });
};


// =====================================================
// GET DONOR DASHBOARD STATISTICS
// =====================================================

const getDonorDashboardStats = (req, res) => {
    const userId = req.user.user_id;

    const sql = `
        SELECT
            dp.availability,
            dp.gender,
            dp.last_donation_date,
            COUNT(dr.request_id) AS total_requests,

            COALESCE(
                SUM(
                    CASE
                        WHEN LOWER(dr.request_status) = 'pending'
                        AND br.request_status IN ('Open', 'In Progress')
                        THEN 1 ELSE 0
                    END
                ), 0
            ) AS pending_requests,

            COALESCE(
                SUM(
                    CASE
                        WHEN LOWER(dr.request_status) = 'accepted'
                        THEN 1 ELSE 0
                    END
                ), 0
            ) AS accepted_requests

        FROM donor_profile dp

        LEFT JOIN donor_requests dr
            ON dr.donor_id = dp.donor_id

        LEFT JOIN blood_requests br
            ON br.request_id = dr.request_id

        WHERE dp.user_id = ?

        GROUP BY dp.donor_id, dp.availability, dp.gender, dp.last_donation_date
    `;

    db.query(sql, [userId], (error, rows) => {
        if (error) {
            console.error('Donor dashboard statistics error:', error);

            return res.status(500).json({
                message: 'Unable to retrieve donor dashboard statistics.'
            });
        }

        if (rows.length === 0) {
            return res.status(200).json({
                message: 'Donor profile not found.',
                stats: {
                    availability: 'Profile Not Created',
                    total_requests: 0,
                    pending_requests: 0,
                    accepted_requests: 0,
                    cooldown: { inCooldown: false, daysRemaining: 0 }
                }
            });
        }

        const stats = rows[0];
        const cooldown = getCooldownStatus(stats.last_donation_date, stats.gender);
        const effectiveAvailability = cooldown.inCooldown
            ? `Recovery Lock (${cooldown.daysRemaining}d left)`
            : stats.availability;

        return res.status(200).json({
            message: 'Donor dashboard statistics retrieved successfully.',
            stats: {
                availability: effectiveAvailability,
                total_requests: Number(stats.total_requests),
                pending_requests: Number(stats.pending_requests),
                accepted_requests: Number(stats.accepted_requests),
                cooldown
            }
        });
    });
};


// =====================================================
// GET DONOR DONATION HISTORY
// =====================================================

const getDonationHistory = (req, res) => {
    const userId = req.user.user_id;

    const sql = `
        SELECT
            br.request_id,
            br.required_blood_group,
            br.units_required,
            br.required_date,
            br.emergency_level,
            br.request_status,
            br.hospital_name,
            br.hospital_address,
            dr.request_status AS donor_response,
            dr.response_date,
            requester.name AS requester_name
        FROM donor_profile dp
        INNER JOIN donor_requests dr
            ON dr.donor_id = dp.donor_id
        INNER JOIN blood_requests br
            ON br.request_id = dr.request_id
        LEFT JOIN users requester
            ON requester.user_id = br.requester_id
        WHERE dp.user_id = ?
          AND LOWER(dr.request_status) = 'accepted'
        ORDER BY
            CASE WHEN br.request_status = 'Completed' THEN 0 ELSE 1 END,
            dr.response_date DESC,
            br.created_at DESC
    `;

    db.query(sql, [userId], (error, rows) => {
        if (error) {
            console.error('Donation history error:', error);
            return res.status(500).json({
                message: 'Unable to retrieve donation history.'
            });
        }

        const completedCount = rows.filter(
            (row) => row.request_status === 'Completed'
        ).length;

        return res.status(200).json({
            message: 'Donation history retrieved successfully.',
            total_accepted: rows.length,
            completed_donations: completedCount,
            history: rows
        });
    });
};


// =====================================================
// EXPORT CONTROLLERS
// =====================================================

module.exports = {
    saveDonorProfile,
    getDonorProfile,
    searchDonors,
    getDonorDashboardStats,
    getDonationHistory
};