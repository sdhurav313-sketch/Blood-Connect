const db = require('../config/db');

// ========================================
// ADMIN DASHBOARD STATISTICS
// ========================================

const getDashboardStats = (req, res) => {
    const sql = `
        SELECT
            (SELECT COUNT(*) FROM users) AS total_users,
            (SELECT COUNT(*) FROM users WHERE role = 'donor') AS total_donors,
            (SELECT COUNT(*) FROM blood_requests) AS total_requests,
            (SELECT COUNT(*) FROM blood_requests
             WHERE request_status = 'Open') AS open_requests,
            (SELECT COUNT(*) FROM hospitals) AS total_hospitals,
            (SELECT COUNT(*) FROM hospitals
             WHERE verification_status = 'Pending') AS pending_hospitals,
            (SELECT COUNT(*) FROM blood_banks) AS total_blood_banks,
            (SELECT COUNT(*) FROM blood_banks
             WHERE verification_status = 'Pending') AS pending_blood_banks,
            (SELECT COUNT(*) FROM ngos) AS total_ngos,
            (SELECT COUNT(*) FROM ngos
             WHERE verification_status = 'Pending') AS pending_ngos,
            (SELECT COUNT(*) FROM donation_camps
             WHERE partnership_status = 'Approved') AS active_camps,
            (SELECT COUNT(*) FROM donation_units_screening
             WHERE quarantine_status = 'Discarded_Reactive'
               AND recall_status != 'Counselled_And_Referred') AS pending_tti_recalls
    `;

    db.query(sql, (err, results) => {
        if (err) {
            console.error('Admin statistics error:', err);

            return res.status(500).json({
                message: 'Unable to retrieve dashboard statistics.'
            });
        }

        return res.json({
            stats: results[0]
        });
    });
};


// ========================================
// GET ALL HOSPITALS
// ========================================

const getAllHospitals = (req, res) => {
    const sql = `
        SELECT
            h.hospital_id,
            h.user_id,
            h.hospital_name,
            h.hospital_address,
            h.state,
            h.city,
            h.area,
            h.latitude,
            h.longitude,
            h.contact_number,
            h.facility_type,
            h.license_number,
            h.authorization_details,
            h.verification_status,
            h.is_active,
            h.blood_collection_authorized,
            h.blood_storage_authorized,
            h.blood_testing_authorized,
            h.created_at,
            u.name AS account_name,
            u.email AS account_email,
            u.phone AS account_phone
        FROM hospitals h
        INNER JOIN users u ON h.user_id = u.user_id
        ORDER BY
            CASE
                WHEN h.verification_status = 'Pending' THEN 0
                ELSE 1
            END,
            h.created_at DESC
    `;

    db.query(sql, (err, results) => {
        if (err) {
            console.error('Get hospitals error:', err);

            return res.status(500).json({
                message: 'Unable to retrieve hospitals.'
            });
        }

        return res.json({
            hospitals: results
        });
    });
};


// ========================================
// APPROVE HOSPITAL
// ========================================

const approveHospital = (req, res) => {
    const hospitalId = Number(req.params.hospitalId);

    if (!Number.isInteger(hospitalId) || hospitalId <= 0) {
        return res.status(400).json({
            message: 'Invalid hospital ID.'
        });
    }

    const sql = `
        UPDATE hospitals
        SET verification_status = 'Approved'
        WHERE hospital_id = ?
    `;

    db.query(sql, [hospitalId], (err, result) => {
        if (err) {
            console.error('Hospital approval error:', err);

            return res.status(500).json({
                message: 'Unable to approve hospital.'
            });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Hospital not found.'
            });
        }

        return res.json({
            message: 'Hospital approved successfully.'
        });
    });
};


// ========================================
// REJECT HOSPITAL
// ========================================

const rejectHospital = (req, res) => {
    const hospitalId = Number(req.params.hospitalId);

    if (!Number.isInteger(hospitalId) || hospitalId <= 0) {
        return res.status(400).json({
            message: 'Invalid hospital ID.'
        });
    }

    const sql = `
        UPDATE hospitals
        SET verification_status = 'Rejected',
            is_active = 0
        WHERE hospital_id = ?
    `;

    db.query(sql, [hospitalId], (err, result) => {
        if (err) {
            console.error('Hospital rejection error:', err);

            return res.status(500).json({
                message: 'Unable to reject hospital.'
            });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Hospital not found.'
            });
        }

        return res.json({
            message: 'Hospital registration rejected.'
        });
    });
};


// ========================================
// ACTIVATE / DEACTIVATE HOSPITAL
// ========================================

const updateHospitalStatus = (req, res) => {
    const hospitalId = Number(req.params.hospitalId);
    const { is_active } = req.body;

    if (!Number.isInteger(hospitalId) || hospitalId <= 0) {
        return res.status(400).json({
            message: 'Invalid hospital ID.'
        });
    }

    if (typeof is_active !== 'boolean') {
        return res.status(400).json({
            message: 'is_active must be true or false.'
        });
    }

    const sql = `
        UPDATE hospitals
        SET is_active = ?
        WHERE hospital_id = ?
          AND verification_status = 'Approved'
    `;

    db.query(sql, [is_active ? 1 : 0, hospitalId], (err, result) => {
        if (err) {
            console.error('Hospital status update error:', err);

            return res.status(500).json({
                message: 'Unable to update hospital status.'
            });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({
                message: 'Approved hospital not found.'
            });
        }

        return res.json({
            message: is_active
                ? 'Hospital participation activated.'
                : 'Hospital participation deactivated.',
            is_active
        });
    });
};


// ========================================
// NBTC ECOSYSTEM GOVERNANCE OVERVIEW
// (Blood Banks, NGOs, Camps & TTI Recall Audit)
// ========================================

const getEcosystemGovernance = (req, res) => {
    const bloodBanksSql = `
        SELECT bb.*, u.email,
               (SELECT COALESCE(SUM(units_available), 0)
                FROM blood_bank_inventory bbi
                WHERE bbi.blood_bank_id = bb.blood_bank_id) AS total_cleared_units
        FROM blood_banks bb
        INNER JOIN users u ON u.user_id = bb.user_id
        ORDER BY
            CASE WHEN bb.verification_status = 'Pending' THEN 0 ELSE 1 END,
            bb.created_at DESC
    `;

    const ngosSql = `
        SELECT n.*, u.email
        FROM ngos n
        INNER JOIN users u ON u.user_id = n.user_id
        ORDER BY
            CASE WHEN n.verification_status = 'Pending' THEN 0 ELSE 1 END,
            n.created_at DESC
    `;

    const campsSql = `
        SELECT dc.*, n.ngo_name, bb.blood_bank_name, bb.sector_type
        FROM donation_camps dc
        INNER JOIN ngos n ON n.ngo_id = dc.ngo_id
        INNER JOIN blood_banks bb ON bb.blood_bank_id = dc.partner_blood_bank_id
        ORDER BY dc.camp_date DESC
    `;

    const ttiAuditSql = `
        SELECT dus.unit_id, dus.donor_id, dus.blood_group, dus.source_type,
               dus.quarantine_status, dus.recall_status, dus.referral_center, dus.screened_at,
               u.name AS donor_name, u.phone AS donor_phone,
               dp.tti_deferral,
               bb.blood_bank_name
        FROM donation_units_screening dus
        INNER JOIN donor_profile dp ON dp.donor_id = dus.donor_id
        INNER JOIN users u ON u.user_id = dp.user_id
        INNER JOIN blood_banks bb ON bb.blood_bank_id = dus.blood_bank_id
        WHERE dus.quarantine_status = 'Discarded_Reactive'
        ORDER BY dus.screened_at DESC
    `;

    db.query(bloodBanksSql, (err1, bloodBanks) => {
        if (err1) {
            console.error('Get blood banks governance error:', err1);
            return res.status(500).json({ success: false, message: 'Unable to retrieve blood banks.' });
        }

        db.query(ngosSql, (err2, ngos) => {
            if (err2) {
                console.error('Get NGOs governance error:', err2);
                return res.status(500).json({ success: false, message: 'Unable to retrieve NGOs.' });
            }

            db.query(campsSql, (err3, camps) => {
                if (err3) {
                    console.error('Get camps governance error:', err3);
                    return res.status(500).json({ success: false, message: 'Unable to retrieve donation camps.' });
                }

                db.query(ttiAuditSql, (err4, ttiAuditLog) => {
                    if (err4) {
                        console.error('Get TTI audit governance error:', err4);
                        return res.status(500).json({ success: false, message: 'Unable to retrieve TTI recall log.' });
                    }

                    return res.json({
                        success: true,
                        bloodBanks,
                        ngos,
                        camps,
                        ttiAuditLog
                    });
                });
            });
        });
    });
};


// ========================================
// VERIFY / REJECT BLOOD BANK
// ========================================

const verifyBloodBank = (req, res) => {
    const bloodBankId = Number(req.params.blood_bank_id);
    const { verification_status } = req.body;

    if (!Number.isInteger(bloodBankId) || bloodBankId <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid blood bank ID.' });
    }

    if (!['Approved', 'Rejected'].includes(verification_status)) {
        return res.status(400).json({ success: false, message: 'verification_status must be Approved or Rejected.' });
    }

    const isActive = verification_status === 'Approved' ? 1 : 0;
    const sql = `
        UPDATE blood_banks
        SET verification_status = ?, is_active = ?
        WHERE blood_bank_id = ?
    `;

    db.query(sql, [verification_status, isActive, bloodBankId], (err, result) => {
        if (err) {
            console.error('Verify blood bank error:', err);
            return res.status(500).json({ success: false, message: 'Unable to update blood bank verification.' });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Blood bank not found.' });
        }

        return res.json({
            success: true,
            message: `Blood Bank marked as ${verification_status}.`
        });
    });
};


// ========================================
// VERIFY / REJECT NGO
// ========================================

const verifyNgo = (req, res) => {
    const ngoId = Number(req.params.ngo_id);
    const { verification_status } = req.body;

    if (!Number.isInteger(ngoId) || ngoId <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid NGO ID.' });
    }

    if (!['Approved', 'Rejected'].includes(verification_status)) {
        return res.status(400).json({ success: false, message: 'verification_status must be Approved or Rejected.' });
    }

    const sql = `
        UPDATE ngos
        SET verification_status = ?
        WHERE ngo_id = ?
    `;

    db.query(sql, [verification_status, ngoId], (err, result) => {
        if (err) {
            console.error('Verify NGO error:', err);
            return res.status(500).json({ success: false, message: 'Unable to update NGO verification.' });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'NGO not found.' });
        }

        return res.json({
            success: true,
            message: `NGO marked as ${verification_status}.`
        });
    });
};


module.exports = {
    getDashboardStats,
    getAllHospitals,
    approveHospital,
    rejectHospital,
    updateHospitalStatus,
    getEcosystemGovernance,
    verifyBloodBank,
    verifyNgo
};