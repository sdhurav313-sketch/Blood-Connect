const db = require('../config/db');

function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

function evaluateDonorCooldown(lastDonationDate, gender) {
  if (!lastDonationDate) {
    return { isEligible: true, daysRemaining: 0 };
  }
  const requiredDays = String(gender || '').toLowerCase() === 'female' ? 120 : 90;
  const lastDate = new Date(lastDonationDate);
  const diffDays = Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
  const daysRemaining = Math.max(0, requiredDays - diffDays);
  return {
    isEligible: diffDays >= requiredDays,
    daysRemaining
  };
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

function getNbtcFeeGuidance(sectorType) {
  if (sectorType === 'Government') {
    return {
      sector_badge: 'Government Blood Centre',
      whole_blood_prbc_cap: '₹1,050 – ₹1,100 / unit',
      plasma_platelets_cap: '₹300 / unit',
      free_policy: '100% Free for Thalassemia, Hemophilia, Sickle Cell, Govt Indoor & BPL patients'
    };
  }
  if (sectorType === 'Charitable_Trust') {
    return {
      sector_badge: 'Charitable / Red Cross Trust',
      whole_blood_prbc_cap: 'Up to ₹1,550 / unit (Often Subsidized)',
      plasma_platelets_cap: 'Up to ₹400 / unit',
      free_policy: '100% Free for Thalassemia, Hemophilia, Sickle Cell & Need-Based Waivers'
    };
  }
  return {
    sector_badge: 'Private Licensed Blood Centre',
    whole_blood_prbc_cap: 'Up to ₹1,550 / unit (NBTC Cap)',
    plasma_platelets_cap: 'Up to ₹400 / unit',
    free_policy: '100% Free for Thalassemia, Hemophilia & Sickle Cell patients (NBTC Mandate)'
  };
}

// Shared helper: Used both automatically on low-stock deduction and manually via backup button
function dispatchShortageReplenishment(bank, bloodGroup, radiusKm = 15, callback) {
  const donorSql = `
    SELECT dp.*, u.name
    FROM donor_profile dp
    INNER JOIN users u ON u.user_id = dp.user_id
    WHERE dp.blood_group = ?
      AND dp.tti_deferral = 0
      AND LOWER(u.status) = 'active'
  `;

  db.query(donorSql, [bloodGroup], (dErr, donors) => {
    if (dErr) {
      return callback(dErr, 0);
    }

    let notifiedCount = 0;
    for (const d of donors) {
      const cooldown = evaluateDonorCooldown(d.last_donation_date, d.gender);
      if (!cooldown.isEligible) continue;

      if (d.latitude && d.longitude) {
        const dist = calculateDistanceKm(
          parseFloat(bank.latitude),
          parseFloat(bank.longitude),
          parseFloat(d.latitude),
          parseFloat(d.longitude)
        );
        if (dist > parseFloat(radiusKm)) continue;
      }

      db.query(
        `INSERT INTO notifications (user_id, title, message, notification_type)
         VALUES (?, ?, ?, 'Blood_Bank_Shortage')`,
        [
          d.user_id,
          `Urgent Shelf Shortage: ${bloodGroup} Needed at ${bank.blood_bank_name}`,
          `${bank.blood_bank_name} (${bank.area}, ${bank.city}) is facing a critical ${bloodGroup} shortage. Your NBTC recovery interval is complete—please walk in to donate and help save lives.`
        ]
      );
      notifiedCount++;
    }

    return callback(null, notifiedCount);
  });
}

// 1. Get Blood Bank Dashboard
const getDashboard = (req, res) => {
  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err) {
      console.error('Blood Bank profile error:', err);
      return res.status(500).json({ success: false, message: 'Database error loading blood bank.' });
    }
    if (!banks.length) {
      return res.status(404).json({ success: false, message: 'Blood Bank profile not found.' });
    }

    const bank = banks[0];
    const seedValues = BLOOD_GROUPS.map((bg) => [bank.blood_bank_id, bg, 0, 3]);

    db.query(
      'INSERT IGNORE INTO blood_bank_inventory (blood_bank_id, blood_group, units_available, min_threshold) VALUES ?',
      [seedValues],
      (seedErr) => {
        if (seedErr) console.error('Inventory seed error:', seedErr);

        const invSql = `
          SELECT * FROM blood_bank_inventory
          WHERE blood_bank_id = ?
          ORDER BY FIELD(blood_group, 'O-','O+','A-','A+','B-','B+','AB-','AB+')
        `;
        const escSql = `
          SELECT se.*, br.*, h.hospital_name
          FROM stock_escalations se
          INNER JOIN blood_requests br ON br.request_id = se.request_id
          LEFT JOIN hospitals h ON h.hospital_id = se.hospital_id
          WHERE se.blood_bank_id = ?
          ORDER BY se.created_at DESC
        `;
        const campsSql = `
          SELECT dc.*, n.ngo_name, n.registration_number, n.contact_number AS ngo_phone
          FROM donation_camps dc
          INNER JOIN ngos n ON n.ngo_id = dc.ngo_id
          WHERE dc.partner_blood_bank_id = ?
          ORDER BY dc.camp_date ASC
        `;
        const screenSql = `
          SELECT dus.*, u.name AS donor_name, u.phone AS donor_phone
          FROM donation_units_screening dus
          INNER JOIN donor_profile dp ON dp.donor_id = dus.donor_id
          INNER JOIN users u ON u.user_id = dp.user_id
          WHERE dus.blood_bank_id = ?
          ORDER BY dus.created_at DESC
        `;

        db.query(invSql, [bank.blood_bank_id], (e1, inventory) => {
          if (e1) return res.status(500).json({ success: false, message: 'Failed to load inventory.' });

          db.query(escSql, [bank.blood_bank_id], (e2, escalations) => {
            if (e2) return res.status(500).json({ success: false, message: 'Failed to load escalations.' });

            db.query(campsSql, [bank.blood_bank_id], (e3, camps) => {
              if (e3) return res.status(500).json({ success: false, message: 'Failed to load camps.' });

              db.query(screenSql, [bank.blood_bank_id], (e4, screeningQueue) => {
                if (e4) return res.status(500).json({ success: false, message: 'Failed to load screening queue.' });

                return res.json({
                  success: true,
                  blood_bank: { ...bank, fee_guidance: getNbtcFeeGuidance(bank.sector_type) },
                  inventory,
                  escalations,
                  camps,
                  screeningQueue
                });
              });
            });
          });
        });
      }
    );
  });
};

// 2. Search Nearby Approved Blood Banks with Cleared Stock
const getNearbyStock = (req, res) => {
  const { blood_group, latitude, longitude, sector_type, radius_km = 30 } = req.query;
  if (!blood_group || !latitude || !longitude) {
    return res.status(400).json({ success: false, message: 'blood_group, latitude, and longitude are required.' });
  }

  let sql = `
    SELECT bb.*, bbi.units_available, bbi.updated_at AS stock_updated_at
    FROM blood_banks bb
    INNER JOIN blood_bank_inventory bbi ON bbi.blood_bank_id = bb.blood_bank_id
    WHERE bb.verification_status = 'Approved'
      AND bb.is_active = 1
      AND bbi.blood_group = ?
      AND bbi.units_available > 0
  `;
  const params = [blood_group];

  if (sector_type && ['Government', 'Private', 'Charitable_Trust'].includes(sector_type)) {
    sql += ' AND bb.sector_type = ?';
    params.push(sector_type);
  }

  db.query(sql, params, (err, rows) => {
    if (err) {
      console.error('Nearby stock error:', err);
      return res.status(500).json({ success: false, message: 'Failed to fetch nearby blood bank stock.' });
    }

    const lat = parseFloat(latitude);
    const lon = parseFloat(longitude);

    const results = rows
      .map((bb) => {
        const distance_km = calculateDistanceKm(lat, lon, parseFloat(bb.latitude), parseFloat(bb.longitude));
        return {
          ...bb,
          distance_km,
          fee_guidance: getNbtcFeeGuidance(bb.sector_type)
        };
      })
      .filter((bb) => bb.distance_km <= parseFloat(radius_km))
      .sort((a, b) => a.distance_km - b.distance_km);

    return res.json({ success: true, count: results.length, blood_banks: results });
  });
};

// 3. Escalate Emergency Request to Blood Bank
const createStockEscalation = (req, res) => {
  const { request_id, blood_bank_id, blood_group, units_requested = 1, is_exempt_free_category = 0 } = req.body;

  db.query('SELECT * FROM blood_requests WHERE request_id = ?', [request_id], (err, reqs) => {
    if (err || !reqs.length) {
      return res.status(404).json({ success: false, message: 'Blood request not found.' });
    }

    const hospitalId = reqs[0].assigned_hospital_id || null;
    const insertSql = `
      INSERT INTO stock_escalations (request_id, hospital_id, blood_bank_id, blood_group, units_requested, is_exempt_free_category)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    db.query(
      insertSql,
      [request_id, hospitalId, blood_bank_id, blood_group, units_requested, is_exempt_free_category ? 1 : 0],
      (insErr, result) => {
        if (insErr) {
          console.error('Stock escalation insert error:', insErr);
          return res.status(500).json({ success: false, message: 'Failed to escalate request.' });
        }

        db.query('SELECT user_id FROM blood_banks WHERE blood_bank_id = ?', [blood_bank_id], (bErr, banks) => {
          if (!bErr && banks.length) {
            const urgencyLabel = reqs[0].emergency_level || reqs[0].urgency || 'Urgent';
            db.query(
              `INSERT INTO notifications (user_id, title, message, notification_type)
               VALUES (?, ?, ?, 'Emergency_Escalation')`,
              [
                banks[0].user_id,
                `Emergency Stock Requisition: ${units_requested} Unit(s) ${blood_group}`,
                `Request #${request_id} (${urgencyLabel}) requires ${units_requested} unit(s) of ${blood_group}. Please review and reserve cleared shelf units.`
              ]
            );
          }
          return res.status(201).json({
            success: true,
            escalation_id: result.insertId,
            message: 'Stock requisition sent to Blood Bank.'
          });
        });
      }
    );
  });
};

// 4. Update Escalation Status + Automatic Low-Stock Replenishment Trigger
const updateEscalationStatus = (req, res) => {
  const { escalation_id } = req.params;
  const { status } = req.body;

  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Unauthorized.' });
    const bank = banks[0];

    db.query(
      'SELECT * FROM stock_escalations WHERE escalation_id = ? AND blood_bank_id = ?',
      [escalation_id, bank.blood_bank_id],
      (eErr, escRows) => {
        if (eErr || !escRows.length) return res.status(404).json({ success: false, message: 'Escalation not found.' });
        const esc = escRows[0];

        const finalizeStatus = (extraMessage = '', autoAlertFailed = false) => {
          db.query('UPDATE stock_escalations SET status = ? WHERE escalation_id = ?', [status, escalation_id], (uErr) => {
            if (uErr) return res.status(500).json({ success: false, message: 'Failed to update status.' });
            return res.json({
              success: true,
              auto_alert_failed: autoAlertFailed,
              message: `Escalation marked as ${status}.${extraMessage}`
            });
          });
        };

        if (status === 'Reserved' && esc.status === 'Pending') {
          db.query(
            'SELECT units_available, min_threshold FROM blood_bank_inventory WHERE blood_bank_id = ? AND blood_group = ?',
            [bank.blood_bank_id, esc.blood_group],
            (iErr, inv) => {
              if (iErr || !inv.length || inv[0].units_available < esc.units_requested) {
                return res.status(400).json({ success: false, message: 'Insufficient cleared shelf units to reserve.' });
              }

              const remainingUnits = inv[0].units_available - esc.units_requested;
              const minThreshold = inv[0].min_threshold;

              db.query(
                'UPDATE blood_bank_inventory SET units_available = ? WHERE blood_bank_id = ? AND blood_group = ?',
                [remainingUnits, bank.blood_bank_id, esc.blood_group],
                (dErr) => {
                  if (dErr) return res.status(500).json({ success: false, message: 'Failed to deduct shelf stock.' });

                  // Automatically trigger replenishment if stock dropped below threshold
                  if (remainingUnits < minThreshold) {
                    const recentCheckSql = `
                      SELECT COUNT(*) AS recent_count
                      FROM notifications
                      WHERE notification_type = 'Blood_Bank_Shortage'
                        AND title LIKE ?
                        AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                    `;
                    db.query(
                      recentCheckSql,
                      [`%${esc.blood_group} Needed at ${bank.blood_bank_name}%`],
                      (chkErr, chkRows) => {
                        if (!chkErr && chkRows[0].recent_count > 0) {
                          return finalizeStatus(
                            ` (${esc.blood_group} is low, auto-alert already dispatched within 24h—use Manual Alert button if needed.)`
                          );
                        }

                        dispatchShortageReplenishment(bank, esc.blood_group, 15, (repErr, notifiedCount) => {
                          if (repErr) {
                            console.error('Auto-replenishment failed:', repErr);
                            return finalizeStatus(
                              ` Warning: ${esc.blood_group} dropped below threshold, but automatic donor alert failed. Please click the manual "Alert Donors" button.`,
                              true
                            );
                          }
                          return finalizeStatus(
                            ` Auto-Replenishment triggered: alerted ${notifiedCount} eligible ${esc.blood_group} donor(s).`
                          );
                        });
                      }
                    );
                  } else {
                    finalizeStatus();
                  }
                }
              );
            }
          );
        } else {
          finalizeStatus();
        }
      }
    );
  });
};

// 5. Manual Backup: Reverse Shortage Replenishment Alert to Eligible Local Donors
const triggerShortageAlert = (req, res) => {
  const { blood_group, radius_km = 15 } = req.body;

  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Unauthorized.' });
    const bank = banks[0];

    dispatchShortageReplenishment(bank, blood_group, radius_km, (repErr, notifiedCount) => {
      if (repErr) {
        return res.status(500).json({ success: false, message: 'Failed to send manual shortage alert.' });
      }
      return res.json({
        success: true,
        notified_donors: notifiedCount,
        message: `Manual replenishment alert sent to ${notifiedCount} eligible ${blood_group} donor(s).`
      });
    });
  });
};

// 6. Log Collected Unit into NBTC Quarantine
const logQuarantineUnit = (req, res) => {
  const { donor_id, blood_group, source_type = 'Voluntary_WalkIn', source_ref_id = null } = req.body;

  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Unauthorized.' });

    const sql = `
      INSERT INTO donation_units_screening (donor_id, blood_bank_id, source_type, source_ref_id, blood_group, quarantine_status)
      VALUES (?, ?, ?, ?, ?, 'Quarantined_TTI_Pending')
    `;

    db.query(sql, [donor_id, banks[0].blood_bank_id, source_type, source_ref_id, blood_group], (iErr, result) => {
      if (iErr) {
        console.error('Quarantine log error:', iErr);
        return res.status(500).json({ success: false, message: 'Failed to log quarantined unit.' });
      }

      db.query(
        `UPDATE donor_profile
         SET last_donation_date = CURDATE(), availability = 'Not Accepting Requests'
         WHERE donor_id = ?`,
        [donor_id]
      );

      return res.status(201).json({
        success: true,
        unit_id: result.insertId,
        message: 'Unit logged in Quarantined_TTI_Pending state. Mandatory 5-TTI screening required before shelf release.'
      });
    });
  });
};

// 7. Submit Mandatory 5-TTI Lab Screening Outcome
const submitTtiScreening = (req, res) => {
  const { unit_id } = req.params;
  const { outcome, reactive_marker = 'None', referral_center = '' } = req.body;

  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Unauthorized.' });
    const bank = banks[0];

    db.query(
      'SELECT * FROM donation_units_screening WHERE unit_id = ? AND blood_bank_id = ?',
      [unit_id, bank.blood_bank_id],
      (uErr, units) => {
        if (uErr || !units.length) return res.status(404).json({ success: false, message: 'Quarantined unit not found.' });
        const unit = units[0];

        if (unit.quarantine_status !== 'Quarantined_TTI_Pending') {
          return res.status(400).json({ success: false, message: 'TTI screening already finalized for this unit.' });
        }

        if (outcome === 'Cleared_Available') {
          db.query(
            `UPDATE donation_units_screening
             SET quarantine_status = 'Cleared_Available', reactive_marker = 'None', screened_at = NOW()
             WHERE unit_id = ?`,
            [unit_id],
            (cErr) => {
              if (cErr) return res.status(500).json({ success: false, message: 'Failed to clear unit.' });

              db.query(
                `INSERT INTO blood_bank_inventory (blood_bank_id, blood_group, units_available)
                 VALUES (?, ?, 1)
                 ON DUPLICATE KEY UPDATE units_available = units_available + 1`,
                [bank.blood_bank_id, unit.blood_group],
                () => {
                  return res.json({
                    success: true,
                    message: `Unit #${unit_id} (${unit.blood_group}) passed all 5 mandatory TTI tests and is now live in cleared inventory.`
                  });
                }
              );
            }
          );
          return;
        }

        if (outcome === 'Discarded_Reactive') {
          db.query(
            `UPDATE donation_units_screening
             SET quarantine_status = 'Discarded_Reactive',
                 reactive_marker = ?,
                 recall_status = 'Confidential_Notice_Sent',
                 referral_center = ?,
                 screened_at = NOW()
             WHERE unit_id = ?`,
            [reactive_marker, referral_center || 'Designated ICTC / NVHCP / Hospital Clinic', unit_id],
            (dErr) => {
              if (dErr) return res.status(500).json({ success: false, message: 'Failed to record reactive unit.' });

              db.query(
                `UPDATE donor_profile
                 SET tti_deferral = 1,
                     deferral_reason = 'NBTC Post-Donation TTI Screening Recall',
                     availability = 'Not Accepting Requests'
                 WHERE donor_id = ?`,
                [unit.donor_id]
              );

              db.query('SELECT user_id FROM donor_profile WHERE donor_id = ?', [unit.donor_id], (drErr, donorRows) => {
                if (!drErr && donorRows.length) {
                  const counsellorPhone = bank.counsellor_phone || bank.contact_number;
                  db.query(
                    `INSERT INTO notifications (user_id, title, message, notification_type)
                     VALUES (?, ?, ?, 'Confidential_Health_Recall')`,
                    [
                      donorRows[0].user_id,
                      `Confidential Health Follow-Up Notice — ${bank.blood_bank_name}`,
                      `During routine post-donation laboratory screening at ${bank.blood_bank_name} (${bank.address}), a preliminary marker was detected that requires an in-person confidential consultation, repeat confirmatory testing, and hospital referral. Please visit our Medical Counsellor or call ${counsellorPhone} at your earliest convenience. For safety, your donor profile has been placed on hold.`
                    ]
                  );
                }

                return res.json({
                  success: true,
                  message: `Unit #${unit_id} marked Discarded_Reactive, donor safety-locked, and confidential NBTC counselling recall dispatched.`
                });
              });
            }
          );
          return;
        }

        return res.status(400).json({ success: false, message: 'Invalid screening outcome.' });
      }
    );
  });
};

// 8. Record In-Person Counselling & Hospital Referral Completion
const updateRecallFollowUp = (req, res) => {
  const { unit_id } = req.params;
  const { referral_center } = req.body;

  db.query('SELECT blood_bank_id FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Unauthorized.' });

    db.query(
      `UPDATE donation_units_screening
       SET recall_status = 'Counselled_And_Referred',
           referral_center = COALESCE(NULLIF(?, ''), referral_center)
       WHERE unit_id = ? AND blood_bank_id = ?`,
      [referral_center || '', unit_id, banks[0].blood_bank_id],
      (uErr) => {
        if (uErr) return res.status(500).json({ success: false, message: 'Failed to update recall status.' });
        return res.json({ success: true, message: 'Donor counselling and hospital referral recorded.' });
      }
    );
  });
};

module.exports = {
  getDashboard,
  getNearbyStock,
  createStockEscalation,
  updateEscalationStatus,
  triggerShortageAlert,
  logQuarantineUnit,
  submitTtiScreening,
  updateRecallFollowUp
};