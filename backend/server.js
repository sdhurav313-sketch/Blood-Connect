require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const db = require('./config/db');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Health check for Railway probes
app.get('/api/health', (req, res) => {
    db.query('SELECT 1', (err) => {
        if (err) {
            return res.status(500).json({ ok: false, db: 'disconnected', error: err.message });
        }
        return res.status(200).json({ ok: true, db: 'connected' });
    });
});

// Frontend static files (anchored to backend/server.js location)
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

// Import routes
const authRoutes = require('./routes/authRoutes');
const donorRoutes = require('./routes/donorRoutes');
const requestRoutes = require('./routes/requestRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const donorRequestRoutes = require('./routes/donorRequestRoutes');
const adminRoutes = require('./routes/adminRoutes');
const hospitalRoutes = require('./routes/hospitalRoutes');
const bloodBankRoutes = require('./routes/bloodBankRoutes');
const ngoRoutes = require('./routes/ngoRoutes');
const { router: aiRoutes } = require('./routes/aiRoutes');

// Register API routes
app.use('/api/auth', authRoutes);
app.use('/api/donor', donorRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/donor-requests', donorRequestRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/hospitals', hospitalRoutes);
app.use('/api/blood-banks', bloodBankRoutes);
app.use('/api/ngos', ngoRoutes);
app.use('/api/ai', aiRoutes);

// Test route
app.get('/api/requests/test', (req, res) => {
    res.json({
        message: 'Request route is registered'
    });
});

// Home route
app.get('/', (req, res) => {
    res.sendFile(path.join(frontendDir, 'index.html'));
});

// Start server
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);

    db.query('SELECT 1', (err) => {
        if (err) {
            console.error('Database connection failed:', err);
        } else {
            console.log('MySQL database connected successfully');
        }
    });
});