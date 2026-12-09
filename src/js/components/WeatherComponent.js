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
        // True while the BOM is failing and Open-Meteo is being used instead (shows 'via Open-Meteo')
        usingFallback: false,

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
            this.usingFallback = false;
        },


        init() {
            log.info("WeatherComponent init");

            const weatherService = Alpine.store('config').bom ? "bom" : "open_meteo";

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
            if (weatherService==="bom") {
                log.info("Using Australian BOM for weather data.")
                try {
                    // Location is only needed once - keep trying each update until we have it
                    if (!this.location) {
                        await this.updateLocation();
                    }
                    await this.updateObservations();
                    await this.updateForecast();
                    if (this.usingFallback) {
                        log.info("BOM weather is available again - no longer using the Open-Meteo fallback.");
                    }
                    this.usingFallback = false;
                    this.showRainSince9am = true;
                }
                catch (e) {
                    log.error("Error fetching weather from the BOM - falling back to Open-Meteo.")
                    log.error(e);
                    activeService = "open_meteo";
                    // Use the coordinates from the BOM location if we have them, otherwise decode the BOM location
                    // ID (a geohash), so this works even if the BOM has been unreachable since startup
                    const coordinates = this.location
                        ? {latitude: this.location.data.latitude, longitude: this.location.data.longitude}
                        : geohashToLatLon(Alpine.store('config').bom);
                    try {
                        if (!coordinates) {
                            throw new Error(`Can't get coordinates for the fallback from BOM location [${Alpine.store('config').bom}]`);
                        }
                        await this.updateForecastAndObservationsUsingOpenMeteo(coordinates.latitude, coordinates.longitude);
                        this.usingFallback = true;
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
            if (!this.usingFallback) {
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
                    // Is it currently day or night?
                    // All UTC/ISO - e.g. 2023-02-03T19:38:01Z
                    let now = new Date();
                    this.sunrise = new Date(todayForecast.astronomical.sunrise_time);
                    this.sunset = new Date(todayForecast.astronomical.sunset_time);
                    let dayOrNight = '-night';
                    // log.info("Now", now);
                    // log.info("Sunrise", sunrise);
                    // log.info("Sunset", sunset);
                    if ( now > this.sunrise && now < this.sunset ) {
                        dayOrNight = '-day';
                    }
                    // What is the general outlook?
                    this.outlook = todayForecast.short_text;

                    // Save the icon - we convert the short text and use that to get the icon, if we can
                    // as sometimes the BOM will return an outlook of 'Sunny' but an icon of 'shower' if there is even
                    // a small percentage of 0mm of rain or whatever.
                    const slugify = s => (s ?? "")
                      .toLowerCase()
                      .replace(/\s+/g, "_")
                      .replace(/[^\w-]/g, "")
                      .trim();
                    let iconFromShortText = slugify(this.outlook) + dayOrNight;
                    log.info(`iconFromShortText is ${iconFromShortText}`);
                    if (mapBOMConditionToWeatherIcon[iconFromShortText] !== undefined){
                        this.icon = Alpine.store('config').svgAnimatedPath + mapBOMConditionToWeatherIcon[iconFromShortText];
                        this.iconAlt = iconFromShortText;
                        log.info(`Mapped BOM Short Text [${this.outlook}] -> [${iconFromShortText}] -> to actual icon ${this.icon}`)
                    }
                    else {
                        let bomIconDescriptor = todayForecast.icon_descriptor + dayOrNight;
                        this.icon = Alpine.store('config').svgAnimatedPath + mapBOMConditionToWeatherIcon[bomIconDescriptor];
                        this.iconAlt = todayForecast.icon_descriptor;
                        log.info(`Mapped BOM Icon Descriptor [${this.iconAlt}] -> [${bomIconDescriptor}] -> to actual icon ${this.icon}`)
                    }
                    // Clean up the outlook text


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