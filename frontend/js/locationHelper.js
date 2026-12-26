/**
 * Shared GPS + Free Reverse Geocoding Helper (OpenStreetMap Nominatim)
 * Captures latitude/longitude and auto-fills Address, Area, City, and State.
 */
async function captureFullLocation({
  statusEl,
  latInput,
  lonInput,
  addressInput = null,
  areaInput = null,
  cityInput = null,
  stateInput = null,
  label = 'Location'
}) {
  if (!navigator.geolocation) {
    if (statusEl) statusEl.textContent = 'Geolocation is not supported by this browser.';
    return null;
  }

  if (statusEl) statusEl.textContent = `Capturing ${label} GPS & resolving full address...`;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));

        if (latInput) latInput.value = lat;
        if (lonInput) lonInput.value = lon;

        try {
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&addressdetails=1`;
          const res = await fetch(url, {
            headers: {
              'Accept-Language': 'en'
            }
          });

          if (!res.ok) throw new Error('Reverse geocoding service unavailable');

          const data = await res.json();
          const addr = data.address || {};

          const area =
            addr.suburb ||
            addr.neighbourhood ||
            addr.residential ||
            addr.city_district ||
            addr.quarter ||
            addr.village ||
            '';

          const city =
            addr.city ||
            addr.town ||
            addr.municipality ||
            addr.county ||
            addr.state_district ||
            '';

          const state = addr.state || '';

          const fullAddress =
            data.display_name ||
            [addr.road, area, city, state, addr.postcode].filter(Boolean).join(', ');

          if (addressInput && fullAddress) addressInput.value = fullAddress;
          if (areaInput && area) areaInput.value = area;
          if (cityInput && city) cityInput.value = city;
          if (stateInput && state) stateInput.value = state;

          if (statusEl) {
            statusEl.textContent = `✅ ${label} captured: ${[area, city, state].filter(Boolean).join(', ') || `${lat}, ${lon}`}`;
          }

          resolve({ lat, lon, fullAddress, area, city, state });
        } catch (geoErr) {
          console.warn('Reverse geocoding fallback:', geoErr);
          if (statusEl) {
            statusEl.textContent = `✅ GPS captured (${lat}, ${lon}). Please verify or type the street address.`;
          }
          resolve({ lat, lon, fullAddress: '', area: '', city: '', state: '' });
        }
      },
      () => {
        if (statusEl) {
          statusEl.textContent = 'Unable to get GPS location. Please allow browser location permission or enter manually.';
        }
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
  });
}