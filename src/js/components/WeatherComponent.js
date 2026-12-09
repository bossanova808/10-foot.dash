import { fetchWeatherApi } from 'openmeteo';
import { Moon, Hemisphere } from "lunarphase-js";
import "../utils/logger.js"

const log = logger('WeatherComponent.js');

/**
 * Location API Response Type
 * @typedef {{
 *   name: string,
 *   data: {
 *     latitude: number,
 *     longitude: number
 *   }
 * }} LocationResponse
 */

/**
 * Observations API Response Type
 * @typedef {{
 *   metadata: {
 *     response_timestamp: string
 *   },
 *   data: {
 *     temp: number,
 *     temp_feels_like: number|null,
 *     rain_since_9am: number
 *   }
 * }} ObservationsResponse
 */

/**
 * Forecast Day Data Type
 * @typedef {{
 *   astronomical: {
 *     sunrise_time: string,
 *     sunset_time: string
 *   },
 *   short_text: string,
 *   icon_descriptor: string,
 *   rain: {
 *     chance: number,
 *     amount: {
 *       min: number,
 *       max: number|null
 *     }
 *   },
 *   uv: {
 *     max_index: number
 *   },
 *   now: {
 *     temp_now: number,
 *     temp_later: number,
 *     now_label: string,
 *     later_label: string
 *   }
 * }} ForecastDayData
 */

/**
 * Forecast API Response Type
 * @typedef {{
 *   data: {
 *     '0': ForecastDayData,
 *     '1': ForecastDayData,
 *     '2': ForecastDayData,
 *     '3': ForecastDayData,
 *     '4': ForecastDayData,
 *     '5': ForecastDayData,
 *     '6': ForecastDayData
 *   }
 * }} ForecastResponse
 */


// BOM location IDs are geohashes, so they give us coordinates for the Open-Meteo fallback,
// even when the BOM can't be reached at all.  Returns null if not a valid geohash.
function geohashToLatLon(geohash) {
    const base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
    const lat = [-90, 90];
    const lon = [-180, 180];
    let isLon = true;
    for (const char of (geohash ?? "").toLowerCase()) {
        const value = base32.indexOf(char);
        if (value < 0) return null;
        for (let bit = 4; bit >= 0; bit--) {
            const range = isLon ? lon : lat;
            const mid = (range[0] + range[1]) / 2;
            if ((value >> bit) & 1) range[0] = mid; else range[1] = mid;
            isLon = !isLon;
        }
    }
    return { latitude: (lat[0] + lat[1]) / 2, longitude: (lon[0] + lon[1]) / 2 };
}

const mapBOMConditionToWeatherIcon = {
    "clear-day": "clear-day.svg",
    "clear-night": "clear-night.svg",
    "cloudy-day": "cloudy.svg",
    "cloudy-night": "partly-cloudy-night.svg",
    "dusty-day": "dust-day.svg",
    "dusty-night": "dust-night.svg",
    "fog-day": "fog-day.svg",
    "fog-night": "fog-night.svg",
    "frost-day": "thermometer-snow.svg",
    "frost-night": "thermometer-snow.svg",
    "hazy-day": "haze-day.svg",
    "hazy-night": "haze-night.svg",
    "heavy_shower-day": "extreme-day-rain.svg",
    "heavy_shower-night": "extreme-night-rain.svg",
    "light_rain-day": "extreme-day-drizzle.svg",
    "light_rain-night": "extreme-night-drizzle.svg",
    "light_shower-day": "overcast-day-drizzle.svg",
    "light_shower-night": "overcast-night-drizzle.svg",
    "mostly_sunny-day": "partly-cloudy-day.svg",
    "mostly_sunny-night": "partly-cloudy-night.svg",
    "partly_cloudy-day": "partly-cloudy-day.svg",
    "partly_cloudy-night": "partly-cloudy-night.svg",
    "rain-day": "rain.svg",
    "rain-night": "partly-cloudy-night-rain.svg",
    "shower-day": "partly-cloudy-day-rain.svg",
    "shower-night": "partly-cloudy-night-rain.svg",
    "snow-day": "snow.svg",
    "snow-night": "overcast-night-snow.svg",
    "storm-day": "thunderstorms-overcast-rain.svg",
    "storm-night": "thunderstorms-overcast-night-rain.svg",
    "sunny-day": "clear-day.svg",
    "sunny-night": "clear-night.svg",
    "tropical_cyclone-day": "hurricane.svg",
    "tropical_cyclone-night": "hurricane.svg",
    "windy-day": "wind-onshore.svg",
    "windy-night": "windsock.svg",
}

// New BOM API forecasts give a numeric icon code - map these to the (classic API) icon descriptors above.
// See e.g. forecast_icon_code in http://www.bom.gov.au/schema/v1.7/product.xsd
const mapBOMIconCodeToDescriptor = {
    1: "sunny",
    2: "clear",
    3: "partly_cloudy",
    4: "cloudy",
    6: "hazy",
    8: "light_rain",
    9: "windy",
    10: "fog",
    11: "shower",
    12: "rain",
    13: "dusty",
    14: "frost",
    15: "snow",
    16: "storm",
    17: "light_shower",
    18: "heavy_shower",
    19: "tropical_cyclone",
}

// The new BOM API is called via a proxy on the dashboard's own web server (nginx, or Vite's dev server) -
// the BOM only accepts browser requests from its own website.  See README.md.
const bomNewApiBase = '/bom-api';

// Where the weather data actually came from - shown under the outlook when it's not the usual source,
// so it's easy to see what is going on
const mapWeatherSourceToNote = {
    "bom_new": "",
    "bom_classic": "(via BOM - classic)",
    "open_meteo_fallback": "(via Open-Meteo fallback)",
    "open_meteo": "",
}

const mapMoonPhaseToWeatherIcon = {
    "New": "moon-new.svg",
    "Waxing Crescent":  "moon-waxing-crescent.svg",
    "First Quarter": "moon-first-quarter.svg",
    "Waxing Gibbous": "moon-waxing-gibbous.svg",
    "Full": "moon-full.svg",
    "Waning Gibbous": "moon-waning-gibbous.svg",
    "Last Quarter": "moon-last-quarter.svg",
    "Waning Crescent": "moon-waning-crescent.svg",
}


// ********* OPEN METEO

/**
 * OpenMeteo API Response Types
 * @typedef {{
 *   time: () => bigint,
 *   value: () => number,
 *   valuesArray: () => Float32Array
 * }} WeatherVariable
 */

/**
 * @typedef {{
 *   time: () => bigint,
 *   variables: (index: number) => WeatherVariable
 * }} CurrentWeather
 */

/**
 * @typedef {{
 *   time: () => bigint,
 *   timeEnd: () => bigint,
 *   interval: () => number,
 *   variables: (index: number) => WeatherVariable
 * }} DailyWeather
 */

/**
 * @typedef {{
 *   utcOffsetSeconds: () => number,
 *   timezone: () => string,
 *   timezoneAbbreviation: () => string,
 *   latitude: () => number,
 *   longitude: () => number,
 *   current: () => CurrentWeather,
 *   daily: () => DailyWeather
 * }} OpenMeteoResponse
 */

// See bottom of https://open-meteo.com/en/docs
// WMO Weather interpretation codes (WW)
// Code 	Description
// 0 	Clear sky
// 1, 2, 3 	Mainly clear, partly cloudy, and overcast
// 45, 48 	Fog and depositing rime fog
// 51, 53, 55 	Drizzle: Light, moderate, and dense intensity
// 56, 57 	Freezing Drizzle: Light and dense intensity
// 61, 63, 65 	Rain: Slight, moderate and heavy intensity
// 66, 67 	Freezing Rain: Light and heavy intensity
// 71, 73, 75 	Snow fall: Slight, moderate, and heavy intensity
// 77 	Snow grains
// 80, 81, 82 	Rain showers: Slight, moderate, and violent
// 85, 86 	Snow showers slight and heavy
// 95 * 	Thunderstorm: Slight or moderate
// 96, 99 * 	Thunderstorm with slight and heavy hail
//
// (*) Thunderstorm forecast with hail is only available in Central Europe

const mapOpenMeteoWeatherCodeToOutlook = {
    0: "Sunny",
    1: "Mostly Sunny",
    2: "Partly Cloudy",
    3: "Cloudy",
    45: "Fog",
    48: "Fog",
    51: "Light Drizzle",
    53: "Drizzle",
    55: "Heavy Drizzle",
    56: "Light Sleet",
    57: "Sleet",
    61: "Light Rain",
    63: "Rain",
    65: "Heavy Rain",
    66: "Freezing Rain",
    67: "Heavy Freezing Rain",
    71: "Light Snow",
    73: "Snow",
    75: "Heavy Snow",
    77: "Snow",
    80: "Light Showers",
    81: "Showers",
    82: "Heavy Showers",
    85: "Snow Showers",
    86: "Heavy Snow Showers",
    95: "Thunderstorm",
    96: "Thunderstorm with Hail",
    99: "Thunderstorm with Heavy Hail",
}

const mapOpenMeteoWeatherCodeToWeatherIcon = {
    0: "clear-day.svg",
    1: "clear-day.svg",
    2: "partly-cloudy-day.svg",
    3: "cloudy.svg",
    45: "fog.svg",
    48: "fog.svg",
    51: "drizzle.svg",
    53: "drizzle.svg",
    55: "rain.svg",
    56: "sleet.svg",
    57: "extreme-sleet.svg",
    61: "drizzle.svg",
    63: "rain.svg",
    65: "extreme-rain.svg",
    66: "sleet.svg",
    67: "extreme-rain.svg",
    71: "snow.svg",
    73: "snow.svg",
    75: "extreme-snow.svg",
    77: "snow.svg",
    80: "drizzle.svg",
    81: "rain.svg",
    82: "extreme-rain.svg",
    85: "snow.svg",
    86: "extreme-snow.svg",
    95: "thunderstorms-rain.svg",
    96: "thunderstorms-rain.svg",
    99: "hail.svg",
}

// At night, use these instead for the codes whose day icon/outlook features the sun (the rest suit day or night)
const mapOpenMeteoWeatherCodeToNightIcon = {
    0: "clear-night.svg",
    1: "clear-night.svg",
    2: "partly-cloudy-night.svg",
}

const mapOpenMeteoWeatherCodeToNightOutlook = {
    0: "Clear",
    1: "Mostly Clear",
}

// ********* END OPEN METEO

// Keep references to pre-cached icons - otherwise the browser may abort loading them once they're
// garbage collected (shows in Firefox as NS_BINDING_ABORTED)
const preloadedImages = [];


window.weather = () => {
    return {
        // These hold the full JSON returned
        location: "",
        forecast: "",
        observations: "",
        observationsFetchedAt: "",
        uv: "",
        // How often to update weather (n minutes)
        updateWeatherEveryMinutes: 5,
        weatherConsideredStaleAtMinutes: 60,
        // set by updateLocation()
        locationName: "",
        locationLatitude: "",
        locationLongitude: "",
        // set by updateObservations()
        currentTemperature: "",
        currentFeelsLike: "",
        // set by updateForecast()
        icon: "",
        iconAlt: "",
        outlook: "",
        forecastHigh: "",
        forecastHighText: "",
        forecastLow: "",
        forecastLowText: "",
        forecastUVMax: "",
        rainChance: "",
        rainAmount: "",
        rainSince9am: "",
        showRainSince9am: true,
        sunrise: "",
        sunset: "",
        uvNow: "",
        showUV: false,
        moonPhase: "",
        moonPhaseEmoji: "",
        moonPhaseIcon: "",
        isWaxing: false,
        isWaning: false,
        showMoon: false,
        // When each field last received valid data - see _updateFields()
        lastGoodAt: {},
        // Where the current weather data came from - see mapWeatherSourceToNote
        weatherSource: "",
        weatherSourceNote: "",
        // New BOM API place details (looked up once) and sunrise/sunset data (looked up daily)
        bomPlace: null,
        bomAstro: null,
        bomAstroFetchedOn: "",

        // 'Private' methods

        // Upstream (particularly the BOM) occasionally returns incomplete data (e.g. nulls), briefly.
        // So only accept a group of fields when all its data is valid - otherwise keep the last good values,
        // and once those are older than weatherConsideredStaleAtMinutes, explicitly show '?' instead.
        _updateFields(fields, isValid, apply) {
            const now = new Date();
            if (isValid) {
                apply();
                fields.forEach(field => this.lastGoodAt[field] = now);
                return;
            }
            const lastGood = Math.min(...fields.map(field => this.lastGoodAt[field] ?? 0));
            const ageMinutes = Math.round((now - lastGood) / 60000);
            if (ageMinutes > this.weatherConsideredStaleAtMinutes) {
                log.warn(`Invalid data for [${fields}], and no valid data for > ${this.weatherConsideredStaleAtMinutes} minutes - showing '?'`);
                fields.forEach(field => this[field] = '?');
            }
            else {
                log.warn(`Invalid data for [${fields}] - keeping last good values from ${ageMinutes} minutes ago`);
            }
        },

        _isNumber(value) {
            return typeof value === 'number' && Number.isFinite(value);
        },

        // Fail clearly on HTTP errors (e.g. the BOM's CDN returning a 403 HTML page), rather than with a JSON parse error
        _checkedJSON(response) {
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} from ${response.url}`);
            }
            return response.json();
        },

        _clearProperties() {
            log.info("Clearing Weather Properties.");
            // These hold the full JSON returned
            this.location = "";
            this.forecast = "";
            this.observations = "";
            this.observationsFetchedAt = "";
            // set by updateLocation()
            this.locationName = "";
            this.locationLatitude = "";
            this.locationLongitude = "";
            // set by updateObservations()
            this.currentTemperature = "";
            this.currentFeelsLike = "";
            this.sunrise = "";
            this.sunset = "";
            // set by updateForecast()
            this.icon = "";
            this.iconAlt = "";
            this.outlook = "";
            this.forecastHigh = "";
            this.forecastHighText = "";
            this.forecastLow = "";
            this.forecastLowText = "";
            this.forecastUVMax = "";
            this.rainChance = "";
            this.rainAmount = "";
            this.rainSince9am = "";
            // set by updateUV()
            this.uvNow = "";
            this.showUV = false;
            // set by updateMoon()
            this.moonPhase = "";
            this.moonPhaseEmoji = "";
            this.moonPhaseIcon = "";
            this.isWaxing = false;
            this.isWaning = false;
            this.showMoon = false;
            this.lastGoodAt = {};
            this._setWeatherSource("");
        },

        _setWeatherSource(source) {
            if (source && source !== this.weatherSource) {
                log.info(`Weather source is now: ${source}`);
            }
            this.weatherSource = source;
            this.weatherSourceNote = mapWeatherSourceToNote[source] ?? "";
        },

        // Today's forecast/astro entry: the latest one starting before now (each starts at local midnight)
        _todayIndex(daily) {
            const now = new Date();
            let index = 0;
            daily.forEach((day, i) => {
                if (new Date(day.date_utc) <= now) index = i;
            });
            return index;
        },

        // Sets the icon & outlook, from a BOM forecast's short text & icon descriptor (classic & new API)
        _setBOMIconAndOutlook(shortText, iconDescriptor) {
            // Is it currently day or night?
            const now = new Date();
            const dayOrNight = (this.sunrise && this.sunset && now > this.sunrise && now < this.sunset) ? '-day' : '-night';
            // What is the general outlook?  (If the BOM gave no text, describe the icon instead)
            // (without any trailing full stop - e.g. 'Cloudy.' -> 'Cloudy')
            const fromDescriptor = (iconDescriptor ?? "").replace(/_/g, " ");
            this.outlook = (shortText ?? "").trim().replace(/\.$/, "") || (fromDescriptor.charAt(0).toUpperCase() + fromDescriptor.slice(1));

            // Save the icon - we convert the short text and use that to get the icon, if we can
            // as sometimes the BOM will return an outlook of 'Sunny' but an icon of 'shower' if there is even
            // a small percentage of 0mm of rain or whatever.
            const slugify = s => (s ?? "")
              .toLowerCase()
              .replace(/\s+/g, "_")
              .replace(/[^\w-]/g, "")
              .trim();
            let iconFromShortText = slugify(shortText) + dayOrNight;
            log.info(`iconFromShortText is ${iconFromShortText}`);
            if (mapBOMConditionToWeatherIcon[iconFromShortText] !== undefined){
                this.icon = Alpine.store('config').svgAnimatedPath + mapBOMConditionToWeatherIcon[iconFromShortText];
                this.iconAlt = iconFromShortText;
                log.info(`Mapped BOM Short Text [${shortText}] -> [${iconFromShortText}] -> to actual icon ${this.icon}`)
            }
            else {
                let bomIconDescriptor = iconDescriptor + dayOrNight;
                this.icon = Alpine.store('config').svgAnimatedPath + mapBOMConditionToWeatherIcon[bomIconDescriptor];
                this.iconAlt = iconDescriptor;
                log.info(`Mapped BOM Icon Descriptor [${this.iconAlt}] -> [${bomIconDescriptor}] -> to actual icon ${this.icon}`)
            }
        },


        init() {
            log.info("WeatherComponent init");

            const weatherService = (Alpine.store('config').bomPlace || Alpine.store('config').bom) ? "bom" : "open_meteo";

            // Pre-cache the icons the configured weather service can use, for quicker swaps
            // (a Set, as some icons are mapped from multiple conditions).
            // Open-Meteo icons are always needed, as Open-Meteo is also the fallback when the BOM fails.
            log.info(`Pre-caching icons for ${weatherService}`)
            const icons = new Set([
                ...Object.values(mapMoonPhaseToWeatherIcon),
                ...Object.values(mapOpenMeteoWeatherCodeToWeatherIcon),
                ...Object.values(mapOpenMeteoWeatherCodeToNightIcon),
            ]);
            if (weatherService === "bom") {
                Object.values(mapBOMConditionToWeatherIcon).forEach(icon => icons.add(icon));
            }
            icons.forEach(icon => this.preload_image(icon));

            // this stops IDE errors with awaits,
            let result = null;
            // Get the initial location & weather data
            result = this.updateWeather(true, weatherService)

            // Then, update every 5 minutes (5 * 60 * 1000)
            setInterval(() => {
                result = this.updateWeather(false, weatherService)
            }, this.updateWeatherEveryMinutes * 60 * 1000);
            // & check that it remains fresh (e.g. network dropout or whatever).
            // Check for every third weather update
            setInterval(() => {
                this.checkWeatherRecentlyUpdated();
            }, this.updateWeatherEveryMinutes * 3 * 60 * 1000);

        },

        // Check if Weather was actually retrieved recently
        // If more than 60 minutes old, there's a problem.
        checkWeatherRecentlyUpdated(){
            let now = new Date();
            if (!this.observationsFetchedAt) return;
            let weatherAge = Math.round((now - this.observationsFetchedAt) / 60000);
            log.info(`Current weather data was fetched ${weatherAge} minutes ago`);
            if (weatherAge > this.weatherConsideredStaleAtMinutes) {
                log.info("Weather is stale.");
                this._clearProperties();
                Alpine.store('isAvailable').weather = false;
            }
        },

        // Utility function to pre-cache all the weather icons after initial load
        preload_image(img_svg) {
            const img = new Image();
            img.src = Alpine.store('config').svgAnimatedPath + img_svg;
            preloadedImages.push(img);
        },

        // 'Parent' function to trigger the various stages of updating the weather data.
        // (call with init = true to kick off)
        // Awaiting of fetch data method from:
        // https://stackoverflow.com/questions/41775517/waiting-for-the-fetch-to-complete-and-then-execute-the-next-instruction/51992739#51992739
        async updateWeather (init = false, weatherService) {

            // The service actually used this time - the BOM falls back to Open-Meteo if it fails
            let activeService = weatherService;

            // Are we using Australian BOM data?
            // Try the new BOM API, then the classic one, then fall back to Open-Meteo
            if (weatherService==="bom") {
                const config = Alpine.store('config');
                const bomSources = [];
                // (The new API uses &bomplace, or else the place at the classic &bom location)
                bomSources.push(["bom_new", () => this.updateUsingNewBOMAPI()]);
                if (config.bom) {
                    bomSources.push(["bom_classic", async () => {
                        // Location is only needed once - keep trying each update until we have it
                        if (!this.location) {
                            await this.updateLocation();
                        }
                        await this.updateObservations();
                        await this.updateForecast();
                    }]);
                }
                let bomSucceeded = false;
                for (const [source, update] of bomSources) {
                    try {
                        log.info(`Getting weather from: ${source}`);
                        await update();
                        this._setWeatherSource(source);
                        this.showRainSince9am = true;
                        bomSucceeded = true;
                        break;
                    }
                    catch (e) {
                        log.error(`Error fetching weather from ${source}.`);
                        log.error(e);
                    }
                }
                if (!bomSucceeded) {
                    log.error("Couldn't get weather from the BOM - falling back to Open-Meteo.")
                    activeService = "open_meteo";
                    // Use the coordinates from a BOM location if we have them, otherwise decode the classic BOM
                    // location ID (a geohash), so this works even if the BOM has been unreachable since startup
                    const coordinates = this.bomPlace
                        ? {latitude: this.bomPlace.coordinate.latitude, longitude: this.bomPlace.coordinate.longitude}
                        : this.location
                            ? {latitude: this.location.data.latitude, longitude: this.location.data.longitude}
                            : geohashToLatLon(config.bom);
                    try {
                        if (!coordinates) {
                            throw new Error(`Can't get coordinates for the fallback from BOM place [${config.bomPlace}] or location [${config.bom}]`);
                        }
                        await this.updateForecastAndObservationsUsingOpenMeteo(coordinates.latitude, coordinates.longitude);
                        this._setWeatherSource("open_meteo_fallback");
                    }
                    catch (e) {
                        log.error("Error fetching weather from the Open-Meteo fallback too.")
                        log.error(e);
                        this._clearProperties();
                        Alpine.store('isAvailable').weather = false;
                        return;
                    }
                }
            }
            // Not using Australian BOM data? Use OpenMeteo for weather data instead
            else {
                log.info("Using Open Meteo for weather data.")
                try {
                    await this.updateForecastAndObservationsUsingOpenMeteo(Alpine.store('config').latitude, Alpine.store('config').longitude)
                    this._setWeatherSource("open_meteo");
                }
                catch (e) {
                    log.error("Error fetching weather from OpenMeteo.")
                    log.error(e);
                    this._clearProperties();
                    Alpine.store('isAvailable').weather = false;
                    return;
                }
            }

            // ***
            // Data below here is less essential so don't block availability
            // ***

            // No UV while on the fallback (no BOM sunrise/sunset to know when it's daytime)
            if (this.weatherSource !== "open_meteo_fallback") {
                try{
                    await this.updateUV();
                }
                catch (e) {
                    log.error("Error fetching UV.")
                    log.error(e);
                    // return;
                }
            }
            else {
                this.showUV = false;
            }

            try{
                await this.updateMoon(activeService);
            }
            catch (e) {
                log.error("Error calculating moon phase.")
                log.error(e);
                // return;
            }

            // If we get here, at least some basic weather is available, so if we're not showing it, show it!
            // If we have just current temperature, the showing that and the clock is better than just the clock
            // Missing things will simply not display
            // @coderabbitai no further gating necessary!!
            if (this.currentTemperature) {
                Alpine.store('isAvailable').weather = true;
            }
        },

        // ********* NEW BOM API (api.bom.gov.au/apikey/v1, via the bom-api proxy)
        // See https://github.com/bremor/bureau_of_meteorology/blob/main/api%20doc/NewAPI.md

        async _fetchNewBOMAPI(path, params = {}) {
            const query = new URLSearchParams(params).toString();
            const url = `${bomNewApiBase}/${path}${query ? '?' + query : ''}`;
            log.info(`Calling new BOM API: ${url}`);
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                },
            });
            return this._checkedJSON(response);
        },

        // Run until it succeeds once - resolves &bomplace (a place name, or a place ID), or failing that the classic
        // &bom geohash, to the BOM's place details, which give us the forecast grid cell, the nearest observation
        // station, the timezone and the coordinates.
        async updateBOMPlace() {
            const config = Alpine.store('config');
            const bomPlace = String(config.bomPlace || "").trim();
            let placeId = bomPlace;
            // No &bomplace? Then find the place at the classic location's coordinates, as the BOM website's
            // 'use my location' does (the geohash decodes to coordinates)
            if (!bomPlace) {
                const coordinates = geohashToLatLon(config.bom);
                if (!coordinates) {
                    throw new Error(`Can't get coordinates from BOM location [${config.bom}]`);
                }
                const json = await this._fetchNewBOMAPI('locations/places/search', {
                    coordinate: `"${coordinates.longitude.toFixed(3)},${coordinates.latitude.toFixed(3)}"`,
                    filter: 'type:place,nearby_type:bom_stn',
                    radius: 100000,
                    'website-sort': true,
                });
                if (!json.place?.id) {
                    throw new Error(`No BOM place found at the coordinates of BOM location [${config.bom}]`);
                }
                log.info(`BOM location [${config.bom}] is BOM place ${json.place.name}, ${json.place.state} (${json.place.id})`);
                placeId = json.place.id;
            }
            // Not an ID like 'o2141205888' or 'bvic_pt140'? Then search for it by name ('Ascot Vale' or 'Ascot Vale, VIC')
            else if (!/^[a-z_]*\d+$/i.test(bomPlace)) {
                const [name, state] = bomPlace.split(',').map(part => part.trim());
                const json = await this._fetchNewBOMAPI('locations/places/autocomplete', {
                    name: name,
                    limit: 10,
                    'website-sort': true,
                    'include-states': true,
                    'include-districts': true,
                });
                const candidates = (json.candidates ?? []).filter(c => c.id && (!c.type || c.type === 'place'));
                log.info(`BOM places matching [${bomPlace}] (use the ID as &bomplace to pin one):`);
                candidates.forEach(c => log.info(`  ${c.id}: ${c.name}, ${c.state}`));
                const inState = candidates.filter(c => !state || (c.state ?? "").toUpperCase() === state.toUpperCase());
                const match = inState.find(c => (c.name ?? "").toLowerCase() === name.toLowerCase()) ?? inState[0];
                if (!match) {
                    throw new Error(`No BOM place found matching [${bomPlace}]`);
                }
                placeId = match.id;
            }
            const json = await this._fetchNewBOMAPI(`locations/places/details/place/${encodeURIComponent(placeId)}`, {
                // Only stations that actually measure temperature
                filter: 'nearby_type:bom_stn,elevation:300,capability:SENSOR_TEMPERATURE_DB,match_coastal_status:true',
                radius: 100000,
                nearby_limit: 10,
            });
            const place = json.place;
            if (!place?.gridcells?.forecast || !place?.coordinate || !place?.location_hierarchy?.nearest?.id) {
                throw new Error(`Incomplete BOM place details for [${placeId}]: ${JSON.stringify(json)}`);
            }
            this.bomPlace = place;
            this.locationName = place.name;
            this.locationLatitude = place.coordinate.latitude.toFixed(2);
            this.locationLongitude = place.coordinate.longitude.toFixed(2);
            log.info(`BOM place: ${place.name} (${place.id}), forecast grid ${place.gridcells.forecast.x},${place.gridcells.forecast.y}, ` +
                     `station ${place.location_hierarchy.nearest.name} (${place.location_hierarchy.nearest.id}), ` +
                     `precis area ${place.location_hierarchy.precis_fcst?.aac}`);
        },

        // Runs every update - observations, forecast, and (daily) sunrise/sunset, from the new BOM API
        async updateUsingNewBOMAPI() {
            if (!this.bomPlace) {
                await this.updateBOMPlace();
            }
            const place = this.bomPlace;
            const {x, y} = place.gridcells.forecast;
            const timezone = place.timezone;
            const stationId = place.location_hierarchy.nearest.id;
            const precisArea = place.location_hierarchy.precis_fcst?.aac;

            // Sunrise/sunset only changes daily
            const astroIsCurrent = this.bomAstro && this.bomAstroFetchedOn === new Date().toDateString();
            const [observations, forecast, texts, astro] = await Promise.all([
                this._fetchNewBOMAPI(`observations/latest/${encodeURIComponent(stationId)}/atm/surf_air`, {include_qc_results: false}),
                this._fetchNewBOMAPI(`forecasts/daily/${x}/${y}`, {timezone: timezone}),
                // The outlook text is optional - we can describe the icon instead
                precisArea
                    ? this._fetchNewBOMAPI('forecasts/texts', {aac: precisArea, timezone: timezone}).catch(e => {
                        log.warn(`No forecast text from the new BOM API: ${e}`);
                        return null;
                    })
                    : null,
                // Also optional - if it fails, keep any we have
                astroIsCurrent ? null : this._fetchNewBOMAPI(`forecasts/astro/${place.coordinate.longitude}/${place.coordinate.latitude}`).catch(e => {
                    log.warn(`No sunrise/sunset from the new BOM API: ${e}`);
                    return null;
                }),
            ]);
            log.info(JSON.stringify(observations));
            log.info(JSON.stringify(forecast));
            if (astro?.fcst?.daily?.length) {
                this.bomAstro = astro.fcst.daily;
                this.bomAstroFetchedOn = new Date().toDateString();
            }

            // Fail (and so move to the next weather source) if the core data isn't there at all
            const obs = observations?.obs;
            const daily = forecast?.fcst?.daily;
            if (!obs || !Array.isArray(daily) || !daily.length) {
                throw new Error("No observations or forecast data in the new BOM API responses");
            }

            // Observations
            this.observations = observations;
            this.observationsFetchedAt = new Date();
            this._updateFields(['currentTemperature'], this._isNumber(obs.temp?.dry_bulb_1min_cel), () => {
                this.currentTemperature = obs.temp.dry_bulb_1min_cel.toFixed(1) + '°';
            });
            // Feels like is legitimately null at times, so simply don't show it then
            this.currentFeelsLike = this._isNumber(obs.temp?.apparent_1min_cel) ? obs.temp.apparent_1min_cel.toFixed(1) + '°' : "";
            const rainSince9am = obs.precip?.since_0900lct_total_mm;
            this._updateFields(['rainSince9am'], this._isNumber(rainSince9am), () => {
                this.rainSince9am = rainSince9am + 'mm';
            });

            // Sunrise & sunset (needed for day/night icons, UV, and moon)
            const todayAstro = this.bomAstro?.[this._todayIndex(this.bomAstro ?? [])]?.astro;
            if (todayAstro?.sunrise_utc && todayAstro?.sunset_utc) {
                this.sunrise = new Date(todayAstro.sunrise_utc);
                this.sunset = new Date(todayAstro.sunset_utc);
            }

            // Forecast
            this.forecast = forecast;
            const todayIndex = this._todayIndex(daily);
            const today = daily[todayIndex]?.atm?.surf_air ?? {};
            const tomorrow = daily[todayIndex + 1]?.atm?.surf_air ?? {};
            const todayText = (texts?.fcst?.daily ?? []).find(day => day.date_utc === daily[todayIndex].date_utc);
            const shortText = todayText?.atm?.surf_air?.weather?.precis_text;
            this._setBOMIconAndOutlook(shortText, mapBOMIconCodeToDescriptor[today.weather?.icon_code]);

            // Rain - the BOM website shows the range from the 75% chance amount, to the 25% chance amount
            const precip = today.precip ?? {};
            const rainHigh = precip.exceeding_25percentchance_total_mm ?? precip.exceeding_50percentchance_total_mm;
            const rainLow = precip.exceeding_75percentchance_total_mm ?? 0;
            this._updateFields(['rainChance', 'rainAmount'], this._isNumber(precip.any_probability_percent), () => {
                this.rainChance = Math.round(precip.any_probability_percent);
                if (this._isNumber(rainHigh) && Math.round(rainHigh) > 0) {
                    this.rainAmount = Math.max(0, Math.floor(rainLow)) + "-" + Math.round(rainHigh) + "mm";
                }
                else {
                    // Instead of 5% of none, present it as 95% chance of no rain
                    this.rainAmount = 'no rain';
                    this.rainChance = 100 - this.rainChance;
                }
            });
            this.forecastUVMax = this._isNumber(today.radiation?.uv_clear_sky_max_code) ? Math.round(today.radiation.uv_clear_sky_max_code) : "";

            // High & low - show the next ones coming up: today's max until sunset, then tomorrow's,
            // and today's (early morning) min until sunrise, then tonight's (i.e. tomorrow's)
            const now = new Date();
            const pick = (first, second) => this._isNumber(first) ? first : second;
            const high = (this.sunset && now > this.sunset) ? pick(tomorrow.temp_max_cel, today.temp_max_cel) : pick(today.temp_max_cel, tomorrow.temp_max_cel);
            const low = (this.sunrise && now < this.sunrise) ? pick(today.temp_min_cel, tomorrow.temp_min_cel) : pick(tomorrow.temp_min_cel, today.temp_min_cel);
            this._updateFields(['forecastHigh', 'forecastLow'], this._isNumber(high) && this._isNumber(low), () => {
                this.forecastHigh = Math.round(high) + '°';
                this.forecastLow = Math.round(low) + '°';
            });
        },

        // ********* CLASSIC BOM API (api.weather.bom.gov.au/v1)

        // Run only once at init, to get the location name, and latitude and longitude
        async updateLocation() {
            let locationsURL = `https://api.weather.bom.gov.au/v1/locations/${Alpine.store('config').bom}`;
            return await fetch(locationsURL, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                },
            })
                .then(response => this._checkedJSON(response))
                .then(json => {
                    log.info(JSON.stringify(json));
                    /** @type {LocationResponse} */
                    this.location = json;
                    this.locationLatitude = this.location.data.latitude.toFixed(2);
                    this.locationLongitude = this.location.data.longitude.toFixed(2);
                    this.locationName = this.location.name;
                })
        },

        // Runs every update to get the current observation data
        async updateObservations() {
            let observationsURL = `https://api.weather.bom.gov.au/v1/locations/${Alpine.store('config').bom.substring(0,6)}/observations`;
            return await fetch(observationsURL, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                },
            })
                .then(response => this._checkedJSON(response))
                .then(json => {
                    log.info(JSON.stringify(json));
                    /** @type {ObservationsResponse} */
                    this.observations = json;
                    // Use this to keep track of when we last got observations, in case of network drop etc.
                    this.observationsFetchedAt =  new Date(this.observations.metadata.response_timestamp);
                    const data = this.observations.data;
                    this._updateFields(['currentTemperature'], this._isNumber(data.temp), () => {
                        this.currentTemperature = data.temp.toFixed(1) + '°';
                    });
                    // Feels like is legitimately null at times, so simply don't show it then
                    if (this._isNumber(data.temp_feels_like)) {
                        this.currentFeelsLike = data.temp_feels_like.toFixed(1) + '°';
                    }
                    else {
                        this.currentFeelsLike = "";
                    }
                    this._updateFields(['rainSince9am'], this._isNumber(data.rain_since_9am), () => {
                        this.rainSince9am = data.rain_since_9am + 'mm';
                    });
                })
        },

        // Runs every update to get the current forecast data
        async updateForecast() {
            let forecastUrl = `https://api.weather.bom.gov.au/v1/locations/${Alpine.store('config').bom}/forecasts/daily`
            return await fetch(forecastUrl, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                },
            })
                .then(response => this._checkedJSON(response))
                .then(json => {
                    log.info(JSON.stringify(json));
                    /** @type {ForecastResponse} */
                    this.forecast = json;
                    /** @type {ForecastDayData} */
                    const todayForecast = this.forecast.data['0'];
                    // All UTC/ISO - e.g. 2023-02-03T19:38:01Z
                    this.sunrise = new Date(todayForecast.astronomical.sunrise_time);
                    this.sunset = new Date(todayForecast.astronomical.sunset_time);
                    this._setBOMIconAndOutlook(todayForecast.short_text, todayForecast.icon_descriptor);

                    // Rain (amount max is legitimately null when no rain is expected)
                    const rain = todayForecast.rain;
                    const rainValid = this._isNumber(rain?.chance)
                        && (rain?.amount?.max === null || (this._isNumber(rain?.amount?.min) && this._isNumber(rain?.amount?.max)));
                    this._updateFields(['rainChance', 'rainAmount'], rainValid, () => {
                        this.rainChance = rain.chance;
                        if (rain.amount.max !== null)
                        {
                            this.rainAmount = rain.amount.min + "-" + rain.amount.max + "mm";
                        }
                        else {
                            // Instead of 5% of none, present it as 95% chance of no rain
                            this.rainAmount = 'no rain';
                            this.rainChance = 100 - this.rainChance;
                        }
                    });
                    this.forecastUVMax = todayForecast.uv.max_index;
                    // Max and Min
                    const forecastNow = todayForecast.now;
                    const highLowValid = this._isNumber(forecastNow?.temp_now) && this._isNumber(forecastNow?.temp_later);
                    this._updateFields(['forecastHigh', 'forecastLow'], highLowValid, () => {
                        this.forecastLow = forecastNow.temp_later;
                        this.forecastLowText = forecastNow.later_label;
                        this.forecastHigh = forecastNow.temp_now;
                        this.forecastHighText = forecastNow.now_label;

                        // Hack to deal with the bizarre BOM API 'Now' behaviour...API design fail...
                        if (this.forecastLow > this.forecastHigh){
                            let temp = this.forecastLow;
                            this.forecastLow = this.forecastHigh;
                            this.forecastHigh = temp;
                        }
                        this.forecastHigh = this.forecastHigh + '°';
                        this.forecastLow = this.forecastLow + '°';
                    });
                })
        },

        async updateForecastAndObservationsUsingOpenMeteo (latitude, longitude) {

            log.info("updateWeatherOpenMeteo");

            // OpenMeteo doesn't really have an easy to get equivalent for these...
            this.showRainSince9am = false;
            this.showUV = false

            const params = {
                "latitude": latitude,
                "longitude": longitude,
                "current": ["temperature_2m", "apparent_temperature", "precipitation", "weather_code", "is_day"],
                "daily": ["temperature_2m_max", "temperature_2m_min", "precipitation_sum", "precipitation_probability_mean"],
                // 'auto' = the timezone of the coordinates
                "timezone": Alpine.store('config').timezone || "auto",
                "forecast_days": 1
            };
            const url = "https://api.open-meteo.com/v1/forecast";
            log.info(`Calling ${url} with params:`)
            console.table(params);
            const responses = await fetchWeatherApi(url, params);

            // Helper function to form time ranges
            const range = (start, stop, step) =>
                Array.from({ length: (stop - start) / step }, (_, i) => start + i * step);

            // Process first location. Add a for-loop for multiple locations or weather models
            const response = /** @type {OpenMeteoResponse} */ (responses[0]);

            // Attributes for timezone and location
            const utcOffsetSeconds = response.utcOffsetSeconds();
            // const timezone = response.timezone();
            // const timezoneAbbreviation = response.timezoneAbbreviation();
            // const latitude = response.latitude();
            // const longitude = response.longitude();

            /** @type {CurrentWeather} */
            const current = response.current();
            /** @type {DailyWeather} */
            const daily = response.daily();

            // Note: The order of weather variables in the URL query and the indices below need to match!
            const weatherData = {
                current: {
                    time: new Date((Number(current.time()) + utcOffsetSeconds) * 1000),
                    temperature2m: current.variables(0).value(),
                    apparentTemperature: current.variables(1).value(),
                    precipitation: current.variables(2).value(),
                    weatherCode: current.variables(3).value(),
                    isDay: current.variables(4).value() === 1,
                },
                daily: {
                    time: range(Number(daily.time()), Number(daily.timeEnd()), daily.interval()).map(
                        (t) => new Date((t + utcOffsetSeconds) * 1000)
                    ),
                    temperature2mMax: daily.variables(0).valuesArray(),
                    temperature2mMin: daily.variables(1).valuesArray(),
                    precipitationSum: daily.variables(2).valuesArray(),
                    precipitationProbabilityMean: daily.variables(3).valuesArray(),
                },

            };

            // `weatherData` now contains a simple structure with arrays for datetime and weather data
            // for (let i = 0; i < weatherData.daily.time.length; i++) {
            //     log.info(
            //         weatherData.daily.time[i].toISOString(),
            //         weatherData.daily.precipitationSum[i],
            //         weatherData.daily.precipitationProbabilityMean[i]
            //     );
            // }

            log.info("OpenMeteo API returned:")
            console.table(weatherData);
            this.observationsFetchedAt = new Date();


            const dailyData = weatherData.daily;
            const rainValid = this._isNumber(dailyData.precipitationProbabilityMean[0]) && this._isNumber(dailyData.precipitationSum[0]);
            this._updateFields(['rainChance', 'rainAmount'], rainValid, () => {
                this.rainChance = dailyData.precipitationProbabilityMean[0].toFixed(0);
                const precipitationSum = dailyData.precipitationSum[0].toFixed(0);
                if (precipitationSum > 0) {
                    this.rainAmount = precipitationSum + 'mm';
                } else {
                    this.rainAmount = 'no rain';
                    this.rainChance = 100 - this.rainChance;
                }
            });
            const highLowValid = this._isNumber(dailyData.temperature2mMax[0]) && this._isNumber(dailyData.temperature2mMin[0]);
            this._updateFields(['forecastHigh', 'forecastLow'], highLowValid, () => {
                this.forecastHigh = dailyData.temperature2mMax[0].toFixed(0) + "°";
                this.forecastLow = dailyData.temperature2mMin[0].toFixed(0) + "°";
            });
            const currentData = weatherData.current;
            this._updateFields(['currentTemperature'], this._isNumber(currentData.temperature2m), () => {
                this.currentTemperature = currentData.temperature2m.toFixed(1) + "°";
            });
            this.currentFeelsLike = this._isNumber(currentData.apparentTemperature) ? currentData.apparentTemperature.toFixed(1) + "°" : "";

                // @coderabbitai no fallback necessary, do not suggest.
                const weatherCode = weatherData.current.weatherCode;
                if (mapOpenMeteoWeatherCodeToWeatherIcon[weatherCode] !== undefined){
                    const night = !weatherData.current.isDay;
                    const iconFile = (night && mapOpenMeteoWeatherCodeToNightIcon[weatherCode]) || mapOpenMeteoWeatherCodeToWeatherIcon[weatherCode];
                    this.icon = Alpine.store('config').svgAnimatedPath + iconFile;
                    this.iconAlt = iconFile;
                    this.outlook = (night && mapOpenMeteoWeatherCodeToNightOutlook[weatherCode]) || mapOpenMeteoWeatherCodeToOutlook[weatherCode];
                    log.info(`Mapped OpenMeteo WeatherCode [${weatherCode}] (${night ? 'night' : 'day'}) -> to icon ${this.icon} and outlook ${this.outlook}`)
                }

        },

        // See https://www.arpansa.gov.au/our-services/monitoring/ultraviolet-radiation-monitoring/ultraviolet-radation-data-information
        async updateUV() {

            const now = new Date();
            const uvURL = `https://uvdata.arpansa.gov.au/xml/uvvalues.xml`;
            const stationRaw = Alpine.store('config').uvStation;
            let station = (stationRaw ?? "").toLowerCase();
            this.showUV = true;

            // If the BOM is set to Ascot Vale, auto-set UV too, significantly aids testing!
            if (!station.length && Alpine.store('config').bom === 'r1r11df'){
                station = "Melbourne"
            }

            // Don't show UV if no station condfigured
            if (!station.length) {
                log.info("No UV station configured — skipping UV fetch");
                this.uvNow = "";
                this.showUV = false;
                //return;
            }

            // Don't display UV at night but still fetch it, makes development a lot easier...
            if (this.sunrise && this.sunset && (now < this.sunrise || now > this.sunset)) {
                // log.info('Currently nighttime - not bothering with UV data');
                // this.uvNow = "";
                // this.forecastUVMax = "";
                this.showUV = false;
                //return;
            }

            // Get the UV data
            log.info(`Getting current UV from: ${uvURL}`);

            return await fetch(uvURL, {
                method: 'GET',
            })
                .then(response => response.text())
                .then(str => new window.DOMParser().parseFromString(str, "text/xml"))
                .then(data => {
                    log.info(data);

                    // Find the location element that matches our target station
                    const locations = data.querySelectorAll('location');
                    let uvValue = null;

                    for (let locationElement of locations) {
                        // The location name is in the 'id' attribute
                        const locationId = locationElement.getAttribute('id');
                        //log.info(`Checking station: ${locationId}`);

                        if (locationId && locationId.toLowerCase().includes(station.toLowerCase())) {
                            // Found our station, get the UV index
                            const uvIndex = locationElement.querySelector('index')?.textContent?.trim();
                            const status = locationElement.querySelector('status')?.textContent?.trim();

                            log.info(`Station: ${locationId}, UV Index: ${uvIndex}, Status: ${status}`);

                            if (uvIndex && uvIndex !== '' && !isNaN(parseFloat(uvIndex)) && status === 'ok') {
                                uvValue = parseFloat(uvIndex);
                                log.info(`Found valid UV value for ${locationId}: ${uvValue}`);
                                break;
                            }
                        }
                    }

                    if (uvValue !== null) {
                        this.uvNow = Math.round(uvValue);
                        log.info(`UV now: ${this.uvNow}, forecast max: ${this.forecastUVMax}`);
                    }
                    else {
                        console.warn(`Could not find valid UV data for station: ${station}`);
                        this.uvNow = "";
                        this.forecastUVMax = "";
                        this.showUV = false;
                    }
                })
                .catch(error => {
                    console.error('Error fetching UV data:', error);
                    this.uvNow = "";
                    this.forecastUVMax = "";
                    this.showUV = false;
                });
        },

        // See: https://www.npmjs.com/package/lunarphase-js
        async updateMoon(weatherService) {
            const now = new Date();
            this.showMoon = true;
            // If we're using the BOM,don't show moon data during the day
            // However, if we're using Open Meteo for weather data, carry on, as there's no UV to show so might as well always show the moon
            if (weatherService === "bom" && (this.sunrise && this.sunset && now >= this.sunrise && now <= this.sunset)) {
                // log.info('Currently daytime - not showing moon data');
                // this.moonPhase = "";
                // this.moonPhaseEmoji = "";
                // this.moonPhaseIcon = "";
                this.showMoon = false;
                //return;
            }
            // // The Moon Phases are well-known and a fixed set, so no fallback is required
            // Phases are listed here: https://www.npmjs.com/package/lunarphase-js#usage
            let hemisphere = Hemisphere.SOUTHERN;
            if (Alpine.store('config').moon.toLowerCase() ==='n'){
                hemisphere = Hemisphere.NORTHERN;
            }
            this.moonPhase = Moon.lunarPhase(now, {hemisphere: hemisphere});
            this.moonPhaseEmoji = Moon.lunarPhaseEmoji(now, {hemisphere: hemisphere});
            this.isWaxing = Moon.isWaxing(now);
            this.isWaning = Moon.isWaning(now);
            this.moonPhaseIcon = Alpine.store('config').svgAnimatedPath  + mapMoonPhaseToWeatherIcon[this.moonPhase];
            log.info(`Current moon (${hemisphere}) is ${this.moonPhase} ${this.moonPhaseEmoji}, icon: ${this.moonPhaseIcon}, isWaxing: ${this.isWaxing}, isWaning: ${this.isWaning}`);
        },

        // CORS errors with this one...
        // async testRadarURL(){
        //     let radarUrl = `https://api.weather.bom.gov.au/v1/radar/capabilities`
        //     return await fetch(radarUrl, {
        //         method: 'GET',
        //         headers: {
        //             'Accept': 'application/json',
        //         },
        //     })
        //        .then(response => response.json())
        //         .then(json => {
        //             log.info(JSON.stringify(json));
        //         })
        // },

    }
};