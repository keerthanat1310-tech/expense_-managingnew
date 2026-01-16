// API Configuration - automatically detects local vs deployed
const API_URL = window.location.hostname === 'localhost' 
    ? 'http://localhost:4000' 
    : window.location.origin;

// Export for use in other files
window.API_URL = API_URL;
