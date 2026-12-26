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
  if (!lastDonationDate) return true;
  const requiredDays = String(gender || '').toLowerCase() === 'female' ? 120 : 90;
  const diffDays = Math.floor((Date.now() - new Date(lastDonationDate).getTime()) / (1000 * 60 * 60 * 24));
  return diffDays >= requiredDays;
}

function formatDateOnly(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().split('T')[0];
  return String(val).split('T')[0];
}

// 1. Get NGO Dashboard (Profile + Scheduled Camps + Approved Partner Blood Banks)
const getNgoDashboard = (req, res) => {
  db.query('SELECT * FROM ngos WHERE user_id = ?', [req.user.user_id], (err, ngos) => {
    if (err || !ngos.length) {
      return res.status(404).json({ success: false, message: 'NGO profile not found.' });
    }
    const ngo = ngos[0];

    const campsSql = `
      SELECT dc.*, bb.blood_bank_name, bb.sector_type, bb.contact_number AS blood_bank_phone,
             (SELECT COUNT(*) FROM camp_rsvps cr WHERE cr.camp_id = dc.camp_id) AS rsvp_count
      FROM donation_camps dc
      INNER JOIN blood_banks bb ON bb.blood_bank_id = dc.partner_blood_bank_id
      WHERE dc.ngo_id = ?
      ORDER BY dc.camp_date DESC
    `;

    const banksSql = `
      SELECT blood_bank_id, blood_bank_name, sector_type, is_rbtc, city, area, contact_number
      FROM blood_banks
      WHERE verification_status = 'Approved' AND is_active = 1
      ORDER BY blood_bank_name ASC
    `;

    db.query(campsSql, [ngo.ngo_id], (cErr, camps) => {
      if (cErr) return res.status(500).json({ success: false, message: 'Failed to load NGO camps.' });

      db.query(banksSql, (bErr, approvedBanks) => {
        if (bErr) return res.status(500).json({ success: false, message: 'Failed to load approved blood banks.' });

        return res.json({
          success: true,
          ngo,
          camps,
          approvedBanks
        });
      });
    });
  });
};

// 2. Propose Voluntary Blood Donation Camp (Must Partner with Approved Blood Bank)
const createCamp = (req, res) => {
  const {
    partner_blood_bank_id,
    camp_title,
    venue_address,
    city,
    latitude,
    longitude,
    camp_date,
    target_blood_groups = 'All Groups'
  } = req.body;

  if (!partner_blood_bank_id || !camp_title || !venue_address || !city || !latitude || !longitude || !camp_date) {
    return res.status(400).json({ success: false, message: 'All camp details and partner blood bank are required.' });
  }

  db.query('SELECT * FROM ngos WHERE user_id = ?', [req.user.user_id], (err, ngos) => {
    if (err || !ngos.length) return res.status(403).json({ success: false, message: 'NGO profile not found.' });
    if (ngos[0].verification_status !== 'Approved') {
      return res.status(403).json({ success: false, message: 'Your NGO must be Admin-verified before scheduling camps.' });
    }

    db.query(
      'SELECT * FROM blood_banks WHERE blood_bank_id = ? AND verification_status = "Approved"',
      [partner_blood_bank_id],
      (bErr, banks) => {
        if (bErr || !banks.length) {
          return res.status(400).json({
            success: false,
            message: 'NBTC Rule: Camp must partner with an Admin-approved licensed Blood Bank.'
          });
        }

        const insertSql = `
          INSERT INTO donation_camps
            (ngo_id, partner_blood_bank_id, camp_title, venue_address, city, latitude, longitude, camp_date, target_blood_groups, partnership_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending_Bank_Approval')
        `;

        db.query(
          insertSql,
          [ngos[0].ngo_id, partner_blood_bank_id, camp_title, venue_address, city, latitude, longitude, camp_date, target_blood_groups],
          (iErr, result) => {
            if (iErr) {
              console.error('Create camp error:', iErr);
              return res.status(500).json({ success: false, message: 'Failed to schedule camp.' });
            }

            db.query(
              `INSERT INTO notifications (user_id, title, message, notification_type, is_read)
               VALUES (?, ?, ?, 'Camp_Partnership_Request', 0)`,
              [
                banks[0].user_id,
                `New Blood Camp Partnership Request: ${camp_title}`,
                `${ngos[0].ngo_name} has requested your licensed medical team for a voluntary camp at ${venue_address} on ${formatDateOnly(camp_date)}.`
              ],
              (nErr) => {
                if (nErr) console.error('Camp partnership notification error:', nErr);
              }
            );

            return res.status(201).json({
              success: true,
              camp_id: result.insertId,
              message: 'Camp submitted! Awaiting medical collection & TTI screening approval from the partnered Blood Bank.'
            });
          }
        );
      }
    );
  });
};

// 3. Blood Bank Approves/Declines NGO Camp Partnership & Mobilizes Local Donors
const updateCampPartnership = (req, res) => {
  const { camp_id } = req.params;
  const { action } = req.body;

  db.query('SELECT * FROM blood_banks WHERE user_id = ?', [req.user.user_id], (err, banks) => {
    if (err || !banks.length) return res.status(403).json({ success: false, message: 'Blood Bank privileges required.' });
    const bank = banks[0];

    const campSql = `
      SELECT dc.*, n.ngo_name, n.user_id AS ngo_user_id
      FROM donation_camps dc
      INNER JOIN ngos n ON n.ngo_id = dc.ngo_id
      WHERE dc.camp_id = ? AND dc.partner_blood_bank_id = ?
    `;

    db.query(campSql, [camp_id, bank.blood_bank_id], (cErr, camps) => {
      if (cErr || !camps.length) return res.status(404).json({ success: false, message: 'Camp partnership not found.' });
      const camp = camps[0];
      const cleanDate = formatDateOnly(camp.camp_date);

      db.query(
        'UPDATE donation_camps SET partnership_status = ? WHERE camp_id = ?',
        [action, camp_id],
        (uErr) => {
          if (uErr) return res.status(500).json({ success: false, message: 'Failed to update camp status.' });

          db.query(
            `INSERT INTO notifications (user_id, title, message, notification_type, is_read)
             VALUES (?, ?, ?, 'Camp_Partnership_Update', 0)`,
            [
              camp.ngo_user_id,
              `Blood Camp "${camp.camp_title}" ${action} by ${bank.blood_bank_name}`,
              action === 'Approved'
                ? `${bank.blood_bank_name} confirmed medical collection & 5-TTI screening support for your camp on ${cleanDate}. Nearby eligible donors are being mobilized.`
                : `${bank.blood_bank_name} declined the partnership request for "${camp.camp_title}".`
            ],
            (nErr) => {
              if (nErr) console.error('NGO camp update notification error:', nErr);
            }
          );

          if (action !== 'Approved') {
            return res.json({ success: true, message: 'Camp partnership declined.' });
          }

          const donorSql = `
            SELECT dp.*
            FROM donor_profile dp
            INNER JOIN users u ON u.user_id = dp.user_id
            WHERE dp.tti_deferral = 0
              AND LOWER(u.status) = 'active'
          `;

          db.query(donorSql, (dErr, donors) => {
            let mobilizedCount = 0;
            if (!dErr && donors.length) {
              for (const d of donors) {
                if (!evaluateDonorCooldown(d.last_donation_date, d.gender)) continue;

                if (d.latitude && d.longitude) {
                  const dist = calculateDistanceKm(
                    parseFloat(camp.latitude),
                    parseFloat(camp.longitude),
                    parseFloat(d.latitude),
                    parseFloat(d.longitude)
                  );
                  if (dist > 20) continue;
                }

                db.query(
                  `INSERT INTO notifications (user_id, title, message, notification_type, is_read)
                   VALUES (?, ?, ?, 'Donation_Camp_Invite', 0)`,
                  [
                    d.user_id,
                    `Voluntary Blood Camp: ${camp.camp_title} (${cleanDate})`,
                    `Organized by ${camp.ngo_name} with medical collection & TTI screening by ${bank.blood_bank_name} at ${camp.venue_address}. Your NBTC cooldown is clear—RSVP from your dashboard!`
                  ],
                  (dnErr) => {
                    if (dnErr) console.error('Donor camp invite notification error:', dnErr);
                  }
                );
                mobilizedCount++;
              }
            }

            return res.json({
              success: true,
              mobilized_donors: mobilizedCount,
              message: `Camp approved! Mobilization invites sent to ${mobilizedCount} eligible donor(s) within 20 km.`
            });
          });
        }
      );
    });
  });
};

// 4. List Upcoming Blood-Bank-Approved Camps for Donors
const getActiveCamps = (req, res) => {
  const sql = `
    SELECT dc.*, n.ngo_name, bb.blood_bank_name, bb.sector_type,
           (SELECT COUNT(*) FROM camp_rsvps cr WHERE cr.camp_id = dc.camp_id) AS rsvp_count
    FROM donation_camps dc
    INNER JOIN ngos n ON n.ngo_id = dc.ngo_id
    INNER JOIN blood_banks bb ON bb.blood_bank_id = dc.partner_blood_bank_id
    WHERE dc.partnership_status = 'Approved'
      AND dc.camp_date >= CURDATE()
    ORDER BY dc.camp_date ASC
  `;
  db.query(sql, (err, camps) => {
    if (err) return res.status(500).json({ success: false, message: 'Failed to load active camps.' });
    return res.json({ success: true, camps });
  });
};

// 5. Donor RSVP to a Voluntary Camp
const rsvpCamp = (req, res) => {
  const { camp_id } = req.params;

  db.query('SELECT * FROM donor_profile WHERE user_id = ?', [req.user.user_id], (err, donors) => {
    if (err || !donors.length) return res.status(403).json({ success: false, message: 'Donor profile required.' });
    const donor = donors[0];

    if (donor.tti_deferral) {
      return res.status(403).json({
        success: false,
        message: 'Your donor profile is currently deferred under NBTC safety protocols. Please complete your Blood Bank medical consultation first.'
      });
    }

    if (!evaluateDonorCooldown(donor.last_donation_date, donor.gender)) {
      return res.status(400).json({
        success: false,
        message: 'You are still within your mandatory NBTC post-donation recovery interval (90 days male / 120 days female).'
      });
    }

    db.query(
      'INSERT IGNORE INTO camp_rsvps (camp_id, donor_id) VALUES (?, ?)',
      [camp_id, donor.donor_id],
      (rErr) => {
        if (rErr) return res.status(500).json({ success: false, message: 'Failed to register camp RSVP.' });
        return res.json({ success: true, message: 'RSVP confirmed! Thank you for pledging to donate at this camp.' });
      }
    );
  });
};

module.exports = {
  getNgoDashboard,
  createCamp,
  updateCampPartnership,
  getActiveCamps,
  rsvpCamp
};