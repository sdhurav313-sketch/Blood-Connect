document.addEventListener('DOMContentLoaded', () => {

    const API_URL = '/api/auth';
    const REQUEST_API = '/api/requests';

    const profileForm = document.getElementById('requesterProfileForm');
    const messageElement = document.getElementById('profileMessage');
    const saveButton = document.getElementById('saveProfileBtn');

    const token = localStorage.getItem('token');

    // Check login
    if (!token) {
        alert('Please login first.');
        window.location.href = 'login.html';
        return;
    }

    // Authentication headers
    function getHeaders() {
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
        };
    }

    // Handle expired session
    function handleUnauthorized() {
        localStorage.removeItem('token');
        localStorage.removeItem('user');

        alert('Your session has expired. Please login again.');
        window.location.href = 'login.html';
    }

    // Display profile messages
    function showMessage(message, success = false) {
        messageElement.textContent = message;
        messageElement.style.color = success ? 'green' : 'red';
    }


    // ====================================
    // LOAD REQUESTER PROFILE
    // ====================================

    async function loadProfile() {

        try {

            const response = await fetch(`${API_URL}/profile`, {
                method: 'GET',
                headers: getHeaders(),
                cache: 'no-store'
            });

            const data = await response.json();

            if (response.status === 401 || response.status === 403) {
                handleUnauthorized();
                return false;
            }

            if (!response.ok) {
                throw new Error(data.message || 'Could not load profile');
            }

            const profile = data.profile;

            if (profile.role !== 'requester') {

                showMessage('This page is only available to requester accounts.');

                profileForm.querySelectorAll('input, textarea, button')
                    .forEach(element => element.disabled = true);

                return false;
            }

            document.getElementById('name').value = profile.name || '';
            document.getElementById('email').value = profile.email || '';
            document.getElementById('phone').value = profile.phone || '';

            document.getElementById('state').value = profile.state || '';
            document.getElementById('city').value = profile.city || '';
            document.getElementById('area').value = profile.area || '';
            document.getElementById('address').value = profile.address || '';

            return true;

        } catch (error) {

            console.error('Profile loading error:', error);
            showMessage(error.message);

            return false;
        }
    }


    // ====================================
    // LOAD REQUEST STATISTICS
    // ====================================

    async function loadStatistics() {

        const statisticsMessage =
            document.getElementById('statisticsMessage');

        try {

            const response = await fetch(
                `${REQUEST_API}/my-statistics`,
                {
                    method: 'GET',
                    headers: getHeaders(),
                    cache: 'no-store'
                }
            );

            const data = await response.json();

            if (response.status === 401 || response.status === 403) {
                handleUnauthorized();
                return;
            }

            if (!response.ok) {
                throw new Error(
                    data.message || 'Unable to load request statistics.'
                );
            }

            const statistics = data.statistics;

            document.getElementById('totalRequests').textContent =
                statistics.total_requests;

            document.getElementById('activeRequests').textContent =
                statistics.active_requests;

            document.getElementById('completedRequests').textContent =
                statistics.completed_requests;

            document.getElementById('cancelledRequests').textContent =
                statistics.cancelled_requests;

            statisticsMessage.textContent = '';

        } catch (error) {

            console.error('Statistics loading error:', error);

            statisticsMessage.textContent =
                'Unable to load request statistics. Please refresh the page.';

            statisticsMessage.style.color = 'red';
        }
    }


    // ====================================
    // SAVE REQUESTER PROFILE
    // ====================================

    profileForm.addEventListener('submit', async (event) => {

        event.preventDefault();

        saveButton.disabled = true;
        saveButton.textContent = 'Saving...';

        showMessage('');

        const profileData = {

            name: document.getElementById('name').value.trim(),
            email: document.getElementById('email').value.trim(),
            phone: document.getElementById('phone').value.trim(),

            state: document.getElementById('state').value.trim(),
            city: document.getElementById('city').value.trim(),
            area: document.getElementById('area').value.trim(),
            address: document.getElementById('address').value.trim()

        };

        try {

            const response = await fetch(`${API_URL}/update-account`, {

                method: 'PUT',
                headers: getHeaders(),
                body: JSON.stringify(profileData)

            });

            const data = await response.json();

            if (response.status === 401 || response.status === 403) {
                handleUnauthorized();
                return;
            }

            if (!response.ok) {
                throw new Error(data.message || 'Profile update failed');
            }

            showMessage('Profile updated successfully!', true);

            await loadProfile();

            // Update stored user details
            const storedUser = JSON.parse(
                localStorage.getItem('user') || '{}'
            );

            storedUser.name = profileData.name;
            storedUser.email = profileData.email;
            storedUser.phone = profileData.phone;

            localStorage.setItem(
                'user',
                JSON.stringify(storedUser)
            );

        } catch (error) {

            console.error('Profile update error:', error);
            showMessage(error.message);

        } finally {

            saveButton.disabled = false;
            saveButton.textContent = 'Save Changes';

        }
    });


    // ====================================
    // INITIAL PAGE LOAD
    // ====================================

    async function initializePage() {

        const profileLoaded = await loadProfile();

        if (profileLoaded) {
            await loadStatistics();
        }

    }

    initializePage();

});