const API_BASE = '/api';

// ==================== COMMON USER HELPER ====================

function getLoggedInUser() {
    try {
        return JSON.parse(localStorage.getItem('user'));
    } catch {
        return null;
    }
}

function getAuthHeaders(extraHeaders = {}) {
    const token = localStorage.getItem('token');

    return {
        ...extraHeaders,
        ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
}

// ==================== COMMON LOGOUT HANDLER ====================

['logoutBtn', 'logoutLink'].forEach((id) => {
    const logoutElement = document.getElementById(id);

    if (logoutElement) {
        logoutElement.addEventListener('click', (event) => {
            event.preventDefault();
            localStorage.removeItem('user');
            localStorage.removeItem('token');
            window.location.href = 'login.html';
        });
    }
});

// ==================== DONOR PROFILE ====================

const donorProfileForm = document.getElementById('donorProfileForm');

if (donorProfileForm) {
    const user = getLoggedInUser();
    const token = localStorage.getItem('token');

    if (!user || !token) {
        alert('Please login again to continue.');
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        window.location.href = 'login.html';
    } else {
        loadDonorProfile(user.user_id);
    }

    async function loadDonorProfile(userId) {
        try {
            const response = await fetch(
                `${API_BASE}/donor/profile/${encodeURIComponent(userId)}`,
                {
                    headers: getAuthHeaders()
                }
            );

            const data = await response.json();

            if (response.status === 404) {
                console.log('No saved donor profile found yet.');
                return;
            }

            if (!response.ok) {
                throw new Error(data.message || 'Failed to load donor profile.');
            }

            const profile = data.profile;
            if (!profile) return;

            [
                'blood_group',
                'age',
                'gender',
                'state',
                'city',
                'area',
                'availability',
                'emergency_requests_enabled',
                'last_donation_date',
                'contact_preference'
            ].forEach((field) => {
                const element = document.getElementById(field);

                if (
                    element &&
                    profile[field] !== null &&
                    profile[field] !== undefined
                ) {
                    element.value = String(profile[field]);
                }
            });

            window.dispatchEvent(
                new CustomEvent('donor-profile-loaded', {
                    detail: {
                        latitude: profile.latitude,
                        longitude: profile.longitude
                    }
                })
            );

        } catch (error) {
            console.error('Donor profile loading error:', error);
            alert('Could not load your saved donor profile. Please check the server.');
        }
    }

    donorProfileForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const currentUser = getLoggedInUser();
        const token = localStorage.getItem('token');

        if (!currentUser || !token) {
            alert('Please login again to continue.');
            localStorage.removeItem('user');
            localStorage.removeItem('token');
            window.location.href = 'login.html';
            return;
        }

        const latitudeValue =
            document.getElementById('latitude')?.value?.trim() || '';

        const longitudeValue =
            document.getElementById('longitude')?.value?.trim() || '';

        if ((latitudeValue === '') !== (longitudeValue === '')) {
            alert('Please select the donor location again.');
            return;
        }

        const latitude = latitudeValue === '' ? null : Number(latitudeValue);
        const longitude = longitudeValue === '' ? null : Number(longitudeValue);

        if (
            latitude !== null &&
            (
                !Number.isFinite(latitude) ||
                latitude < -90 ||
                latitude > 90 ||
                !Number.isFinite(longitude) ||
                longitude < -180 ||
                longitude > 180
            )
        ) {
            alert('Invalid donor location coordinates.');
            return;
        }

        const formData = {
            blood_group: document.getElementById('blood_group').value,
            age: document.getElementById('age').value,
            gender: document.getElementById('gender').value,
            state: document.getElementById('state').value.trim(),
            city: document.getElementById('city').value.trim(),
            area: document.getElementById('area').value.trim(),
            latitude,
            longitude,
            availability: document.getElementById('availability').value,
            emergency_requests_enabled:
                document.getElementById('emergency_requests_enabled').value,
            last_donation_date:
                document.getElementById('last_donation_date').value,
            contact_preference:
                document.getElementById('contact_preference').value
        };

        try {
            const response = await fetch(`${API_BASE}/donor/profile`, {
                method: 'POST',
                headers: getAuthHeaders({
                    'Content-Type': 'application/json'
                }),
                body: JSON.stringify(formData)
            });

            const data = await response.json();

            if (!response.ok) {
                alert(data.message || 'Failed to save donor profile.');
                return;
            }

            alert(data.message || 'Donor profile saved successfully.');
            await loadDonorProfile(currentUser.user_id);

        } catch (error) {
            console.error('Donor profile save error:', error);
            alert('Unable to connect to the server.');
        }
    });
}

// ==================== FIND DONORS, PRIORITY + MAP ====================

const findDonorsForm = document.getElementById('findDonorsForm');

if (findDonorsForm) {
    findDonorsForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const searchMessage =
            document.getElementById('searchMessage') ||
            document.getElementById('searchStatus');

        const donorResults =
            document.getElementById('donorResults') ||
            document.getElementById('searchResults');

        const resultCount = document.getElementById('resultCount');
        const searchButton = document.getElementById('searchDonorsButton');

        if (!searchMessage || !donorResults) {
            console.error(
                'Search elements are missing. Expected searchMessage and donorResults.'
            );

            alert(
                'Search page elements are missing. Save the updated find-donors.html and refresh the page.'
            );
            return;
        }

        const bloodGroup =
            document.getElementById('blood_group')?.value || '';

        const state =
            document.getElementById('state')?.value?.trim() || '';

        const city =
            document.getElementById('city')?.value?.trim() || '';

        const availability =
            document.getElementById('availability')?.value || '';

        const radius =
            document.getElementById('radius')?.value || 'all';

        if (!bloodGroup) {
            searchMessage.textContent = 'Please select a blood group.';
            return;
        }

        const searchLocation = window.bloodConnectSearchLocation;

        const latitude = Number(searchLocation?.latitude);
        const longitude = Number(searchLocation?.longitude);

        const hasValidLocation = Boolean(
            searchLocation &&
            searchLocation.latitude !== null &&
            searchLocation.latitude !== undefined &&
            searchLocation.latitude !== '' &&
            searchLocation.longitude !== null &&
            searchLocation.longitude !== '' &&
            Number.isFinite(latitude) &&
            latitude >= -90 &&
            latitude <= 90 &&
            Number.isFinite(longitude) &&
            longitude >= -180 &&
            longitude <= 180
        );

        if (
            radius !== 'all' &&
            !['10', '25', '50', '100'].includes(String(radius))
        ) {
            searchMessage.textContent = 'Please select a valid distance.';
            return;
        }

        if (radius !== 'all' && !hasValidLocation) {
            searchMessage.textContent =
                'Please click "Use My Current Location" before searching within a distance.';

            donorResults.innerHTML = '';

            if (resultCount) {
                resultCount.textContent = 'Location required.';
            }

            if (typeof window.displayBloodConnectDonorsOnMap === 'function') {
                window.displayBloodConnectDonorsOnMap([]);
            }

            return;
        }

        searchMessage.textContent = 'Searching for donors...';
        donorResults.innerHTML = '';

        if (resultCount) {
            resultCount.textContent = 'Searching...';
        }

        if (searchButton) {
            searchButton.disabled = true;
        }

        window.bloodConnectLastSearchDonors = [];

        if (typeof window.displayBloodConnectDonorsOnMap === 'function') {
            window.displayBloodConnectDonorsOnMap([]);
        }

        const params = new URLSearchParams({
            blood_group: bloodGroup,
            state,
            city,
            availability,
            radius: String(radius)
        });

        if (hasValidLocation) {
            params.set('latitude', String(latitude));
            params.set('longitude', String(longitude));
        }

        try {
            const response = await fetch(
                `${API_BASE}/donor/search?${params.toString()}`,
                {
                    headers: getAuthHeaders()
                }
            );

            const data = await response.json();

            if (!response.ok) {
                searchMessage.textContent =
                    data.message || 'Unable to search donors.';

                if (resultCount) {
                    resultCount.textContent = 'Search failed.';
                }

                return;
            }

            const donors = Array.isArray(data.donors) ? data.donors : [];

            window.bloodConnectLastSearchDonors = donors;

            if (typeof window.displayBloodConnectDonorsOnMap === 'function') {
                window.displayBloodConnectDonorsOnMap(donors);
            }

            if (donors.length === 0) {
                searchMessage.textContent = radius === 'all'
                    ? 'No matching donors found. Try different search filters.'
                    : `No matching donors found within ${radius} km. Try a larger distance or different filters.`;

                if (resultCount) {
                    resultCount.textContent = '0 matching donors found.';
                }

                donorResults.innerHTML =
                    '<div class="empty-message">No matching donors found.</div>';

                return;
            }

            searchMessage.textContent = radius === 'all'
                ? `${donors.length} matching donor(s) found.`
                : `${donors.length} matching donor(s) found within ${radius} km.`;

            if (resultCount) {
                resultCount.textContent =
                    `${donors.length} matching donor(s) found.`;
            }

            donors.forEach((donor) => {
                const card = document.createElement('div');
                card.className = 'dashboard-card donor-card';

                let priority;
                let priorityColor;

                if (donor.availability === 'Available') {
                    if (Number(donor.emergency_requests_enabled) === 1) {
                        priority = 'Priority 1 — Available & Emergency Opt-In';
                        priorityColor = '#15803d';
                    } else {
                        priority = 'Priority 2 — Available';
                        priorityColor = '#2563eb';
                    }
                } else if (
                    donor.availability === 'Temporarily Unavailable'
                ) {
                    priority = 'Priority 3 — Temporarily Unavailable';
                    priorityColor = '#b45309';
                } else {
                    priority = 'Priority 4 — Other Availability';
                    priorityColor = '#6b7280';
                }

                const priorityBadge = document.createElement('p');
                priorityBadge.className = 'priority-label';
                priorityBadge.textContent = priority;
                priorityBadge.style.color = priorityColor;
                priorityBadge.style.fontWeight = 'bold';

                const heading = document.createElement('h3');
                heading.textContent =
                    `${donor.blood_group || 'Unknown'} Donor`;

                const location = document.createElement('p');
                location.textContent =
                    `Location: ${donor.area || 'Not specified'}, ` +
                    `${donor.city || 'Not specified'}, ` +
                    `${donor.state || 'Not specified'}`;

                const availabilityText = document.createElement('p');
                availabilityText.textContent =
                    `Availability: ${donor.availability || 'Not specified'}`;

                const emergencyText = document.createElement('p');
                emergencyText.textContent =
                    Number(donor.emergency_requests_enabled) === 1
                        ? 'Accepts emergency requests'
                        : 'Has not opted in to emergency requests';

                const distanceText = document.createElement('p');

                if (
                    donor.distance_km !== null &&
                    donor.distance_km !== undefined &&
                    donor.distance_km !== '' &&
                    Number.isFinite(Number(donor.distance_km))
                ) {
                    distanceText.textContent =
                        `Distance: ${Number(donor.distance_km).toFixed(2)} km`;
                } else {
                    distanceText.textContent = 'Distance: Not available';
                }

                const viewMapButton = document.createElement('button');
                viewMapButton.type = 'button';
                viewMapButton.className = 'view-map-btn map-btn';
                viewMapButton.textContent = 'View on Map';

                viewMapButton.addEventListener('click', () => {
                    if (typeof window.focusBloodConnectDonor === 'function') {
                        window.focusBloodConnectDonor(donor);
                    } else {
                        document.getElementById('donorMap')?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center'
                        });
                    }
                });

                card.append(
                    priorityBadge,
                    heading,
                    location,
                    availabilityText,
                    emergencyText,
                    distanceText,
                    viewMapButton
                );

                donorResults.appendChild(card);
            });

        } catch (error) {
            console.error('Donor search error:', error);

            searchMessage.textContent =
                'Unable to connect to the server. Check that it is running.';

            if (resultCount) {
                resultCount.textContent = 'Search failed.';
            }

            donorResults.innerHTML =
                '<div class="empty-message">Unable to load donors. Please try again.</div>';

        } finally {
            if (searchButton) {
                searchButton.disabled = false;
            }
        }
    });
}

// ==================== CREATE BLOOD REQUEST ====================

const createRequestForm = document.getElementById('createRequestForm');

if (createRequestForm) {
    createRequestForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const user = getLoggedInUser();
        const token = localStorage.getItem('token');

        if (!user || !token) {
            alert('Your login session is missing or expired. Please log in again.');
            localStorage.removeItem('user');
            localStorage.removeItem('token');
            window.location.href = 'login.html';
            return;
        }

        if (user.role !== 'requester') {
            alert('Please log in with a requester account to create a request.');
            return;
        }

        const requestMessage = document.getElementById('requestMessage');

        if (!requestMessage) {
            alert('The request status element is missing from this page.');
            return;
        }

        const latitudeValue =
            document.getElementById('hospital_latitude')?.value?.trim() ?? '';

        const longitudeValue =
            document.getElementById('hospital_longitude')?.value?.trim() ?? '';

        if ((latitudeValue === '') !== (longitudeValue === '')) {
            requestMessage.textContent =
                'Please select the hospital location again.';
            return;
        }

        const hospitalLatitude =
            latitudeValue === '' ? null : Number(latitudeValue);

        const hospitalLongitude =
            longitudeValue === '' ? null : Number(longitudeValue);

        if (
            hospitalLatitude !== null &&
            (
                !Number.isFinite(hospitalLatitude) ||
                hospitalLatitude < -90 ||
                hospitalLatitude > 90 ||
                !Number.isFinite(hospitalLongitude) ||
                hospitalLongitude < -180 ||
                hospitalLongitude > 180
            )
        ) {
            requestMessage.textContent =
                'The selected hospital coordinates are invalid.';
            return;
        }

        const formData = {
            required_blood_group:
                document.getElementById('required_blood_group').value,
            units_required: Number(
                document.getElementById('units_required').value
            ),
            hospital_name:
                document.getElementById('hospital_name').value.trim(),
            hospital_address:
                document.getElementById('hospital_address').value.trim(),
            hospital_latitude: hospitalLatitude,
            hospital_longitude: hospitalLongitude,
            required_date:
                document.getElementById('required_date').value,
            emergency_level:
                document.getElementById('emergency_level').value
        };

        try {
            const response = await fetch(`${API_BASE}/requests`, {
                method: 'POST',
                headers: getAuthHeaders({
                    'Content-Type': 'application/json'
                }),
                body: JSON.stringify(formData)
            });

            const data = await response.json();

            if (!response.ok) {
                requestMessage.textContent =
                    data.message || 'Failed to submit the blood request.';
                return;
            }

            requestMessage.textContent =
                `${data.message || 'Blood request submitted successfully.'} ` +
                `Request ID: ${data.request_id}`;

            createRequestForm.reset();
            document.getElementById('resetHospitalLocation')?.click();

        } catch (error) {
            console.error('Blood request error:', error);

            requestMessage.textContent =
                'Unable to connect to the server. Check that it is running.';
        }
    });
}

// ==================== REQUEST HISTORY ====================

const requestList = document.getElementById('requestList');

if (requestList) {
    const user = getLoggedInUser();
    const token = localStorage.getItem('token');
    const requestMessage = document.getElementById('requestMessage');

    if (!user || !token || user.role !== 'requester') {
        requestList.textContent =
            'Please log in with a requester account to view your requests.';
    } else {
        async function loadRequests() {
            if (requestMessage) {
                requestMessage.textContent = 'Loading your blood requests...';
            }

            try {
                const response = await fetch(
                    `${API_BASE}/requests/my-requests`,
                    {
                        headers: getAuthHeaders()
                    }
                );

                const data = await response.json();

                if (response.status === 401) {
                    localStorage.removeItem('user');
                    localStorage.removeItem('token');
                    window.location.href = 'login.html';
                    return;
                }

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to load requests.');
                }

                const requests = data.requests || [];
                requestList.innerHTML = '';

                if (requests.length === 0) {
                    if (requestMessage) {
                        requestMessage.textContent =
                            'No blood requests found. Create a request to get started.';
                    }
                    return;
                }

                if (requestMessage) {
                    requestMessage.textContent =
                        `${requests.length} blood request(s) found.`;
                }

                requests.forEach((request) => {
                    const card = document.createElement('article');
                    card.className = 'dashboard-card';

                    const heading = document.createElement('h3');
                    heading.textContent =
                        `Request #${request.request_id} — ${request.required_blood_group}`;

                    card.appendChild(heading);

                    const fields = [
                        ['Blood Group', request.required_blood_group],
                        ['Units Required', request.units_required],
                        ['Hospital', request.hospital_name],
                        ['Address', request.hospital_address],
                        [
                            'Required Date',
                            request.required_date
                                ? new Date(request.required_date).toLocaleDateString('en-IN')
                                : 'Not specified'
                        ],
                        ['Emergency Level', request.emergency_level],
                        ['Request Status', request.request_status]
                    ];

                    fields.forEach(([label, value]) => {
                        const paragraph = document.createElement('p');
                        const strong = document.createElement('strong');

                        strong.textContent = `${label}: `;

                        paragraph.appendChild(strong);
                        paragraph.appendChild(
                            document.createTextNode(String(value ?? ''))
                        );

                        card.appendChild(paragraph);
                    });

                    const responseHeading = document.createElement('h4');
                    responseHeading.textContent = 'Donor Responses';

                    card.appendChild(responseHeading);

                    const responseSummary = document.createElement('div');
                    responseSummary.className = 'donor-response-summary';

                    const counts = [
                        {
                            label: 'Total Assigned',
                            value: request.total_assigned ?? 0,
                            className: 'response-total'
                        },
                        {
                            label: 'Accepted',
                            value: request.accepted_count ?? 0,
                            className: 'response-accepted'
                        },
                        {
                            label: 'Declined',
                            value: request.declined_count ?? 0,
                            className: 'response-declined'
                        },
                        {
                            label: 'Pending',
                            value: request.pending_count ?? 0,
                            className: 'response-pending'
                        }
                    ];

                    counts.forEach((item) => {
                        const countCard = document.createElement('div');

                        countCard.className =
                            `response-count ${item.className}`;

                        const label = document.createElement('span');
                        label.textContent = item.label;

                        const value = document.createElement('strong');
                        value.textContent = String(item.value);

                        countCard.append(label, value);
                        responseSummary.appendChild(countCard);
                    });

                    card.appendChild(responseSummary);
                    requestList.appendChild(card);
                });

            } catch (error) {
                console.error('Request history error:', error);

                if (requestMessage) {
                    requestMessage.textContent =
                        'Could not load requests. Please check the backend server.';
                }
            }
        }

        loadRequests();
    }
}

// ==================== NOTIFICATIONS ====================

const notificationList = document.getElementById('notificationList');

if (notificationList) {
    const user = getLoggedInUser();

    const notificationMessage =
        document.getElementById('notificationMessage');

    const seenNotificationIds = new Set();

    let firstNotificationLoad = true;
    let notificationRefresh = null;
    let notificationLoadInProgress = false;

    async function loadNotifications() {
        if (notificationLoadInProgress) return;

        notificationLoadInProgress = true;

        if (!user) {
            if (notificationMessage) {
                notificationMessage.textContent =
                    'Please log in to view notifications.';
            }

            notificationLoadInProgress = false;
            return;
        }

        try {
            const token = localStorage.getItem('token');

            if (!token) {
                throw new Error('Your login session has expired. Please log in again.');
            }

            const response = await fetch(
                `${API_BASE}/notifications`,
                {
                    method: 'GET',
                    headers: getAuthHeaders()
                }
            );

            if (response.status === 401) {
                localStorage.removeItem('user');
                localStorage.removeItem('token');
                window.location.href = 'login.html';
                return;
            }

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load notifications.');
            }

            const notifications = data.notifications || [];

            for (const notification of [...notifications].reverse()) {
                const id = String(notification.notification_id);

                if (!seenNotificationIds.has(id)) {
                    seenNotificationIds.add(id);

                    if (
                        !firstNotificationLoad &&
                        'Notification' in window &&
                        Notification.permission === 'granted'
                    ) {
                        try {
                            new Notification('Blood Connect — New Alert', {
                                body: notification.notification_type,
                                tag: `blood-connect-${id}`
                            });

                        } catch (error) {
                            console.error(
                                'Could not show desktop notification:',
                                error
                            );
                        }
                    }
                }
            }

            firstNotificationLoad = false;
            notificationList.innerHTML = '';

            if (notifications.length === 0) {
                if (notificationMessage) {
                    notificationMessage.textContent =
                        'You have no notifications yet.';
                }
                return;
            }

            const unreadCount = notifications.filter(
                notification => Number(notification.is_read) !== 1
            ).length;

            if (notificationMessage) {
                notificationMessage.textContent =
                    `${notifications.length} notification(s). ` +
                    `${unreadCount} unread.`;
            }

            notifications.forEach((notification) => {
                const card = document.createElement('article');
                card.className = 'dashboard-card';

                const heading = document.createElement('h3');
                heading.textContent = notification.notification_type;

                const status = document.createElement('p');

                status.textContent =
                    `Status: ${
                        Number(notification.is_read) === 1 ? 'Read' : 'Unread'
                    }`;

                const date = document.createElement('p');
                const parsedDate = new Date(notification.created_at);

                date.textContent =
                    `Date: ${
                        Number.isNaN(parsedDate.getTime())
                            ? notification.created_at
                            : parsedDate.toLocaleString('en-IN')
                    }`;

                card.append(heading, status, date);

                // Mark as Read button for unread notifications.
                if (Number(notification.is_read) !== 1) {
                    const markReadButton = document.createElement('button');

                    markReadButton.type = 'button';
                    markReadButton.className =
                        'btn mark-notification-read-btn';
                    markReadButton.textContent = 'Mark as Read';

                    markReadButton.addEventListener('click', async () => {
                        markReadButton.disabled = true;
                        markReadButton.textContent = 'Updating...';

                        try {
                            const token = localStorage.getItem('token');

                            if (!token) {
                                throw new Error(
                                    'Your login session has expired. Please log in again.'
                                );
                            }

                            const readResponse = await fetch(
                                `${API_BASE}/notifications/${encodeURIComponent(notification.notification_id)}/read`,
                                {
                                    method: 'PUT',
                                    headers: getAuthHeaders()
                                }
                            );

                            const readData = await readResponse.json();

                            if (readResponse.status === 401) {
                                localStorage.removeItem('user');
                                localStorage.removeItem('token');
                                window.location.href = 'login.html';
                                return;
                            }

                            if (!readResponse.ok) {
                                throw new Error(
                                    readData.message ||
                                    'Unable to mark notification as read.'
                                );
                            }

                            await loadNotifications();

                        } catch (error) {
                            console.error(
                                'Mark notification as read error:',
                                error
                            );

                            alert(
                                error.message ||
                                'Could not update this notification. Please try again.'
                            );

                            markReadButton.disabled = false;
                            markReadButton.textContent = 'Mark as Read';
                        }
                    });

                    card.appendChild(markReadButton);
                }

                notificationList.appendChild(card);
            });

        } catch (error) {
            console.error('Notification loading error:', error);

            if (notificationMessage) {
                notificationMessage.textContent = error.message ||
                    'Could not load notifications. Please try again.';
            }

        } finally {
            notificationLoadInProgress = false;
        }
    }

    loadNotifications();

    notificationRefresh = setInterval(loadNotifications, 10000);

    window.addEventListener('pagehide', () => {
        if (notificationRefresh !== null) {
            clearInterval(notificationRefresh);
        }
    }, { once: true });
}

// ==================== ENABLE BROWSER NOTIFICATIONS ====================

async function enableBloodConnectNotifications() {
    if (!('Notification' in window)) {
        alert('Your browser does not support notifications.');
        return;
    }

    const permission = await Notification.requestPermission();

    if (permission !== 'granted') {
        alert(
            'Notification permission was not granted. Check your browser site settings.'
        );
    }
}

const enableNotificationsBtn =
    document.getElementById('enableNotificationsBtn');

if (enableNotificationsBtn) {
    enableNotificationsBtn.addEventListener('click', async () => {
        const message = document.getElementById(
            'notificationPermissionMessage'
        );

        try {
            await enableBloodConnectNotifications();

            if (message && 'Notification' in window) {
                if (Notification.permission === 'granted') {
                    message.textContent =
                        'Browser notifications enabled. Keep this page open to receive new alerts.';

                } else if (Notification.permission === 'denied') {
                    message.textContent =
                        'Notifications are blocked. Allow them in your browser site settings.';

                } else {
                    message.textContent =
                        'Notification permission was not granted.';
                }
            }

        } catch (error) {
            console.error('Notification permission error:', error);

            if (message) {
                message.textContent =
                    'Could not enable browser notifications.';
            }
        }
    });
}

// ==================== DONOR REQUESTS: ACCEPT / DECLINE ====================

const donorRequestsList =
    document.getElementById('donorRequestsList');

if (donorRequestsList) {
    const user = getLoggedInUser();
    const message = document.getElementById('donorRequestsMessage');

    async function loadDonorRequests() {
        if (!user || user.role !== 'donor') {
            if (message) {
                message.textContent =
                    'Please log in with a donor account to view assigned requests.';
            }
            return;
        }

        try {
            const response = await fetch(
                `${API_BASE}/donor-requests`,
                {
                    headers: getAuthHeaders()
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load donor requests.');
            }

            const requests = data.requests || [];
            donorRequestsList.innerHTML = '';

            if (requests.length === 0) {
                if (message) {
                    message.textContent =
                        'No assigned blood requests yet. New matching requests will appear here.';
                }
                return;
            }

            if (message) {
                message.textContent =
                    `${requests.length} assigned blood request(s).`;
            }

            requests.forEach((request) => {
                const card = document.createElement('article');
                card.className = 'dashboard-card';

                const heading = document.createElement('h3');

                heading.textContent =
                    `Request #${request.request_id} — ${request.required_blood_group}`;

                card.appendChild(heading);

                const fields = [
                    ['Hospital', request.hospital_name],
                    ['Address', request.hospital_address],
                    ['Units Required', request.units_required],
                    ['Emergency Level', request.emergency_level],
                    ['Request Status', request.blood_request_status],
                    ['Your Response', request.donor_response]
                ];

                fields.forEach(([label, value]) => {
                    const paragraph = document.createElement('p');
                    const strong = document.createElement('strong');

                    strong.textContent = `${label}: `;

                    paragraph.appendChild(strong);
                    paragraph.appendChild(
                        document.createTextNode(String(value ?? ''))
                    );

                    card.appendChild(paragraph);
                });

                const responseStatus =
                    String(request.donor_response || '').toLowerCase();

                if (
                    responseStatus === 'pending' &&
                    ['Open', 'In Progress'].includes(request.blood_request_status)
                ) {
                    const buttonContainer = document.createElement('div');
                    buttonContainer.className = 'donor-response-buttons';

                    const acceptButton = document.createElement('button');
                    acceptButton.type = 'button';
                    acceptButton.className = 'btn donor-accept-btn';
                    acceptButton.textContent = 'Accept';

                    const declineButton = document.createElement('button');
                    declineButton.type = 'button';
                    declineButton.className = 'btn donor-decline-btn';
                    declineButton.textContent = 'Decline';

                    acceptButton.addEventListener('click', () => {
                        respondToDonorRequest(request.request_id, 'Accepted');
                    });

                    declineButton.addEventListener('click', () => {
                        respondToDonorRequest(request.request_id, 'Declined');
                    });

                    buttonContainer.append(acceptButton, declineButton);
                    card.appendChild(buttonContainer);
                }

                donorRequestsList.appendChild(card);
            });

        } catch (error) {
            console.error('Donor requests error:', error);

            if (message) {
                message.textContent =
                    'Could not load assigned requests. Check the backend server.';
            }
        }
    }

    async function respondToDonorRequest(requestId, responseValue) {
        const confirmed = window.confirm(
            `Are you sure you want to ${responseValue.toLowerCase()} blood request #${requestId}?`
        );

        if (!confirmed) return;

        try {
            const response = await fetch(
                `${API_BASE}/donor-requests/${encodeURIComponent(requestId)}/respond`,
                {
                    method: 'POST',
                    headers: getAuthHeaders({
                        'Content-Type': 'application/json'
                    }),
                    body: JSON.stringify({
                        response: responseValue
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                alert(data.message || 'Unable to record your response.');
                return;
            }

            alert(data.message || 'Your response has been saved.');
            await loadDonorRequests();

        } catch (error) {
            console.error('Donor response error:', error);
            alert('Unable to connect to the server.');
        }
    }

    loadDonorRequests();
}