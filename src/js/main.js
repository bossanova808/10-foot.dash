import Alpine from 'alpinejs';
window.Alpine = Alpine;

import "./utils/logger.js"
import "./components/ClockComponent";
import "./components/WeatherComponent";
import "./components/KodiComponent";
import './components/JellyfinComponent';


const log = logger('main.js');
const urlParams = new URLSearchParams(window.location.search);

// Config comes from URL parameters
Alpine.store('config', {
    init() {

        // Cosmetic Params
        this.size = urlParams.get('size') || 'large';
        // Weather Params
        // The weather location - in Australia, the weather comes from the weather service (the BOM), else Open-Meteo
        const latitude = parseFloat(urlParams.get('latitude'));
        const longitude = parseFloat(urlParams.get('longitude'));
        this.latitude = Number.isFinite(latitude) ? latitude : false;
        this.longitude = Number.isFinite(longitude) ? longitude : false;
        // 'openmeteo' to always use Open-Meteo (by default, Australian locations use the weather service - the BOM)
        this.weather = (urlParams.get('weather') || '').toLowerCase().replace(/[^a-z]/g, '');
        // Only used for Open-Meteo, and optional ('auto' - the timezone at the coordinates)
        this.timezone = urlParams.get('timezone') || false;
        // Legacy location params (see README.md) - still work if there's no latitude & longitude:
        // BOM location - a geohash, as the BOM's classic API used (e.g. 'r1r11df')
        this.bom = urlParams.get('bom') || false;
        // BOM place - a place name (e.g. 'Ascot Vale, VIC') or a BOM place ID (e.g. 'o6051889726')
        this.bomPlace = urlParams.get('bomplace') || false;
        this.moon = urlParams.get('moon') || 'S';
        // No location given - Ascot Vale, Victoria, Australia
        if ((this.latitude === false || this.longitude === false) && !this.bom && !this.bomPlace) {
            this.latitude = -37.777;
            this.longitude = 144.914;
        }
        // Media source - currently 'jellyfin' or 'kodi'
        this.mediaSource = urlParams.get('media-source') || 'kodi';
        // Jellyfin Params
        if (this.mediaSource === 'jellyfin') {
            this.jellyfin = urlParams.get('jellyfin') || 'jellyfin';
            this.jellyfinPort = urlParams.get('jellyfin-port') || '8096';
            this.jellyfinUrl = `${this.jellyfin}:${this.jellyfinPort}`
            this.jellyfinApiKey = urlParams.get('jellyfin-api-key');
            this.jellyfinDevice = urlParams.get('jellyfin-device');
            this.jellyfinSSL = urlParams.get('jellyfin-ssl') === 'true';
            this.jellyfinPauseTimeout = urlParams.get('jellyfin-pause-timeout');
            if (this.jellyfinPauseTimeout) {
                this.jellyfinPauseTimeout = this.jellyfinPauseTimeout * 1000;
            }
            // Not currently used, left pending another try at a web sockets approach with JF
            this.jellyfinUser = urlParams.get('jellyfin-user')
            this.jellyfinPassword = urlParams.get('jellyfin-password')
        }
        // Kodi Params
        if (this.mediaSource === 'kodi') {
            this.kodi = urlParams.get('kodi') || '127.0.0.1';
            this.kodiJsonPort = urlParams.get('kodi-json') || '9090';
            this.kodiWebPort = urlParams.get('kodi-web') || '8080';
            this.kodiJsonUrl = `${this.kodi}:${this.kodiJsonPort}`;
            this.kodiWebUrl = `${this.kodi}:${this.kodiWebPort}`;
            this.kodiSSL = urlParams.get('kodi-ssl') === 'true';
        }

        // Explicitly log the config / provide instructions
        log.info(`Display Size: ${this.size} (&size=small|medium|large, default large)`);

        log.info(`Weather location: latitude ${this.latitude}, longitude ${this.longitude} (&latitude, &longitude, default Ascot Vale, Victoria), timezone ${this.timezone} (&timezone - Open-Meteo only, optional)`);
        if (this.weather) {
            log.info(`Weather source: ${this.weather} (&weather=openmeteo to always use Open-Meteo)`);
        }
        if (this.bom || this.bomPlace) {
            log.info(`Legacy weather location: BOM place ${this.bomPlace} (&bomplace), BOM location ${this.bom} (&bom) - only used without &latitude & &longitude`);
        }

        // 'small' = Phone size (just basic info) - FF: Galaxy S10 (760x360) DPR 4
        if (this.size === "small") {
            this.textSoloClock = 'text-[11rem]';
            this.textSoloClockSeconds = 'text-9xl';
            this.textLarge = 'text-7xl';
            this.textMedium = 'text-6xl';
            this.textForecast = 'text-5xl';
            this.textSmall = 'text-5xl';
            this.textSmaller = 'text-4xl';
            this.weatherIconSize = 200;
            this.moonIconSize = 80;
            this.kodiArtworkScale = "max-w-sm"
        }
        // 'medium' = Smaller tablets, ~7" screens - FF: Responsive, 920x570, DPR 2, Zoom to 67%
        else if (this.size === "medium") {
            this.textSoloClock = 'text-[11rem]';
            this.textSoloClockSeconds = 'text-9xl';
            this.textLarge = 'text-7xl';
            this.textMedium = 'text-6xl';
            this.textForecast = 'text-6xl';
            this.textSmall = 'text-5xl';
            this.textSmaller = 'text-4xl';
            this.weatherIconSize = 275;
            this.moonIconSize = 80;
            this.kodiArtworkScale = "max-w-md"
        }
        // 'large' = Default, 8 inch or bigger tablets - FF: Responsive, 960x580, DPR 1, Zoom to 80%
        else {
            this.textSoloClock = 'text-[11rem]';
            this.textSoloClockSeconds = 'text-9xl';
            this.textLarge = 'text-8xl';
            this.textMedium = 'text-7xl';
            this.textForecast = 'text-7xl';
            this.textSmall = 'text-6xl';
            this.textSmaller = 'text-5xl';
            this.weatherIconSize = 325;
            this.moonIconSize = 110;
            this.kodiArtworkScale = "max-w-lg"
        }

    },
    mediaSource: false,
    jellyfin: false,
    jellyfinPort: false,
    jellyfinUrl: false,
    jellyfinApiKey: false,
    jellyfinSSL: false,
    jellyfinUser: false,
    jellyfinPassword: false,
    jellyfinDevice: false,
    jellyfinPauseTimeout: false,
    kodi: false,
    kodiJsonPort: false,
    kodiWebPort: false,
    kodiJsonUrl: false,
    kodiWebUrl: false,
    kodiSSL: false,
    bom: false,
    bomPlace: false,
    latitude: false,
    longitude: false,
    timezone: false,
    weather: "",
    moon: false,
    size: false,
    textSoloClock: null,
    textSoloClockSeconds: null,
    textLarge: null,
    textMedium: null,
    textForecast: null,
    textSmall: null,
    textSmaller: null,
    weatherIconSize: null,
    moonIconSize: null,
    kodiArtworkScale: null,
    iconMarginCorrection: null,
    svgAnimatedPath: "images/meteocons/",
});

// These control the conditional visibility of the Weather and Kodi components
Alpine.store('isAvailable', {
    init() {
        this.weather = false;
        this.kodi = false;
        this.jellyfin = false;
    },
    weather: false,
    kodi: false,
    jellyfin: false,
});

// Create the components - each are scoped to the window which is where Alpine expects to find them
Alpine.data('clock', window.clock);
Alpine.data('weather', window.weather);
const mediaSourceParam = urlParams.get('media-source') || 'kodi';
if (mediaSourceParam === "kodi") {
    Alpine.data('media', window.kodi);
    Alpine.store('config').mediaSource = 'kodi';
} else if (mediaSourceParam === "jellyfin") {
    Alpine.data('media', window.jellyfin);
    Alpine.store('config').mediaSource = 'jellyfin';
} else {
    log.error(`Invalid media-source: ${mediaSourceParam}, falling back to default kodi given that is the historical default.`);
    Alpine.data('media', window.kodi);
    Alpine.store('config').mediaSource = 'kodi';
}

// Potentially change the above later NOT to fall back to Kodi - e.g. https://github.com/bossanova808/kodi.ozweather.2nd.screen/pull/10#pullrequestreview-3439392587
// log.warn(`Invalid media-source: ${mediaSource}, no media component will be available.`);
// // Provide a no-op media component
// Alpine.data('media', () => ({
//     init() {},
//     artwork: '',
//     timeRemainingAsTime: '',
//     finishTime: ''
// }));

// Actually start Alpine
Alpine.start();

