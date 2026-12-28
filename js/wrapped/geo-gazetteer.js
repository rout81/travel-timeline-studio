/**
 * Travel Wrapped — Offline Gazetteer & Geospatial Utilities
 * 100% Client-Side • Zero External Geocoding • UMD (Browser / Worker / Node)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TravelWrappedGeo = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const EARTH_RADIUS_KM = 6371;
  const EARTH_CIRCUMFERENCE_KM = 40075;

  // Curated offline gazetteer: [city, region, country, lat, lng, radiusKm]
  // Only matches within strict metro radius so unknown coordinates stay reliably "unmatched".
  const RAW_CITIES = [
    // India — Tier 1 & Major Hubs
    ['Delhi', 'Delhi NCR', 'India', 28.6139, 77.2090, 50],
    ['Gurugram', 'Delhi NCR', 'India', 28.4595, 77.0266, 22],
    ['Noida', 'Delhi NCR', 'India', 28.5355, 77.3910, 20],
    ['Mumbai', 'Maharashtra', 'India', 19.0760, 72.8777, 45],
    ['Navi Mumbai', 'Maharashtra', 'India', 19.0330, 73.0297, 20],
    ['Pune', 'Maharashtra', 'India', 18.5204, 73.8567, 35],
    ['Bengaluru', 'Karnataka', 'India', 12.9716, 77.5946, 45],
    ['Mysuru', 'Karnataka', 'India', 12.2958, 76.6394, 25],
    ['Mangaluru', 'Karnataka', 'India', 12.9141, 74.8560, 25],
    ['Coorg', 'Karnataka', 'India', 12.4244, 75.7382, 35],
    ['Hampi', 'Karnataka', 'India', 15.3350, 76.4600, 25],
    ['Hyderabad', 'Telangana', 'India', 17.3850, 78.4867, 45],
    ['Chennai', 'Tamil Nadu', 'India', 13.0827, 80.2707, 40],
    ['Coimbatore', 'Tamil Nadu', 'India', 11.0168, 76.9558, 30],
    ['Madurai', 'Tamil Nadu', 'India', 9.9252, 78.1198, 25],
    ['Ooty', 'Tamil Nadu', 'India', 11.4102, 76.6950, 25],
    ['Puducherry', 'Puducherry', 'India', 11.9416, 79.8083, 25],
    ['Kolkata', 'West Bengal', 'India', 22.5726, 88.3639, 45],
    ['Darjeeling', 'West Bengal', 'India', 27.0410, 88.2663, 25],
    ['Siliguri', 'West Bengal', 'India', 26.7271, 88.3953, 25],
    ['Ahmedabad', 'Gujarat', 'India', 23.0225, 72.5714, 38],
    ['Surat', 'Gujarat', 'India', 21.1702, 72.8311, 30],
    ['Vadodara', 'Gujarat', 'India', 22.3072, 73.1812, 25],
    ['Jaipur', 'Rajasthan', 'India', 26.9124, 75.7873, 35],
    ['Udaipur', 'Rajasthan', 'India', 24.5854, 73.7125, 30],
    ['Jodhpur', 'Rajasthan', 'India', 26.2389, 73.0243, 30],
    ['Jaisalmer', 'Rajasthan', 'India', 26.9157, 70.9083, 30],
    ['Bhubaneswar', 'Odisha', 'India', 20.2961, 85.8245, 32],
    ['Cuttack', 'Odisha', 'India', 20.4625, 85.8830, 20],
    ['Puri', 'Odisha', 'India', 19.8135, 85.8312, 25],
    ['Rourkela', 'Odisha', 'India', 22.2604, 84.8536, 25],
    ['Goa', 'Goa', 'India', 15.4909, 73.8278, 48],
    ['Kochi', 'Kerala', 'India', 9.9312, 76.2673, 35],
    ['Thiruvananthapuram', 'Kerala', 'India', 8.5241, 76.9366, 30],
    ['Kozhikode', 'Kerala', 'India', 11.2588, 75.7804, 28],
    ['Munnar', 'Kerala', 'India', 10.0889, 77.0595, 25],
    ['Visakhapatnam', 'Andhra Pradesh', 'India', 17.6868, 83.2185, 35],
    ['Vijayawada', 'Andhra Pradesh', 'India', 16.5062, 80.6480, 28],
    ['Tirupati', 'Andhra Pradesh', 'India', 13.6288, 79.4192, 25],
    ['Lucknow', 'Uttar Pradesh', 'India', 26.8467, 80.9462, 35],
    ['Varanasi', 'Uttar Pradesh', 'India', 25.3176, 82.9739, 30],
    ['Agra', 'Uttar Pradesh', 'India', 27.1767, 78.0081, 28],
    ['Kanpur', 'Uttar Pradesh', 'India', 26.4499, 80.3319, 30],
    ['Prayagraj', 'Uttar Pradesh', 'India', 25.4358, 81.8463, 28],
    ['Indore', 'Madhya Pradesh', 'India', 22.7196, 75.8577, 32],
    ['Bhopal', 'Madhya Pradesh', 'India', 23.2599, 77.4126, 30],
    ['Nagpur', 'Maharashtra', 'India', 21.1458, 79.0882, 32],
    ['Nashik', 'Maharashtra', 'India', 19.9975, 73.7898, 28],
    ['Lonavala', 'Maharashtra', 'India', 18.7557, 73.4091, 22],
    ['Chandigarh', 'Chandigarh', 'India', 30.7333, 76.7794, 30],
    ['Amritsar', 'Punjab', 'India', 31.6340, 74.8723, 30],
    ['Ludhiana', 'Punjab', 'India', 30.9010, 75.8573, 28],
    ['Manali', 'Himachal Pradesh', 'India', 32.2432, 77.1892, 28],
    ['Shimla', 'Himachal Pradesh', 'India', 31.1048, 77.1734, 28],
    ['Dharamshala', 'Himachal Pradesh', 'India', 32.2190, 76.3234, 25],
    ['Dehradun', 'Uttarakhand', 'India', 30.3165, 78.0322, 28],
    ['Rishikesh', 'Uttarakhand', 'India', 30.0869, 78.2676, 22],
    ['Nainital', 'Uttarakhand', 'India', 29.3919, 79.4542, 25],
    ['Leh', 'Ladakh', 'India', 34.1526, 77.5771, 40],
    ['Srinagar', 'Jammu & Kashmir', 'India', 34.0837, 74.7973, 32],
    ['Guwahati', 'Assam', 'India', 26.1445, 91.7362, 35],
    ['Shillong', 'Meghalaya', 'India', 25.5788, 91.8933, 28],
    ['Gangtok', 'Sikkim', 'India', 27.3389, 88.6065, 25],
    ['Patna', 'Bihar', 'India', 25.5941, 85.1376, 30],
    ['Ranchi', 'Jharkhand', 'India', 23.3441, 85.3096, 28],
    ['Raipur', 'Chhattisgarh', 'India', 21.2514, 81.6296, 28],
    ['Port Blair', 'Andaman & Nicobar', 'India', 11.6234, 92.7265, 35],

    // Asia & Middle East
    ['Dubai', 'Dubai', 'UAE', 25.2048, 55.2708, 45],
    ['Abu Dhabi', 'Abu Dhabi', 'UAE', 24.4539, 54.3773, 40],
    ['Doha', 'Doha', 'Qatar', 25.2854, 51.5310, 35],
    ['Riyadh', 'Riyadh', 'Saudi Arabia', 24.7136, 46.6753, 45],
    ['Jeddah', 'Makkah', 'Saudi Arabia', 21.4858, 39.1925, 40],
    ['Muscat', 'Muscat', 'Oman', 23.5880, 58.3829, 35],
    ['Istanbul', 'Istanbul', 'Turkey', 41.0082, 28.9784, 50],
    ['Singapore', 'Singapore', 'Singapore', 1.3521, 103.8198, 32],
    ['Kuala Lumpur', 'Kuala Lumpur', 'Malaysia', 3.1390, 101.6869, 42],
    ['Penang', 'Penang', 'Malaysia', 5.4141, 100.3288, 28],
    ['Bangkok', 'Bangkok', 'Thailand', 13.7563, 100.5018, 48],
    ['Phuket', 'Phuket', 'Thailand', 7.8804, 98.3923, 35],
    ['Chiang Mai', 'Chiang Mai', 'Thailand', 18.7883, 98.9853, 32],
    ['Bali', 'Bali', 'Indonesia', -8.4095, 115.1889, 55],
    ['Jakarta', 'Jakarta', 'Indonesia', -6.2088, 106.8456, 48],
    ['Ho Chi Minh City', 'Ho Chi Minh', 'Vietnam', 10.8231, 106.6297, 40],
    ['Hanoi', 'Hanoi', 'Vietnam', 21.0278, 105.8342, 40],
    ['Da Nang', 'Da Nang', 'Vietnam', 16.0544, 108.2022, 30],
    ['Manila', 'Metro Manila', 'Philippines', 14.5995, 120.9842, 45],
    ['Tokyo', 'Tokyo', 'Japan', 35.6762, 139.6503, 55],
    ['Osaka', 'Osaka', 'Japan', 34.6937, 135.5023, 40],
    ['Kyoto', 'Kyoto', 'Japan', 35.0116, 135.7681, 30],
    ['Seoul', 'Seoul', 'South Korea', 37.5665, 126.9780, 48],
    ['Busan', 'Busan', 'South Korea', 35.1796, 129.0756, 35],
    ['Hong Kong', 'Hong Kong', 'Hong Kong', 22.3193, 114.1694, 30],
    ['Taipei', 'Taipei', 'Taiwan', 25.0330, 121.5654, 35],
    ['Shanghai', 'Shanghai', 'China', 31.2304, 121.4737, 50],
    ['Beijing', 'Beijing', 'China', 39.9042, 116.4074, 50],
    ['Shenzhen', 'Guangdong', 'China', 22.5431, 114.0579, 35],
    ['Kathmandu', 'Bagmati', 'Nepal', 27.7172, 85.3240, 30],
    ['Colombo', 'Western', 'Sri Lanka', 6.9271, 79.8612, 35],
    ['Malé', 'Malé', 'Maldives', 4.1755, 73.5093, 40],
    ['Dhaka', 'Dhaka', 'Bangladesh', 23.8103, 90.4125, 38],

    // Europe
    ['London', 'England', 'United Kingdom', 51.5074, -0.1278, 52],
    ['Manchester', 'England', 'United Kingdom', 53.4808, -2.2426, 35],
    ['Edinburgh', 'Scotland', 'United Kingdom', 55.9533, -3.1883, 30],
    ['Dublin', 'Leinster', 'Ireland', 53.3498, -6.2603, 35],
    ['Paris', 'Île-de-France', 'France', 48.8566, 2.3522, 48],
    ['Nice', 'Provence', 'France', 43.7102, 7.2620, 30],
    ['Lyon', 'Auvergne', 'France', 45.7640, 4.8357, 30],
    ['Amsterdam', 'North Holland', 'Netherlands', 52.3676, 4.9041, 35],
    ['Brussels', 'Brussels', 'Belgium', 50.8503, 4.3517, 30],
    ['Berlin', 'Berlin', 'Germany', 52.5200, 13.4050, 45],
    ['Munich', 'Bavaria', 'Germany', 48.1351, 11.5820, 38],
    ['Frankfurt', 'Hesse', 'Germany', 50.1109, 8.6821, 35],
    ['Hamburg', 'Hamburg', 'Germany', 53.5511, 9.9937, 35],
    ['Zurich', 'Zurich', 'Switzerland', 47.3769, 8.5417, 32],
    ['Geneva', 'Geneva', 'Switzerland', 46.2044, 6.1432, 28],
    ['Interlaken', 'Bern', 'Switzerland', 46.6863, 7.8632, 28],
    ['Vienna', 'Vienna', 'Austria', 48.2082, 16.3738, 35],
    ['Prague', 'Bohemia', 'Czechia', 50.0755, 14.4378, 35],
    ['Budapest', 'Budapest', 'Hungary', 47.4979, 19.0402, 35],
    ['Warsaw', 'Masovia', 'Poland', 52.2297, 21.0122, 38],
    ['Krakow', 'Lesser Poland', 'Poland', 50.0647, 19.9450, 30],
    ['Rome', 'Lazio', 'Italy', 41.9028, 12.4964, 42],
    ['Milan', 'Lombardy', 'Italy', 45.4642, 9.1900, 40],
    ['Venice', 'Veneto', 'Italy', 45.4408, 12.3155, 28],
    ['Florence', 'Tuscany', 'Italy', 43.7696, 11.2558, 28],
    ['Naples', 'Campania', 'Italy', 40.8518, 14.2681, 32],
    ['Madrid', 'Madrid', 'Spain', 40.4168, -3.7038, 42],
    ['Barcelona', 'Catalonia', 'Spain', 41.3874, 2.1686, 38],
    ['Seville', 'Andalusia', 'Spain', 37.3891, -5.9845, 30],
    ['Lisbon', 'Lisbon', 'Portugal', 38.7223, -9.1393, 35],
    ['Porto', 'Norte', 'Portugal', 41.1579, -8.6291, 28],
    ['Athens', 'Attica', 'Greece', 37.9838, 23.7275, 38],
    ['Santorini', 'South Aegean', 'Greece', 36.3932, 25.4615, 25],
    ['Stockholm', 'Stockholm', 'Sweden', 59.3293, 18.0686, 38],
    ['Copenhagen', 'Capital', 'Denmark', 55.6761, 12.5683, 32],
    ['Oslo', 'Oslo', 'Norway', 59.9139, 10.7522, 35],
    ['Helsinki', 'Uusimaa', 'Finland', 60.1699, 24.9384, 32],
    ['Reykjavik', 'Capital', 'Iceland', 64.1466, -21.9426, 35],

    // North America
    ['New York', 'New York', 'United States', 40.7128, -74.0060, 55],
    ['Boston', 'Massachusetts', 'United States', 42.3601, -71.0589, 42],
    ['Washington D.C.', 'DC', 'United States', 38.9072, -77.0369, 42],
    ['Philadelphia', 'Pennsylvania', 'United States', 39.9526, -75.1652, 40],
    ['Miami', 'Florida', 'United States', 25.7617, -80.1918, 45],
    ['Orlando', 'Florida', 'United States', 28.5383, -81.3792, 40],
    ['Atlanta', 'Georgia', 'United States', 33.7490, -84.3880, 48],
    ['Chicago', 'Illinois', 'United States', 41.8781, -87.6298, 52],
    ['Dallas', 'Texas', 'United States', 32.7767, -96.7970, 52],
    ['Austin', 'Texas', 'United States', 30.2672, -97.7431, 40],
    ['Houston', 'Texas', 'United States', 29.7604, -95.3698, 52],
    ['Denver', 'Colorado', 'United States', 39.7392, -104.9903, 45],
    ['Phoenix', 'Arizona', 'United States', 33.4484, -112.0740, 48],
    ['Las Vegas', 'Nevada', 'United States', 36.1699, -115.1398, 40],
    ['Los Angeles', 'California', 'United States', 34.0522, -118.2437, 60],
    ['San Diego', 'California', 'United States', 32.7157, -117.1611, 42],
    ['San Francisco', 'California', 'United States', 37.7749, -122.4194, 52],
    ['San Jose', 'California', 'United States', 37.3382, -121.8863, 35],
    ['Seattle', 'Washington', 'United States', 47.6062, -122.3321, 45],
    ['Portland', 'Oregon', 'United States', 45.5152, -122.6784, 38],
    ['Honolulu', 'Hawaii', 'United States', 21.3069, -157.8583, 35],
    ['Toronto', 'Ontario', 'Canada', 43.6532, -79.3832, 50],
    ['Vancouver', 'British Columbia', 'Canada', 49.2827, -123.1207, 42],
    ['Montreal', 'Quebec', 'Canada', 45.5017, -73.5673, 42],
    ['Calgary', 'Alberta', 'Canada', 51.0447, -114.0719, 40],
    ['Mexico City', 'CDMX', 'Mexico', 19.4326, -99.1332, 48],
    ['Cancun', 'Quintana Roo', 'Mexico', 21.1619, -86.8515, 38],

    // Oceania, South America & Africa
    ['Sydney', 'NSW', 'Australia', -33.8688, 151.2093, 52],
    ['Melbourne', 'Victoria', 'Australia', -37.8136, 144.9631, 50],
    ['Brisbane', 'Queensland', 'Australia', -27.4698, 153.0251, 42],
    ['Perth', 'WA', 'Australia', -31.9505, 115.8605, 42],
    ['Auckland', 'Auckland', 'New Zealand', -36.8485, 174.7633, 40],
    ['Queenstown', 'Otago', 'New Zealand', -45.0312, 168.6626, 30],
    ['São Paulo', 'São Paulo', 'Brazil', -23.5505, -46.6333, 52],
    ['Rio de Janeiro', 'Rio de Janeiro', 'Brazil', -22.9068, -43.1729, 42],
    ['Buenos Aires', 'Buenos Aires', 'Argentina', -34.6037, -58.3816, 48],
    ['Lima', 'Lima', 'Peru', -12.0464, -77.0428, 40],
    ['Bogotá', 'Bogotá', 'Colombia', 4.7110, -74.0721, 40],
    ['Santiago', 'Santiago', 'Chile', -33.4489, -70.6693, 42],
    ['Cape Town', 'Western Cape', 'South Africa', -33.9249, 18.4241, 42],
    ['Johannesburg', 'Gauteng', 'South Africa', -26.2041, 28.0473, 45],
    ['Cairo', 'Cairo', 'Egypt', 30.0444, 31.2357, 45],
    ['Nairobi', 'Nairobi', 'Kenya', -1.2921, 36.8219, 38],
    ['Marrakech', 'Marrakech', 'Morocco', 31.6295, -7.9811, 35]
  ];

  const CITIES = RAW_CITIES.map(([city, region, country, lat, lng, radiusKm]) => ({
    city,
    region,
    country,
    lat,
    lng,
    radiusKm
  }));

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function isValidLatLng(lat, lng) {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
    );
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, a)));
  }

  function computePolylineKm(pts) {
    if (!pts || pts.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += haversineKm(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    return total;
  }

  function pointToSegmentDist(p, a, b) {
    const dx = b[1] - a[1];
    const dy = b[0] - a[0];
    if (dx === 0 && dy === 0) return Math.hypot(p[1] - a[1], p[0] - a[0]);
    const t = Math.max(0, Math.min(1, ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[1] - (a[1] + t * dx), p[0] - (a[0] + t * dy));
  }

  function simplifyPolyline(pts, epsilon = 0.0012) {
    if (!pts || pts.length <= 2) return pts || [];
    let maxDist = 0;
    let index = 0;
    const end = pts.length - 1;
    for (let i = 1; i < end; i++) {
      const d = pointToSegmentDist(pts[i], pts[0], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > epsilon) {
      const left = simplifyPolyline(pts.slice(0, index + 1), epsilon);
      const right = simplifyPolyline(pts.slice(index), epsilon);
      return left.slice(0, -1).concat(right);
    }
    return [pts[0], pts[end]];
  }

  function latLngToWorld(lat, lng, zoom = 0) {
    const scale = 256 * Math.pow(2, zoom);
    const x = ((lng + 180) / 360) * scale;
    const clampedLat = clamp(lat, -85.05112878, 85.05112878);
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  /**
   * Reliably match a coordinate to a known city & country within its metro radius.
   * Returns null if outside known hubs so we never fabricate cities or countries.
   */
  function matchCityCountry(lat, lng) {
    if (!isValidLatLng(lat, lng)) return null;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < CITIES.length; i++) {
      const c = CITIES[i];
      // Fast bounding-box pre-filter (~1 deg ~ 111 km)
      if (Math.abs(c.lat - lat) > 1.2 || Math.abs(c.lng - lng) > 1.5) continue;
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d <= c.radiusKm && d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best ? { city: best.city, region: best.region, country: best.country, distKm: bestDist } : null;
  }

  /**
   * Parse optional structured hints from a semantic address string (purely client-side).
   * Example: "Sector 29, Gurugram, Haryana 122001, India" -> { neighbourhood, city, country }
   */
  function parseAddressHints(rawAddress) {
    if (typeof rawAddress !== 'string' || !rawAddress.trim()) return null;
    const rawParts = rawAddress
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (rawParts.length < 2) return null;

    const cleanPart = s => s.replace(/\b\d{4,}\b/g, '').replace(/\s+/g, ' ').trim();
    const parts = rawParts.map(cleanPart).filter(p => p.length >= 2 && !/^\d+$/.test(p));
    if (parts.length < 2) return null;

    const country = parts[parts.length - 1];
    // Often: [Street/Place, Neighbourhood/Locality, City, State, Country]
    let city = null;
    let neighbourhood = null;
    if (parts.length >= 4) {
      city = parts[parts.length - 3];
      neighbourhood = parts[parts.length - 4];
    } else if (parts.length === 3) {
      city = parts[parts.length - 2];
      neighbourhood = parts[0];
    } else {
      city = parts[0];
    }
    if (neighbourhood && city && neighbourhood.toLowerCase() === city.toLowerCase()) {
      neighbourhood = null;
    }
    return { neighbourhood, city, country };
  }

  return {
    EARTH_RADIUS_KM,
    EARTH_CIRCUMFERENCE_KM,
    CITIES,
    clamp,
    isValidLatLng,
    haversineKm,
    computePolylineKm,
    simplifyPolyline,
    latLngToWorld,
    matchCityCountry,
    parseAddressHints
  };
});
