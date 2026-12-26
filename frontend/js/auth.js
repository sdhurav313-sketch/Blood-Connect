// ========================================
// LOGIN USER
// Registration is handled directly by register.html
// ========================================

const loginForm = document.getElementById('loginForm');

if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        if (!email || !password) {
            alert('Please enter your email and password.');
            return;
        }

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    email,
                    password
                })
            });

            const data = await response.json();

            if (!response.ok) {
                alert(data.message || 'Login failed.');
                return;
            }

            if (!data.user || !data.token) {
                alert(
                    'Login response is missing user details or authentication token.'
                );
                return;
            }

            // Clear previous login information.
            localStorage.removeItem('user');
            localStorage.removeItem('token');

            // Store authenticated user and JWT.
            localStorage.setItem(
                'user',
                JSON.stringify(data.user)
            );

            localStorage.setItem('token', data.token);

            // Redirect according to account role.
            if (data.user.role === 'donor') {
                window.location.href = 'donor.html';

            } else if (data.user.role === 'requester') {
                window.location.href = 'requester.html';

            } else if (data.user.role === 'admin') {
                window.location.href = 'admin.html';

            } else if (data.user.role === 'hospital') {
                window.location.href = 'hospital.html';

            } else if (data.user.role === 'blood_bank') {
                window.location.href = 'blood-bank.html';

            } else if (data.user.role === 'ngo') {
                window.location.href = 'ngo.html';

            } else {
                localStorage.removeItem('user');
                localStorage.removeItem('token');

                alert('Unknown account type.');
            }

        } catch (error) {
            console.error('Login error:', error);

            alert('Unable to connect to the server.');
        }
    });
}