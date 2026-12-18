// The 25 hub cities from the UI mockup (ARCHITECTURE.md §5.4).
// Only used by the hubs seed (seeds/hubs.js); after seeding, the hubs table is the source of truth.
const HUBS = Object.freeze([
  { name: 'Bengaluru', lat: 12.97, lng: 77.59 },
  { name: 'Hyderabad', lat: 17.38, lng: 78.48 },
  { name: 'Nagpur', lat: 21.15, lng: 79.09 },
  { name: 'Jaipur', lat: 26.91, lng: 75.79 },
  { name: 'Mumbai', lat: 19.08, lng: 72.88 },
  { name: 'Vadodara', lat: 22.31, lng: 73.18 },
  { name: 'Delhi', lat: 28.61, lng: 77.21 },
  { name: 'Chennai', lat: 13.08, lng: 80.27 },
  { name: 'Vijayawada', lat: 16.51, lng: 80.65 },
  { name: 'Bhubaneswar', lat: 20.30, lng: 85.82 },
  { name: 'Kolkata', lat: 22.57, lng: 88.36 },
  { name: 'Pune', lat: 18.52, lng: 73.86 },
  { name: 'Nashik', lat: 20.00, lng: 73.79 },
  { name: 'Surat', lat: 21.17, lng: 72.83 },
  { name: 'Ahmedabad', lat: 23.02, lng: 72.57 },
  { name: 'Agra', lat: 27.18, lng: 78.01 },
  { name: 'Lucknow', lat: 26.85, lng: 80.95 },
  { name: 'Nellore', lat: 14.44, lng: 79.99 },
  { name: 'Kochi', lat: 9.93, lng: 76.27 },
  { name: 'Coimbatore', lat: 11.02, lng: 76.96 },
  { name: 'Udaipur', lat: 24.59, lng: 73.71 },
  { name: 'Siliguri', lat: 26.72, lng: 88.43 },
  { name: 'Guwahati', lat: 26.14, lng: 91.74 },
  { name: 'Mandya', lat: 12.52, lng: 76.90 },
  { name: 'Mysuru', lat: 12.30, lng: 76.64 },
]);

module.exports = { HUBS };
