// Initialize map
let map = L.map('map').setView([-6.2088, 106.8456], 13);

// Tile Layers with multiple options
const tileLayers = {
    streets: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri',
        maxZoom: 19
    }),
    terrain: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenTopoMap',
        maxZoom: 17
    }),
    dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '© CartoDB',
        maxZoom: 19
    })
};

// Add default layer
tileLayers.streets.addTo(map);
let currentLayer = 'streets';

// Global variables
let markers = [];
let currentMarker = null;
let savedLocations = JSON.parse(localStorage.getItem('savedLocations')) || [];
let drawnItems = new L.FeatureGroup();
map.addLayer(drawnItems);

// Custom Icons
const icons = {
    default: L.divIcon({
        className: 'custom-marker',
        iconSize: [30, 30],
        iconAnchor: [15, 30],
        popupAnchor: [0, -30]
    }),
    currentLocation: L.divIcon({
        className: 'custom-marker pulse-marker',
        iconSize: [30, 30],
        iconAnchor: [15, 30],
        popupAnchor: [0, -30]
    }),
    place: L.divIcon({
        className: 'custom-marker',
        iconSize: [25, 25],
        iconAnchor: [12, 25],
        popupAnchor: [0, -25],
        html: '<div style="background: #10b981; width: 25px; height: 25px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); border: 2px solid white;"></div>'
    })
};

// Tab switching
document.querySelectorAll('.search-tab').forEach(tab => {
    tab.addEventListener('click', function() {
        // Update tab styles
        document.querySelectorAll('.search-tab').forEach(t => {
            t.classList.remove('bg-indigo-600', 'text-white');
            t.classList.add('bg-gray-50', 'text-gray-600');
        });
        this.classList.remove('bg-gray-50', 'text-gray-600');
        this.classList.add('bg-indigo-600', 'text-white');
        
        // Show corresponding content
        const tabName = this.dataset.tab;
        document.querySelectorAll('.search-content').forEach(content => {
            content.classList.add('hidden');
        });
        document.getElementById(tabName + 'Search').classList.remove('hidden');
    });
});

// Debounce function
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Show loading
function showLoading() {
    document.getElementById('loadingOverlay').classList.remove('hidden');
}

// Hide loading
function hideLoading() {
    document.getElementById('loadingOverlay').classList.add('hidden');
}

// Show toast notification
function showToast(message, type = 'success') {
    const toastContainer = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    
    const bgColor = type === 'success' ? 'bg-green-500' : 
                    type === 'error' ? 'bg-red-500' : 
                    type === 'info' ? 'bg-blue-500' : 'bg-yellow-500';
    
    const icon = type === 'success' ? 'fa-check-circle' : 
                 type === 'error' ? 'fa-exclamation-circle' : 
                 type === 'info' ? 'fa-info-circle' : 'fa-exclamation-triangle';
    
    toast.className = `toast ${bgColor} text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-2 min-w-[250px]`;
    toast.innerHTML = `
        <i class="fas ${icon}"></i>
        <span>${message}</span>
    `;
    
    toastContainer.appendChild(toast);
    
    setTimeout(() => {
        toast.classList.add('removing');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3000);
}

// Search using Nominatim API (detailed search)
async function searchAddress(query) {
    showLoading();
    
    try {
        // Enhanced search with multiple parameters for better results
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=10&addressdetails=1&accept-language=id&countrycodes=id`
        );
        const data = await response.json();
        
        if (data.length === 0) {
            // Try alternative search with Photon API
            return await searchWithPhoton(query);
        }
        
        displaySearchResults(data, 'address');
        hideLoading();
    } catch (error) {
        console.error('Search error:', error);
        showToast('Terjadi kesalahan saat mencari', 'error');
        hideLoading();
    }
}

// Alternative search with Photon API
async function searchWithPhoton(query) {
    try {
        const response = await fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=10&lang=id`
        );
        const data = await response.json();
        
        if (data.features.length === 0) {
            showToast('Tidak ada hasil ditemukan', 'warning');
            return;
        }
        
        // Convert Photon results to Nominatim format
        const results = data.features.map(feature => ({
            display_name: feature.properties.name + ', ' + feature.properties.city || feature.properties.country,
            lat: feature.geometry.coordinates[1],
            lon: feature.geometry.coordinates[0],
            address: feature.properties,
            class: feature.properties.osm_value
        }));
        
        displaySearchResults(results, 'address');
    } catch (error) {
        console.error('Photon search error:', error);
        showToast('Gagal mencari lokasi', 'error');
    }
}

// Search places by category
async function searchPlaces(category, query = '') {
    showLoading();
    
    try {
        // Overpass API for detailed place search
        let overpassQuery = `
            [out:json][timeout:25];
            (
                node["${category}"~"${query}",i](around:50000,-6.2088,106.8456);
                way["${category}"~"${query}",i](around:50000,-6.2088,106.8456);
                relation["${category}"~"${query}",i](around:50000,-6.2088,106.8456);
            );
            out geom;
        `;
        
        const response = await fetch(
            `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`
        );
        const data = await response.json();
        
        if (data.elements.length === 0) {
            // Fallback to Nominatim
            const nominatimQuery = query ? `${category} ${query}` : category;
            return await searchAddress(nominatimQuery);
        }
        
        displayPlaceResults(data.elements);
        hideLoading();
    } catch (error) {
        console.error('Place search error:', error);
        showToast('Gagal mencari tempat', 'error');
        hideLoading();
    }
}

// Display search results
function displaySearchResults(results, type) {
    const resultsContainer = document.getElementById('searchResults');
    const resultsDiv = resultsContainer.querySelector('div');
    
    if (results.length === 0) {
        resultsDiv.innerHTML = '<div class="p-4 text-center text-gray-500">Tidak ada hasil ditemukan</div>';
        resultsContainer.classList.remove('hidden');
        return;
    }
    
    resultsDiv.innerHTML = results.map((result, index) => {
        const displayName = result.display_name || 
                          (result.properties && result.properties.name) || 
                          `Lokasi ${index + 1}`;
        
        const lat = result.lat || (result.geometry && result.geometry.coordinates[1]);
        const lon = result.lon || (result.geometry && result.geometry.coordinates[0]);
        
        const typeIcon = result.class === 'highway' ? 'fa-road' :
                        result.class === 'amenity' ? 'fa-store' :
                        result.class === 'building' ? 'fa-building' :
                        result.class === 'shop' ? 'fa-shopping-cart' :
                        'fa-map-marker-alt';
        
        return `
            <div class="search-result-item p-3 border-b last:border-b-0 cursor-pointer hover:bg-gray-50" 
                 onclick="selectLocation(${lat}, ${lon}, '${displayName.replace(/'/g, "\\'")}', '${type}')">
                <div class="flex items-start gap-3">
                    <div class="text-indigo-500 mt-1">
                        <i class="fas ${typeIcon}"></i>
                    </div>
                    <div class="flex-1">
                        <div class="font-medium text-gray-800">${displayName.split(',')[0]}</div>
                        <div class="text-sm text-gray-500">${displayName.split(',').slice(1).join(',')}</div>
                        <div class="text-xs text-gray-400 mt-1">
                            <i class="fas fa-globe"></i> ${lat.toFixed(6)}, ${lon.toFixed(6)}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    
    resultsContainer.classList.remove('hidden');
}

// Display place results
function displayPlaceResults(elements) {
    const resultsContainer = document.getElementById('searchResults');
    const resultsDiv = resultsContainer.querySelector('div');
    
    resultsDiv.innerHTML = elements.map(element => {
        const name = element.tags && element.tags.name ? element.tags.name : 'Tempat Tanpa Nama';
        const lat = element.lat || element.center && element.center.lat;
        const lon = element.lon || element.center && element.center.lon;
        const type = element.tags && element.tags.amenity || element.tags.shop || element.tags.tourism || 'place';
        
        return `
            <div class="search-result-item p-3 border-b last:border-b-0 cursor-pointer hover:bg-gray-50" 
                 onclick="selectLocation(${lat}, ${lon}, '${name.replace(/'/g, "\\'")}', 'place')">
                <div class="flex items-start gap-3">
                    <div class="text-green-500 mt-1">
                        <i class="fas fa-map-pin"></i>
                    </div>
                    <div class="flex-1">
                        <div class="font-medium text-gray-800">${name}</div>
                        <div class="text-sm text-gray-500 capitalize">${type.replace(/_/g, ' ')}</div>
                        <div class="text-xs text-gray-400 mt-1">
                            <i class="fas fa-globe"></i> ${lat.toFixed(6)}, ${lon.toFixed(6)}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    
    resultsContainer.classList.remove('hidden');
}

// Select location
function selectLocation(lat, lon, displayName, type = 'default') {
    // Clear previous markers
    clearMarkers();
    
    // Add new marker
    const icon = type === 'place' ? icons.place : icons.default;
    const marker = L.marker([lat, lon], { icon }).addTo(map);
    
    // Create popup content
    const popupContent = `
        <div class="p-2 min-w-[200px]">
            <h4 class="font-semibold mb-2">${displayName}</h4>
            <div class="text-sm text-gray-600 space-y-1">
                <div><i class="fas fa-globe text-xs"></i> ${lat.toFixed(6)}, ${lon.toFixed(6)}</div>
                <div><i class="fas fa-layer-group text-xs"></i> ${type}</div>
            </div>
            <div class="mt-3 pt-2 border-t flex gap-2">
                <button onclick="getDirections(${lat}, ${lon})" class="flex-1 bg-blue-500 text-white px-2 py-1 rounded text-xs hover:bg-blue-600">
                    <i class="fas fa-directions"></i> Rute
                </button>
                <button onclick="saveThisLocation(${lat}, ${lon}, '${displayName.replace(/'/g, "\\'")}')" class="flex-1 bg-green-500 text-white px-2 py-1 rounded text-xs hover:bg-green-600">
                    <i class="fas fa-bookmark"></i> Simpan
                </button>
            </div>
        </div>
    `;
    
    marker.bindPopup(popupContent).openPopup();
    markers.push(marker);
    currentMarker = marker;
    
    // Pan to location with appropriate zoom
    if (type === 'place') {
        map.setView([lat, lon], 17);
    } else {
        map.setView([lat, lon], 16);
    }
    
    // Update location details
    updateLocationDetails(lat, lon, displayName, type);
    
    // Hide search results
    document.getElementById('searchResults').classList.add('hidden');
    
    // Update search input
    const activeTab = document.querySelector('.search-tab.bg-indigo-600').dataset.tab;
    if (activeTab === 'address') {
        document.getElementById('addressInput').value = displayName;
    } else if (activeTab === 'place') {
        document.getElementById('placeInput').value = displayName;
    }
    
    showToast('Lokasi ditemukan!', 'success');
}

// Update location details panel
function updateLocationDetails(lat, lon, displayName, type) {
    const detailsPanel = document.getElementById('locationDetails');
    const detailsContent = document.getElementById('detailsContent');
    
    detailsContent.innerHTML = `
        <div class="space-y-2">
            <div>
                <span class="text-gray-500 text-xs">Nama Lokasi</span>
                <div class="font-medium">${displayName}</div>
            </div>
            <div>
                <span class="text-gray-500 text-xs">Koordinat</span>
                <div class="font-mono text-xs">${lat.toFixed(6)}, ${lon.toFixed(6)}</div>
            </div>
            <div>
                <span class="text-gray-500 text-xs">Tipe</span>
                <div class="capitalize">${type}</div>
            </div>
            <div>
                <span class="text-gray-500 text-xs">Zoom Level</span>
                <div>${map.getZoom()}</div>
            </div>
        </div>
    `;
    
    detailsPanel.classList.remove('hidden');
}

// Get current location
function getCurrentLocation() {
    if (!navigator.geolocation) {
        showToast('Geolocation tidak didukung browser Anda', 'error');
        return;
    }
    
    showToast('Mendapatkan lokasi Anda...', 'info');
    
    navigator.geolocation.getCurrentPosition(
        (position) => {
            const lat = position.coords.latitude;
            const lon = position.coords.longitude;
            
            clearMarkers();
            
            const marker = L.marker([lat, lon], { icon: icons.currentLocation }).addTo(map);
            marker.bindPopup(`
                <div class="p-2">
                    <h4 class="font-semibold">Lokasi Anda Saat Ini</h4>
                    <div class="text-sm text-gray-600 mt-1">
                        <div>Akurasi: ±${position.coords.accuracy.toFixed(0)}m</div>
                        <div class="font-mono text-xs mt-1">${lat.toFixed(6)}, ${lon.toFixed(6)}</div>
                    </div>
                </div>
            `).openPopup();
            
            markers.push(marker);
            map.setView([lat, lon], 16);
            
            // Reverse geocode to get address
            reverseGeocode(lat, lon);
            
            showToast('Lokasi ditemukan!', 'success');
        },
        (error) => {
            console.error('Geolocation error:', error);
            showToast('Tidak dapat mendapatkan lokasi Anda', 'error');
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        }
    );
}

// Reverse geocoding
async function reverseGeocode(lat, lon) {
    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&addressdetails=1&accept-language=id`
        );
        const data = await response.json();
        
        if (data.display_name) {
            updateLocationDetails(lat, lon, data.display_name, 'current_location');
            
            // Update address input if on address tab
            const activeTab = document.querySelector('.search-tab.bg-indigo-600').dataset.tab;
            if (activeTab === 'address') {
                document.getElementById('addressInput').value = data.display_name;
            }
        }
    } catch (error) {
        console.error('Reverse geocoding error:', error);
    }
}

// Clear all markers
function clearMarkers() {
    markers.forEach(marker => map.removeLayer(marker));
    markers = [];
    currentMarker = null;
}

// Save location
function saveThisLocation(lat, lon, name) {
    const location = {
        id: Date.now(),
        name: name,
        lat: lat,
        lon: lon,
        timestamp: new Date().toISOString()
    };
    
    savedLocations.push(location);
    localStorage.setItem('savedLocations', JSON.stringify(savedLocations));
    
    updateSavedCount();
    showToast('Lokasi berhasil disimpan!', 'success');
}

// Update saved locations count
function updateSavedCount() {
    const count = savedLocations.length;
    const countBadge = document.getElementById('savedCount');
    
    if (count > 0) {
        countBadge.textContent = count;
        countBadge.classList.remove('hidden');
    } else {
        countBadge.classList.add('hidden');
    }
}

// Get directions (placeholder)
function getDirections(lat, lon) {
    showToast('Fitur rute akan segera hadir!', 'info');
}

// Event Listeners
// Address search
document.getElementById('addressSearchBtn').addEventListener('click', () => {
    const query = document.getElementById('addressInput').value;
    if (query) searchAddress(query);
});

document.getElementById('addressInput').addEventListener('input', debounce((e) => {
    if (e.target.value.length > 2) {
        searchAddress(e.target.value);
    }
}, 500));

// Quick search buttons
document.querySelectorAll('.quick-search').forEach(btn => {
    btn.addEventListener('click', function() {
        const query = this.dataset.query;
        document.getElementById('addressInput').value = query;
        searchAddress(query);
    });
});

// Coordinates search
document.getElementById('coordSearchBtn').addEventListener('click', () => {
    const lat = parseFloat(document.getElementById('latInput').value);
    const lon = parseFloat(document.getElementById('lngInput').value);
    
    if (isNaN(lat) || isNaN(lon)) {
        showToast('Masukkan koordinat yang valid', 'error');
        return;
    }
    
    selectLocation(lat, lon, `Koordinat: ${lat}, ${lon}`, 'coordinates');
});

// Place search
document.getElementById('placeSearchBtn').addEventListener('click', () => {
    const query = document.getElementById('placeInput').value;
    if (query) searchPlaces('amenity', query);
});

document.getElementById('placeInput').addEventListener('input', debounce((e) => {
    if (e.target.value.length > 2) {
        searchPlaces('amenity', e.target.value);
    }
}, 500));

// Place categories
document.querySelectorAll('.place-category').forEach(btn => {
    btn.addEventListener('click', function() {
        // Update active state
        document.querySelectorAll('.place-category').forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        
        const category = this.dataset.category;
        searchPlaces(category);
    });
});

// Map controls
document.getElementById('currentLocationBtn').addEventListener('click', getCurrentLocation);

document.getElementById('layersBtn').addEventListener('click', () => {
    const panel = document.getElementById('layersPanel');
    panel.classList.toggle('hidden');
});

// Layer selection
document.querySelectorAll('input[name="mapLayer"]').forEach(radio => {
    radio.addEventListener('change', function() {
        map.removeLayer(tileLayers[currentLayer]);
        tileLayers[this.value].addTo(map);
        currentLayer = this.value;
        
        // Add dark mode class if needed
        if (this.value === 'dark') {
            map.getContainer().classList.add('dark');
        } else {
            map.getContainer().classList.remove('dark');
        }
        
        document.getElementById('layersPanel').classList.add('hidden');
        showToast(`Layer peta: ${this.value}`, 'info');
    });
});

// Close location details
document.getElementById('closeDetails').addEventListener('click', () => {
    document.getElementById('locationDetails').classList.add('hidden');
});

// Share location
document.getElementById('shareLocation').addEventListener('click', () => {
    if (currentMarker) {
        const latlng = currentMarker.getLatLng();
        const url = `${window.location.origin}${window.location.pathname}?lat=${latlng.lat}&lng=${latlng.lng}`;
        
        if (navigator.share) {
            navigator.share({
                title: 'Lokasi Maps',
                text: 'Lihat lokasi ini',
                url: url
            });
        } else {
            navigator.clipboard.writeText(url);
            showToast('Link lokasi disalin!', 'success');
        }
    }
});

// Save location button
document.getElementById('saveLocation').addEventListener('click', () => {
    if (currentMarker) {
        const latlng = currentMarker.getLatLng();
        const name = prompt('Masukkan nama lokasi:');
        if (name) {
            saveThisLocation(latlng.lat, latlng.lng, name);
        }
    }
});

// Map click to add marker
map.on('click', function(e) {
    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    
    clearMarkers();
    
    const marker = L.marker([lat, lon], { icon: icons.default }).addTo(map);
    marker.bindPopup(`
        <div class="p-2">
            <h4 class="font-semibold">Lokasi Dipilih</h4>
            <div class="text-sm text-gray-600 mt-1">
                <div class="font-mono text-xs">${lat.toFixed(6)}, ${lon.toFixed(6)}</div>
            </div>
            <button onclick="reverseGeocode(${lat}, ${lon})" class="mt-2 bg-blue-500 text-white px-2 py-1 rounded text-xs hover:bg-blue-600">
                Dapatkan Alamat
            </button>
        </div>
    `).openPopup();
    
    markers.push(marker);
    currentMarker = marker;
    
    reverseGeocode(lat, lon);
});

// Check URL parameters for shared location
const urlParams = new URLSearchParams(window.location.search);
const sharedLat = urlParams.get('lat');
const sharedLng = urlParams.get('lng');

if (sharedLat && sharedLng) {
    selectLocation(parseFloat(sharedLat), parseFloat(sharedLng), 'Lokasi Berbagi', 'shared');
}

// Initialize saved count
updateSavedCount();

// Welcome message
setTimeout(() => {
    showToast('Selamat datang! Cari alamat lengkap atau tempat di sekitar Anda', 'info');
}, 1000);