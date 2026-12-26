
const express = require('express');

const {
    registerUser,
    loginUser,
    getAccountProfile,
    updateAccount
} = require('../controllers/authController');

const {
    verifyToken
} = require('../middleware/authMiddleware');

const router = express.Router();

// Registration
router.post('/register', registerUser);

// Login
router.post('/login', loginUser);

// Get logged-in user's profile
router.get('/profile', verifyToken, getAccountProfile);

// Update logged-in user's profile
router.put('/update-account', verifyToken, updateAccount);

module.exports = router;
