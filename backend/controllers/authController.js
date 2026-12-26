const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

// ========================================
// REGISTER USER
// ========================================

const registerUser = (req, res) => {
    const {
        name, email, password, role, phone,
        hospital_name, hospital_address, state, city,
        area, latitude, longitude, contact_number,
        facility_type, license_number, authorization_details,
        blood_bank_name, sector_type, is_rbtc, address, counsellor_phone,
        ngo_name, registration_number
    } = req.body;

    if (!name || !email || !password || !role) {
        return res.status(400).json({
            message: 'Name, email, password and role are required'
        });
    }

    if (!['donor', 'requester', 'hospital', 'blood_bank', 'ngo'].includes(role)) {
        return res.status(400).json({ message: 'Invalid role' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({
            message: 'Please enter a valid email address'
        });
    }

    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone.trim())) {
        return res.status(400).json({
            message: 'Please enter a valid phone number'
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            message: 'Password must be at least 8 characters'
        });
    }

    if (role === 'hospital') {
        if (
            !hospital_name || !hospital_address ||
            !state || !city ||
            latitude === undefined || longitude === undefined ||
            !contact_number
        ) {
            return res.status(400).json({
                message: 'All required hospital details must be provided'
            });
        }

        const lat = Number(latitude);
        const lng = Number(longitude);

        if (
            !Number.isFinite(lat) || lat < -90 || lat > 90 ||
            !Number.isFinite(lng) || lng < -180 || lng > 180
        ) {
            return res.status(400).json({
                message: 'Invalid hospital location coordinates'
            });
        }

        if (!/^[0-9+()\-\s]{7,20}$/.test(contact_number.trim())) {
            return res.status(400).json({
                message: 'Invalid hospital contact number'
            });
        }
    }

    if (role === 'blood_bank') {
        if (
            !blood_bank_name || !license_number || !address ||
            !state || !city || !area ||
            latitude === undefined || longitude === undefined ||
            !contact_number
        ) {
            return res.status(400).json({
                message: 'All required blood bank details and GPS coordinates must be provided'
            });
        }

        const lat = Number(latitude);
        const lng = Number(longitude);

        if (
            !Number.isFinite(lat) || lat < -90 || lat > 90 ||
            !Number.isFinite(lng) || lng < -180 || lng > 180
        ) {
            return res.status(400).json({
                message: 'Invalid blood bank location coordinates'
            });
        }
    }

    if (role === 'ngo') {
        if (!ngo_name || !registration_number || !state || !city || !contact_number) {
            return res.status(400).json({
                message: 'All required NGO details must be provided'
            });
        }
    }

    bcrypt.hash(password, 10, (hashError, hashedPassword) => {
        if (hashError) {
            console.error('Password hashing error:', hashError);
            return res.status(500).json({
                message: 'Registration failed'
            });
        }

        const sql = `
            INSERT INTO users
            (name, email, password, role, status, phone, created_at)
            VALUES (?, ?, ?, ?, 'active', ?, NOW())
        `;

        db.query(sql, [
            name.trim(),
            email.trim().toLowerCase(),
            hashedPassword,
            role,
            phone ? phone.trim() : null
        ], (err, result) => {

            if (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    return res.status(409).json({
                        message: 'Email is already registered'
                    });
                }

                console.error('Registration error:', err);
                return res.status(500).json({
                    message: 'Registration failed'
                });
            }

            const userId = result.insertId;

            if (role === 'donor' || role === 'requester') {
                return res.status(201).json({
                    message: 'Registration successful',
                    user_id: userId
                });
            }

            if (role === 'hospital') {
                const hospitalSql = `
                    INSERT INTO hospitals (
                        user_id, hospital_name, hospital_address,
                        state, city, area, latitude, longitude,
                        contact_number, facility_type, license_number,
                        authorization_details
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `;

                return db.query(hospitalSql, [
                    userId,
                    hospital_name.trim(),
                    hospital_address.trim(),
                    state.trim(),
                    city.trim(),
                    area ? area.trim() : null,
                    Number(latitude),
                    Number(longitude),
                    contact_number.trim(),
                    facility_type ? facility_type.trim() : null,
                    license_number ? license_number.trim() : null,
                    authorization_details ? authorization_details.trim() : null
                ], (hospitalError, hospitalResult) => {

                    if (hospitalError) {
                        console.error('Hospital registration error:', hospitalError);

                        return db.query(
                            'DELETE FROM users WHERE user_id = ?',
                            [userId],
                            () => res.status(500).json({
                                message: 'Hospital registration failed. Please try again.'
                            })
                        );
                    }

                    return res.status(201).json({
                        message: 'Hospital registration successful. Awaiting admin verification.',
                        user_id: userId,
                        hospital_id: hospitalResult.insertId,
                        verification_status: 'Pending'
                    });
                });
            }

            if (role === 'blood_bank') {
                const validSector = ['Government', 'Private', 'Charitable_Trust'].includes(sector_type)
                    ? sector_type
                    : 'Private';

                const bloodBankSql = `
                    INSERT INTO blood_banks (
                        user_id, blood_bank_name, sector_type, is_rbtc,
                        license_number, address, state, city, area,
                        latitude, longitude, contact_number, counsellor_phone
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `;

                return db.query(bloodBankSql, [
                    userId,
                    blood_bank_name.trim(),
                    validSector,
                    is_rbtc ? 1 : 0,
                    license_number.trim(),
                    address.trim(),
                    state.trim(),
                    city.trim(),
                    area.trim(),
                    Number(latitude),
                    Number(longitude),
                    contact_number.trim(),
                    counsellor_phone ? counsellor_phone.trim() : contact_number.trim()
                ], (bbError, bbResult) => {

                    if (bbError) {
                        console.error('Blood Bank registration error:', bbError);

                        return db.query(
                            'DELETE FROM users WHERE user_id = ?',
                            [userId],
                            () => res.status(500).json({
                                message: bbError.code === 'ER_DUP_ENTRY'
                                    ? 'CDSCO License number is already registered.'
                                    : 'Blood Bank registration failed. Please try again.'
                            })
                        );
                    }

                    return res.status(201).json({
                        message: 'Blood Bank registration successful. Awaiting admin license verification.',
                        user_id: userId,
                        blood_bank_id: bbResult.insertId,
                        verification_status: 'Pending'
                    });
                });
            }

            if (role === 'ngo') {
                const ngoSql = `
                    INSERT INTO ngos (
                        user_id, ngo_name, registration_number,
                        city, state, contact_number
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                `;

                return db.query(ngoSql, [
                    userId,
                    ngo_name.trim(),
                    registration_number.trim(),
                    city.trim(),
                    state.trim(),
                    contact_number.trim()
                ], (ngoError, ngoResult) => {

                    if (ngoError) {
                        console.error('NGO registration error:', ngoError);

                        return db.query(
                            'DELETE FROM users WHERE user_id = ?',
                            [userId],
                            () => res.status(500).json({
                                message: ngoError.code === 'ER_DUP_ENTRY'
                                    ? 'NGO registration number is already registered.'
                                    : 'NGO registration failed. Please try again.'
                            })
                        );
                    }

                    return res.status(201).json({
                        message: 'NGO registration successful. Awaiting admin verification.',
                        user_id: userId,
                        ngo_id: ngoResult.insertId,
                        verification_status: 'Pending'
                    });
                });
            }
        });
    });
};


// ========================================
// LOGIN USER WITH ORGANIZATION VERIFICATION
// ========================================

const loginUser = (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            message: 'Email and password are required'
        });
    }

    const sql = `
        SELECT
            u.user_id,
            u.name,
            u.email,
            u.password,
            u.role,
            u.status,
            u.phone,
            h.hospital_id,
            h.hospital_name,
            h.verification_status AS hospital_verification_status,
            h.is_active AS hospital_is_active,
            bb.blood_bank_id,
            bb.blood_bank_name,
            bb.sector_type,
            bb.verification_status AS bb_verification_status,
            bb.is_active AS bb_is_active,
            n.ngo_id,
            n.ngo_name,
            n.verification_status AS ngo_verification_status
        FROM users u
        LEFT JOIN hospitals h ON u.user_id = h.user_id
        LEFT JOIN blood_banks bb ON u.user_id = bb.user_id
        LEFT JOIN ngos n ON u.user_id = n.user_id
        WHERE u.email = ?
        LIMIT 1
    `;

    db.query(sql, [email.trim().toLowerCase()], (err, results) => {

        if (err) {
            console.error('Login database error:', err);
            return res.status(500).json({
                message: 'Login failed'
            });
        }

        if (results.length === 0) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        const user = results[0];

        if (String(user.status || '').toLowerCase() !== 'active') {
            return res.status(403).json({
                message: 'This account is not active'
            });
        }

        bcrypt.compare(password, user.password, (compareError, match) => {

            if (compareError) {
                console.error('Password comparison error:', compareError);
                return res.status(500).json({
                    message: 'Login failed'
                });
            }

            if (!match) {
                return res.status(401).json({
                    message: 'Invalid email or password'
                });
            }

            // Hospital verification check
            if (user.role === 'hospital') {
                if (!user.hospital_id) {
                    return res.status(403).json({
                        message: 'Hospital profile not found. Contact the administrator.'
                    });
                }

                if (user.hospital_verification_status !== 'Approved') {
                    return res.status(403).json({
                        message:
                            user.hospital_verification_status === 'Rejected'
                                ? 'Your hospital registration was rejected. Contact the administrator.'
                                : 'Your hospital account is awaiting admin verification.'
                    });
                }

                if (Number(user.hospital_is_active) !== 1) {
                    return res.status(403).json({
                        message: 'Your hospital participation is inactive. Contact the administrator.'
                    });
                }
            }

            // Blood Bank verification check
            if (user.role === 'blood_bank') {
                if (!user.blood_bank_id) {
                    return res.status(403).json({
                        message: 'Blood Bank profile not found. Contact the administrator.'
                    });
                }

                if (user.bb_verification_status !== 'Approved') {
                    return res.status(403).json({
                        message:
                            user.bb_verification_status === 'Rejected'
                                ? 'Your Blood Bank registration was rejected. Contact the administrator.'
                                : 'Your Blood Bank account is awaiting admin license verification.'
                    });
                }

                if (Number(user.bb_is_active) !== 1) {
                    return res.status(403).json({
                        message: 'Your Blood Bank participation is inactive. Contact the administrator.'
                    });
                }
            }

            // NGO verification check
            if (user.role === 'ngo') {
                if (!user.ngo_id) {
                    return res.status(403).json({
                        message: 'NGO profile not found. Contact the administrator.'
                    });
                }

                if (user.ngo_verification_status !== 'Approved') {
                    return res.status(403).json({
                        message:
                            user.ngo_verification_status === 'Rejected'
                                ? 'Your NGO registration was rejected. Contact the administrator.'
                                : 'Your NGO account is awaiting admin verification.'
                    });
                }
            }

            if (!process.env.JWT_SECRET) {
                console.error('JWT_SECRET is missing from .env');
                return res.status(500).json({
                    message: 'Server authentication is not configured'
                });
            }

            const safeUser = {
                user_id: user.user_id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                role: user.role
            };

            if (user.role === 'hospital') {
                safeUser.hospital_id = user.hospital_id;
                safeUser.hospital_name = user.hospital_name;
                safeUser.verification_status = user.hospital_verification_status;
            } else if (user.role === 'blood_bank') {
                safeUser.blood_bank_id = user.blood_bank_id;
                safeUser.blood_bank_name = user.blood_bank_name;
                safeUser.sector_type = user.sector_type;
                safeUser.verification_status = user.bb_verification_status;
            } else if (user.role === 'ngo') {
                safeUser.ngo_id = user.ngo_id;
                safeUser.ngo_name = user.ngo_name;
                safeUser.verification_status = user.ngo_verification_status;
            }

            const token = jwt.sign(
                {
                    user_id: user.user_id,
                    role: user.role
                },
                process.env.JWT_SECRET,
                { expiresIn: '2h' }
            );

            return res.json({
                message: 'Login successful',
                user: safeUser,
                token
            });
        });
    });
};


// ========================================
// GET LOGGED-IN USER PROFILE
// ========================================

const getAccountProfile = (req, res) => {

    const userId = req.user.user_id;

    const sql = `
        SELECT
            user_id,
            name,
            email,
            phone,
            state,
            city,
            area,
            address,
            role
        FROM users
        WHERE user_id = ?
        LIMIT 1
    `;

    db.query(sql, [userId], (err, results) => {

        if (err) {
            console.error('Profile retrieval error:', err);
            return res.status(500).json({
                message: 'Could not retrieve profile'
            });
        }

        if (results.length === 0) {
            return res.status(404).json({
                message: 'User profile not found'
            });
        }

        return res.json({
            message: 'Profile retrieved successfully',
            profile: results[0]
        });
    });
};


// ========================================
// UPDATE USER ACCOUNT / PROFILE
// ========================================

const updateAccount = (req, res) => {

    const userId = req.user.user_id;

    const allowedFields = [
        'name',
        'email',
        'phone',
        'state',
        'city',
        'area',
        'address'
    ];

    const updates = [];
    const values = [];

    for (const field of allowedFields) {

        if (!Object.prototype.hasOwnProperty.call(req.body, field)) {
            continue;
        }

        let value = req.body[field];

        if (field === 'name') {
            if (typeof value !== 'string' || !value.trim()) {
                return res.status(400).json({
                    message: 'Please provide a valid name'
                });
            }

            value = value.trim();
        }

        if (field === 'email') {
            if (
                typeof value !== 'string' ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
            ) {
                return res.status(400).json({
                    message: 'Please provide a valid email address'
                });
            }

            value = value.trim().toLowerCase();
        }

        if (field === 'phone') {
            if (value === '' || value === null) {
                value = null;
            } else if (
                typeof value !== 'string' ||
                !/^[0-9+()\-\s]{7,20}$/.test(value.trim())
            ) {
                return res.status(400).json({
                    message: 'Please provide a valid phone number'
                });
            } else {
                value = value.trim();
            }
        }

        if (['state', 'city', 'area', 'address'].includes(field)) {
            if (value === '') {
                value = null;
            } else if (value !== null && typeof value !== 'string') {
                return res.status(400).json({
                    message: `Invalid ${field} value`
                });
            } else if (typeof value === 'string') {
                value = value.trim() || null;
            }
        }

        updates.push(`${field} = ?`);
        values.push(value);
    }

    if (updates.length === 0) {
        return res.status(400).json({
            message: 'No profile information was provided'
        });
    }

    values.push(userId);

    const sql = `
        UPDATE users
        SET ${updates.join(', ')}
        WHERE user_id = ?
    `;

    db.query(sql, values, (err, result) => {

        if (err) {

            if (err.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({
                    message: 'This email is already registered'
                });
            }

            console.error('Account update error:', err);

            return res.status(500).json({
                message: 'Could not update account'
            });
        }

        if (result.affectedRows === 0 && result.changedRows === 0) {
            return db.query(
                'SELECT user_id FROM users WHERE user_id = ?',
                [userId],
                (checkError, rows) => {

                    if (checkError) {
                        return res.status(500).json({
                            message: 'Could not verify account'
                        });
                    }

                    if (rows.length === 0) {
                        return res.status(404).json({
                            message: 'Account not found'
                        });
                    }

                    return res.json({
                        message: 'Profile updated successfully'
                    });
                }
            );
        }

        return res.json({
            message: 'Profile updated successfully'
        });
    });
};


// ========================================
// EXPORT CONTROLLERS
// ========================================

module.exports = {
    registerUser,
    loginUser,
    getAccountProfile,
    updateAccount
};