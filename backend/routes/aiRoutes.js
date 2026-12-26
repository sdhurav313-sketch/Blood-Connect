const express = require('express');
const router = express.Router();

const GEMINI_MODEL = 'gemini-flash-latest';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/**
 * Helper to call Google Gemini REST API using Node's native fetch()
 */
async function callGemini(prompt, expectJson = false) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'paste_your_copied_api_key_here') {
    console.warn('⚠️ GEMINI_API_KEY missing or placeholder in .env');
    return null;
  }

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    ...(expectJson && {
      generationConfig: { responseMimeType: 'application/json' }
    })
  };

  try {
    const response = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error('Gemini API HTTP error:', response.status, errBody);
      return null;
    }

    const data = await response.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch (err) {
    console.error('Gemini API fallback triggered:', err.message);
    return null;
  }
}

// ============================================================================
// AI FEATURE #1: Emergency Natural-Language Request Quick-Fill Parser
// Endpoint: POST /api/ai/parse-request
// ============================================================================
router.post('/parse-request', async (req, res) => {
  const { rawText } = req.body;
  if (!rawText || !rawText.trim()) {
    return res.status(400).json({ error: 'Please enter an emergency description.' });
  }

  const prompt = `Extract emergency blood request details from the text below into strict JSON with these exact keys:
{
  "blood_group": "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-" | "",
  "units": integer (default 1),
  "hospital_name": string (empty string if not mentioned),
  "city": string (default "Bengaluru"),
  "urgency": "Normal" | "Urgent" | "Critical"
}
Emergency text: "${rawText.replace(/"/g, '\\"')}"`;

  const aiReply = await callGemini(prompt, true);
  if (aiReply) {
    try {
      const parsed = JSON.parse(aiReply);
      return res.json({ source: 'ai', parsed });
    } catch (e) {
      console.error('JSON parse fallback:', e.message);
    }
  }

  // Deterministic Smart Parser Fallback (handles o+, O-, "o positive", "ab negative", etc.)
  const bgMatch = rawText.match(/(?:^|[\s,(])(AB|A|B|O)\s*([+-]|positive|negative|pos|neg)(?=$|[\s,.)!?])/i);
  let extractedBg = '';
  if (bgMatch) {
    const group = bgMatch[1].toUpperCase();
    const rhRaw = bgMatch[2].toLowerCase();
    const sign = (rhRaw === '-' || rhRaw.startsWith('neg')) ? '-' : '+';
    extractedBg = `${group}${sign}`;
  }

  const unitMatch = rawText.match(/(\d+)\s*(unit|units|bag|bags|pint|pints)/i);
  const isCritical = /critical|accident|icu|life|immediate|asap/i.test(rawText);

  return res.json({
    source: 'fallback',
    parsed: {
      blood_group: extractedBg,
      units: unitMatch ? parseInt(unitMatch[1], 10) : 1,
      hospital_name: '',
      city: 'Bengaluru',
      urgency: isCritical ? 'Critical' : 'Urgent'
    }
  });
});

// ============================================================================
// AI FEATURE #3: NBTC Eligibility Screener + Pre & Post-Donation Precautions
// Endpoint: POST /api/ai/donor-guidance
// ============================================================================
router.post('/donor-guidance', async (req, res) => {
  const {
    age = 21,
    weightKg = 60,
    gender = 'Male',
    daysSinceLastDonation = 120,
    hasRecentIllnessOrMeds = false,
    hadAlcoholLast24h = false,
    hadTattooOrSurgery6m = false,
    bloodGroup = 'O+'
  } = req.body;

  // 1. Deterministic India NBTC Clinical Rules Check
  const minGapDays = String(gender).toLowerCase() === 'female' ? 120 : 90;
  const deferrals = [];

  if (Number(age) < 18 || Number(age) > 65) {
    deferrals.push('Age must be between 18 and 65 years (≤ 60 for first-time donors).');
  }
  if (Number(weightKg) < 45) {
    deferrals.push('Minimum body weight required is 45 kg.');
  }
  if (Number(daysSinceLastDonation) < minGapDays) {
    deferrals.push(
      `Minimum interval for ${gender} donors is ${minGapDays} days (${minGapDays - Number(daysSinceLastDonation)} days remaining).`
    );
  }
  if (hasRecentIllnessOrMeds) {
    deferrals.push('Active fever, cold, or recent antibiotics require full recovery before donating.');
  }
  if (hadAlcoholLast24h) {
    deferrals.push('Must abstain from alcohol for at least 24–48 hours prior to donation.');
  }
  if (hadTattooOrSurgery6m) {
    deferrals.push('Recent tattoo, piercing, or surgery requires a 6–12 month deferral window.');
  }

  const eligible = deferrals.length === 0;

  // 2. Standard NBTC Before-Donation Rules & Measures
  const preDonationRules = [
    'Eat a light, iron-rich meal 2–4 hours before donating (never donate on an empty stomach).',
    'Drink 500 mL of extra water 2 hours prior and get 7–8 hours of sleep the night before.',
    'Avoid alcohol for 24–48 hours and skip fatty or oily foods before donation.',
    'Carry a valid government photo ID (Aadhaar / PAN) and disclose all medications to the medical officer.'
  ];

  // 3. Standard NBTC After-Donation Precautions
  const postDonationPrecautions = [
    'Rest for 10–15 minutes at the hospital observation area and consume the provided juice and snack.',
    'Keep the adhesive bandage on for 3–4 hours and avoid heavy lifting or gym workouts for 24 hours.',
    'Drink plenty of fluids over the next 24 hours and avoid smoking or alcohol.',
    'Include iron-rich foods (spinach, dates, legumes, eggs) over the next 7 days to replenish hemoglobin.'
  ];

  // 4. Personalized AI Clinical Guidance
  const prompt = `You are a clinical blood-donation assistant in Bengaluru following India NBTC guidelines.
Donor details: Age ${age}, Weight ${weightKg} kg, Gender ${gender}, Blood Group ${bloodGroup}, Eligible: ${eligible}.
Deferral reasons: ${deferrals.join('; ') || 'None'}.
Write a supportive, clear 3-sentence clinical note stating whether they are eligible to donate today and highlighting the top rule/precaution they should take today.`;

  const aiAdvice = await callGemini(prompt, false);

  const fallbackSummary = eligible
    ? `You meet all India NBTC baseline eligibility criteria for ${bloodGroup} blood donation. Please eat a light meal 2–4 hours prior, drink 500 mL of water, and carry a valid government photo ID to the hospital.`
    : `You are currently temporarily deferred from donating based on NBTC donor safety rules. Please follow the deferral guidance listed above and keep your status as Unavailable until cleared.`;

  return res.json({
    eligible,
    deferrals,
    preDonationRules,
    postDonationPrecautions,
    aiSummary: aiAdvice || fallbackSummary
  });
});

// ============================================================================
// AI FEATURE #4: Bilingual (English + Kannada) Emergency Alert Generator
// ============================================================================
async function generateBilingualAlert({ bloodGroup, units = 1, hospitalName = 'Hospital', urgency = 'Urgent', distanceKm = null }) {
  const distText = distanceKm ? ` (${distanceKm} km away)` : '';
  const prompt = `Generate a concise 2-line emergency blood donation alert in BOTH English and Kannada for Bengaluru donors.
Details: ${units} unit(s) of ${bloodGroup} blood needed (${urgency}) at ${hospitalName}${distText}.
Include a brief reminder to hydrate and carry photo ID. Keep total output under 260 characters.`;

  const aiMsg = await callGemini(prompt, false);
  return (
    aiMsg ||
    `🚨 ${String(urgency).toUpperCase()}: ${units} unit(s) of ${bloodGroup} needed at ${hospitalName}${distText}. ತುರ್ತು: ${hospitalName} ಆಸ್ಪತ್ರೆಯಲ್ಲಿ ${bloodGroup} ರಕ್ತದ ಅವಶ್ಯಕತೆಯಿದೆ. Hydrate & carry ID.`
  );
}

router.post('/generate-alert', async (req, res) => {
  const message = await generateBilingualAlert(req.body || {});
  res.json({ message });
});

module.exports = { router, generateBilingualAlert };