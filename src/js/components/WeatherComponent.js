import { fetchWeatherApi } from 'openmeteo';
import { Moon, Hemisphere } from "lunarphase-js";
import "../utils/logger.js"

const log = logger('WeatherComponent.js');

// BOM location IDs are geohashes, so they give us coordinates for the Open-Meteo fallback,
// even when the weather service can't be reached at all.  Returns null if not a valid geohash.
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

// The weather service (Australia only) on the dashboard's own web server - see README.md.
// It gets the weather from the BOM (its new API, classic API, then FTP products), falling back to Open-Meteo,
// and the current UV from ARPANSA.  The BOM icon descriptors above are the ones it uses.
const weatherApiBase = '/weather-api';

// The service only covers Australia (roughly - incl. Tasmania, Norfolk & Lord Howe Islands)
function inAustralia(latitude, longitude) {
    return latitude >= -45 && latitude <= -9 && longitude >= 110 && longitude <= 170;
}

// Shown under the outlook when the weather isn't from the usual source (the weather service gives its own note)
const mapWeatherSourceToNote = {
    "open_meteo_fallback": "(via Open-Meteo fallback)",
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
        // The coordinates of the weather service's location, for the Open-Meteo fallback
        serviceLocation: null,
        // Set if the web server has no weather service - see updateWeather()
        noWeatherService: false,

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
                const error = new Error(`HTTP ${response.status} from ${response.url}`);
                error.status = response.status;
                throw error;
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
            // (UV is set by updateUsingWeatherService())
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

        _setWeatherSource(source, note) {
            if (source && source !== this.weatherSource) {
                log.info(`Weather source is now: ${source}`);
            }
            this.weatherSource = source;
            this.weatherSourceNote = note ?? mapWeatherSourceToNote[source] ?? "";
        },

        // Sets the icon & outlook, from a forecast's short text & (BOM) icon descriptor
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

            // Australian locations use the weather service (the BOM), anywhere else Open-Meteo
            const config = Alpine.store('config');
            const hasCoordinates = config.latitude !== false && config.longitude !== false;
            const australian = hasCoordinates ? inAustralia(config.latitude, config.longitude) : (config.bomPlace || config.bom);
            // (&weather=openmeteo forces Open-Meteo)
            const weatherService = (australian && config.weather !== 'openmeteo') ? "bom" : "open_meteo";
            // Without coordinates (legacy BOM params), Open-Meteo needs them from the BOM location (geohash)
            if (weatherService === "open_meteo" && !hasCoordinates) {
                const coordinates = geohashToLatLon(config.bom);
                if (coordinates) {
                    config.latitude = coordinates.latitude;
                    config.longitude = coordinates.longitude;
                }
                else {
                    log.error(`Can't use Open-Meteo for BOM place [${config.bomPlace}] - give &latitude & &longitude instead`);
                }
            }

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

            // Are we using Australian BOM data?  That's from the weather service - or Open-Meteo if it fails
            if (weatherService==="bom") {
                const config = Alpine.store('config');
                try {
                    if (this.noWeatherService) {
                        throw new Error("No weather service on this web server");
                    }
                    await this.updateUsingWeatherService();
                }
                catch (e) {
                    // No weather service at all (e.g. a self-hosted dashboard)?  Then just use Open-Meteo from now on,
                    // without the fallback note
                    if (e.status === 404 && !this.noWeatherService) {
                        log.warn("There's no weather service on this web server - using Open-Meteo (see README.md)");
                        this.noWeatherService = true;
                    }
                    if (!this.noWeatherService) {
                        log.error("Couldn't get weather from the weather service - falling back to Open-Meteo.")
                        log.error(e);
                    }
                    activeService = "open_meteo";
                    // The configured coordinates, or else the service's last location if we have it, or else decode the
                    // legacy BOM location ID (a geohash) - so this works even if the service has been unreachable since startup
                    const configured = (config.latitude !== false && config.longitude !== false) ? {latitude: config.latitude, longitude: config.longitude} : null;
                    const coordinates = configured ?? this.serviceLocation ?? geohashToLatLon(config.bom);
                    try {
                        if (!coordinates) {
                            throw new Error(`Can't get coordinates for the fallback from BOM place [${config.bomPlace}] or location [${config.bom}]`);
                        }
                        await this.updateForecastAndObservationsUsingOpenMeteo(coordinates.latitude, coordinates.longitude);
                        this._setWeatherSource(this.noWeatherService ? "open_meteo" : "open_meteo_fallback");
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

        // ********* WEATHER SERVICE (Australia)

        // Everything from one request - see weatherApiBase above.  The service's JSON is auweather's weather dict:
        // observations, forecast.days (today first), uv_now, location, sources, and a note when it's falling back.
        async updateUsingWeatherService() {
            const config = Alpine.store('config');
            // Coordinates - or the legacy BOM place or location (geohash)
            const params = (config.latitude !== false && config.longitude !== false)
                ? {lat: config.latitude, lon: config.longitude}
                : config.bomPlace ? {place: String(config.bomPlace).trim()} : {geohash: config.bom};
            const url = `${weatherApiBase}/weather?${new URLSearchParams(params)}`;
            log.info(`Getting weather from the weather service: ${url}`);
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': 'application/json',
                },
            });
            const weather = await this._checkedJSON(response);
            log.info(JSON.stringify(weather));

            // Fail (and so fall back to Open-Meteo) if the core data isn't there at all
            const obs = weather.observations;
            const days = weather.forecast?.days;
            if (!obs && !days?.length) {
                throw new Error(`No observations or forecast from the weather service: ${JSON.stringify(weather.errors)}`);
            }
            const location = weather.location ?? {};
            if (this._isNumber(location.latitude) && this._isNumber(location.longitude)) {
                this.serviceLocation = {latitude: location.latitude, longitude: location.longitude};
                this.locationLatitude = location.latitude.toFixed(2);
                this.locationLongitude = location.longitude.toFixed(2);
            }
            this.locationName = location.name ?? "";
            this._setWeatherSource(weather.sources?.forecast ?? weather.sources?.observations, weather.note ?? "");

            // Observations
            this.observations = obs;
            this.observationsFetchedAt = new Date();
            this._updateFields(['currentTemperature'], this._isNumber(obs?.temp), () => {
                this.currentTemperature = obs.temp.toFixed(1) + '°';
            });
            // Feels like is legitimately null at times, so simply don't show it then
            this.currentFeelsLike = this._isNumber(obs?.feels_like) ? obs.feels_like.toFixed(1) + '°' : "";
            // (Only measured rain - not Open-Meteo's modelled amount)
            this.showRainSince9am = weather.sources?.observations !== 'open_meteo';
            this._updateFields(['rainSince9am'], this._isNumber(obs?.rain_since_9am), () => {
                this.rainSince9am = obs.rain_since_9am + 'mm';
            });

            // Forecast
            this.forecast = weather.forecast;
            const today = days?.[0] ?? {};
            const tomorrow = days?.[1] ?? {};

            // Sunrise & sunset (needed for day/night icons, UV, and moon)
            if (today.sunrise && today.sunset) {
                this.sunrise = new Date(today.sunrise);
                this.sunset = new Date(today.sunset);
            }
            this._setBOMIconAndOutlook(today.short_text, today.descriptor);

            // Rain - a range, e.g. the BOM website's from the 75% chance amount, to the 25% chance amount
            this._updateFields(['rainChance', 'rainAmount'], this._isNumber(today.rain_chance), () => {
                this.rainChance = Math.round(today.rain_chance);
                if (this._isNumber(today.rain_max) && Math.round(today.rain_max) > 0) {
                    const low = Math.max(0, Math.floor(today.rain_min ?? 0));
                    const high = Math.round(today.rain_max);
                    this.rainAmount = (low === high ? high : low + "-" + high) + "mm";
                }
                else {
                    // Instead of 5% of none, present it as 95% chance of no rain
                    this.rainAmount = 'no rain';
                    this.rainChance = 100 - this.rainChance;
                }
            });

            // UV - the forecast max, and the current measured (ARPANSA) or modelled value, shown during the day
            this.forecastUVMax = this._isNumber(today.uv_index) ? Math.round(today.uv_index) : "";
            const uvNow = weather.uv_now?.index;
            this.uvNow = this._isNumber(uvNow) ? Math.round(uvNow) : "";
            const now = new Date();
            const isDay = this.sunrise && this.sunset && now > this.sunrise && now < this.sunset;
            this.showUV = Boolean(isDay && this.uvNow !== "");

            // High & low - show the next ones coming up: today's max until sunset, then tomorrow's,
            // and today's (early morning) min until sunrise, then tonight's (i.e. tomorrow's)
            const pick = (first, second) => this._isNumber(first) ? first : second;
            const high = (this.sunset && now > this.sunset) ? pick(tomorrow.temp_max, today.temp_max) : pick(today.temp_max, tomorrow.temp_max);
            const low = (this.sunrise && now < this.sunrise) ? pick(today.temp_min, tomorrow.temp_min) : pick(tomorrow.temp_min, today.temp_min);
            this._updateFields(['forecastHigh', 'forecastLow'], this._isNumber(high) && this._isNumber(low), () => {
                this.forecastHigh = Math.round(high) + '°';
                this.forecastLow = Math.round(low) + '°';
            });
        },

        // ********* OPEN-METEO (worldwide, and the fallback for the weather service)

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