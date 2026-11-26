import { useReducer, useCallback } from 'react';

const INITIAL_GEO_STATE = {
  status: 'idle', // 'idle' | 'loading' | 'success' | 'error'
  coords: null,
  accuracyMeters: null,
  address: '',
  error: null
};

function geoReducer(state, action) {
  switch (action.type) {
    case 'REQUEST_START':
      return { ...state, status: 'loading', error: null };
    case 'COORDS_ACQUIRED':
      return {
        ...state,
        coords: action.coords,
        accuracyMeters: action.accuracyMeters
      };
    case 'RESOLVE_SUCCESS':
      return {
        ...state,
        status: 'success',
        address: action.address,
        error: null
      };
    case 'REQUEST_ERROR':
      return { ...state, status: 'error', error: action.error };
    case 'SET_COORDS':
      return { ...state, coords: action.coords };
    case 'SET_ADDRESS':
      return { ...state, address: action.address };
    default:
      return state;
  }
}

/**
 * Custom React Hook for browser Location Access (GPS) + Reverse Geocoding
 */
export function useGeolocation() {
  const [state, dispatch] = useReducer(geoReducer, INITIAL_GEO_STATE);

  const setCoords = useCallback((coords) => dispatch({ type: 'SET_COORDS', coords }), []);
  const setAddress = useCallback((address) => dispatch({ type: 'SET_ADDRESS', address }), []);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      dispatch({ type: 'REQUEST_ERROR', error: 'Geolocation is not supported by your browser.' });
      return;
    }

    dispatch({ type: 'REQUEST_START' });

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = Math.round(position.coords.accuracy);

        dispatch({ type: 'COORDS_ACQUIRED', coords: [lat, lng], accuracyMeters: accuracy });

        // Reverse geocoding via OpenStreetMap Nominatim
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`,
            { headers: { 'Accept-Language': 'en' } }
          );
          if (res.ok) {
            const data = await res.json();
            const addr = data.address || {};
            const road = addr.road || addr.pedestrian || addr.suburb || '';
            const neighbourhood = addr.neighbourhood || addr.residential || '';
            const city = addr.city || addr.town || addr.state_district || 'Mumbai';
            const postcode = addr.postcode ? ` - ${addr.postcode}` : '';

            const formatted = [road, neighbourhood, city].filter(Boolean).join(', ') + postcode;
            dispatch({
              type: 'RESOLVE_SUCCESS',
              address: formatted || data.display_name || `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`
            });
          } else {
            dispatch({ type: 'RESOLVE_SUCCESS', address: `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E` });
          }
        } catch (e) {
          dispatch({ type: 'RESOLVE_SUCCESS', address: `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E` });
        }
      },
      (err) => {
        let message = 'Unable to acquire GPS location.';
        if (err.code === err.PERMISSION_DENIED) {
          message = 'Location access was denied. Please allow GPS permission in your browser URL bar.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          message = 'GPS position is currently unavailable.';
        } else if (err.code === err.TIMEOUT) {
          message = 'Location request timed out. Please try again.';
        }
        dispatch({ type: 'REQUEST_ERROR', error: message });
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0
      }
    );
  }, []);

  return {
    status: state.status,
    coords: state.coords,
    setCoords,
    accuracyMeters: state.accuracyMeters,
    address: state.address,
    setAddress,
    loading: state.status === 'loading',
    error: state.error,
    requestLocation
  };
}
